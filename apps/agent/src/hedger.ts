import { parseArgs } from 'node:util';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createViseMcpServer } from '@vise-protocol/mcp-server';
import { readOptions, readPool, type Ctx, type OptionKind } from '@vise-protocol/sdk';
import { erc20Abi, formatUnits, type Address, type Hex } from 'viem';
import { ViseError, connect, every, log, signer } from './common.ts';

// Autonomous hedger. It watches the pool's volatility and, when it crosses the trigger, buys one
// option through the four Vise MCP tools: discover, quote, build. The MCP server never sees the
// key: it returns unsigned calldata, and this process signs it.
//
//   npm run agent                        watch, hedge when volatility >= AGENT_VOL_TRIGGER
//   npm run agent -- --once              hedge now, then exit
//   npm run agent -- --direction CALL --duration 120
//
// MCP_URL points at a remote Vise MCP endpoint (for example https://<app>/api/mcp). Without it
// the server runs inside this process.

const { values } = parseArgs({
  options: { once: { type: 'boolean', default: false }, direction: { type: 'string' }, duration: { type: 'string' } },
});
const direction = (values.direction ?? process.env.AGENT_DIRECTION ?? 'PUT').toUpperCase() as OptionKind;
if (direction !== 'CALL' && direction !== 'PUT') throw new Error('--direction must be CALL or PUT.');
const trigger = Number(process.env.AGENT_VOL_TRIGGER ?? 0.6);
if (!(trigger > 0)) throw new Error('AGENT_VOL_TRIGGER must be a positive number, e.g. 0.6 for 60% annualized.');

const ctx = await connect();
const { account, wallet } = signer(ctx, 'AGENT_PRIVATE_KEY');
const buyerEns = ctx.config.ensAgentName ?? '';
const pair = ctx.config.ensPoolName?.split('.')[0] ?? '';

async function connectMcp(): Promise<Client> {
  const client = new Client({ name: 'vise-hedger', version: '1.0.0' });
  const url = process.env.MCP_URL?.trim();
  if (url) {
    await client.connect(new StreamableHTTPClientTransport(new URL(url)));
    log(`MCP: connected to ${url}`);
  } else {
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    await Promise.all([createViseMcpServer(() => Promise.resolve(ctx)).connect(serverSide), client.connect(clientSide)]);
    log('MCP: running the Vise server in this process (set MCP_URL to use a remote one)');
  }
  return client;
}
const mcp = await connectMcp();

/** Calls one MCP tool and parses its JSON result; a tool error becomes a ViseError. */
async function tool<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const result = await mcp.callTool({ name, arguments: args });
  const [first] = result.content as { type: string; text: string }[];
  let payload: T & { error?: { code: string; message: string } };
  try {
    payload = JSON.parse(first?.text ?? '{}');
  } catch {
    // Input validation errors come back as plain text, not JSON.
    throw new ViseError('MCP_TOOL_ERROR', 502, first?.text ?? `${name} failed.`);
  }
  if (result.isError || payload.error) {
    throw new ViseError(payload.error?.code ?? 'MCP_TOOL_ERROR', 502, payload.error?.message ?? `${name} failed.`);
  }
  return payload;
}

type Hedges = { pool: { spotPrice: string; ewmaVolatility: string }; hedges: { slotId: number; strikePrice: string; otmPercent: number }[] };
type Quote = {
  optionType: string;
  strikePriceQuote: string;
  premium: { total: string; symbol: string; decimals: number; currency: Address };
  maxPremiumQuote: string;
  ensCompliance: { withinSpendingCap: boolean | null; ensip26MaxPremiumUsd: string | null; ensError: string | null };
};
type BuyTx = { steps: { step: string; to: Address; data: Hex; required?: boolean | null }[] };

async function hedge(pool: Awaited<ReturnType<typeof readPool>>) {
  const durationSeconds = Math.min(Math.max(Number(values.duration ?? process.env.AGENT_DURATION_SECONDS ?? 3600), pool.minDuration), pool.maxDuration);

  const found = await tool<Hedges>('vise_discover_hedges', { pair, direction, maxOtmPercent: 5, minNotionalUsd: 100 });
  const target = found.hedges[0];
  if (!target) throw new ViseError('NO_HEDGE_AVAILABLE', 404, `No available ${direction} slot within 5% of spot.`);
  log(`discover  ${found.hedges.length} ${direction} slot(s); nearest is slot ${target.slotId} at ${target.strikePrice}, ${target.otmPercent}% out of the money`);

  const quote = await tool<Quote>('vise_quote_option', { slotId: target.slotId, durationSeconds, buyerEns });
  const premium = BigInt(quote.premium.total);
  const premiumText = `${formatUnits(premium, quote.premium.decimals)} ${quote.premium.symbol}`;
  log(`quote     ${quote.optionType} at ${quote.strikePriceQuote} for ${durationSeconds}s costs ${premiumText}`);

  // Policy: the ENSIP-26 record when the agent's name has one, otherwise the local cap.
  if (quote.ensCompliance.withinSpendingCap === null) {
    const cap = ctx.config.agentMaxPremiumUsd;
    if (Number(formatUnits(premium, quote.premium.decimals)) > cap) {
      throw new ViseError('EXCEEDS_LOCAL_CAP', 422, `The premium ${premiumText} is above AGENT_MAX_PREMIUM_USD (${cap}).`);
    }
    log(`policy    no agent.maxPremiumUsd record${buyerEns ? ` on ${buyerEns}` : ''}; local cap ${cap} USD holds`);
  } else {
    log(`policy    ${buyerEns} agent.maxPremiumUsd ${quote.ensCompliance.ensip26MaxPremiumUsd}: within cap`);
  }

  const balance = await ctx.client.readContract({ address: quote.premium.currency, abi: erc20Abi, functionName: 'balanceOf', args: [account.address] });
  if (balance < premium) {
    throw new ViseError('INSUFFICIENT_BALANCE', 422, `The agent holds ${formatUnits(balance, quote.premium.decimals)} ${quote.premium.symbol}; the premium is ${premiumText}.`);
  }

  // vise_build_buy_tx re-checks the cap and the ENSIP-28 wallet list, and guards the price.
  const built = await tool<BuyTx>('vise_build_buy_tx', {
    slotId: target.slotId,
    durationSeconds,
    maxPremiumQuote: quote.maxPremiumQuote,
    buyerEns,
    buyerAddress: account.address,
  });
  for (const step of built.steps) {
    if (step.step === 'approve' && step.required === false) continue;
    const hash = await wallet.sendTransaction({ to: step.to, data: step.data });
    const receipt = await ctx.client.waitForTransactionReceipt({ hash });
    if (receipt.status !== 'success') throw new ViseError('TX_REVERTED', 500, `${step.step} reverted: ${hash}`);
    log(`${step.step.padEnd(9)} ${hash}`);
  }
  log(`hedged    ${premiumText} paid; the slot is clamped as ERC-6909 claims until expiry`);
}

async function holdsActiveOption(context: Ctx, pool: Awaited<ReturnType<typeof readPool>>): Promise<boolean> {
  const options = await readOptions(context.client, pool);
  return options.some((option) => option.status === 'ACTIVE' && option.buyer.toLowerCase() === account.address.toLowerCase());
}

log(`Hedger ${account.address} on chain ${ctx.config.chainId}, hook ${ctx.deployment.hook}`);
if (!values.once) log(`Watching volatility; buys a ${direction} when it reaches ${(trigger * 100).toFixed(0)}% annualized`);

await every(15, values.once, async () => {
  const pool = await readPool(ctx);
  if (values.once) return hedge(pool);
  if (pool.sigma < trigger) return;
  if (await holdsActiveOption(ctx, pool)) return;
  log(`trigger   volatility ${(pool.sigma * 100).toFixed(1)}% at spot ${pool.spotPrice.toFixed(2)}`);
  await hedge(pool);
});
if (values.once) await mcp.close();
