import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
  buildBuyTx,
  checkSettlement,
  discoverHedges,
  quoteOption,
  toViseError,
  type Ctx,
} from '@vise-protocol/sdk';
import { isAddress } from 'viem';
import { z } from 'zod';

const duration = z
  .number()
  .int()
  .min(120)
  .max(86400)
  .describe('0DTE option tenor in seconds (120s-86400s on testnet; 1800s-86400s on mainnet).');
const buyerAddress = z
  .string()
  .refine((value) => isAddress(value), 'Not an address')
  .optional()
  .describe("The wallet that will sign. Defaults to the first ENSIP-28 account in the buyer's accounts.owned record.");

/**
 * The four Vise tools from `vise-protocol-docs/artifacts/mcp-tools.json`. Every tool reads live
 * chain and ENS state and returns JSON; none of them signs or holds a key.
 */
export function createViseMcpServer(getCtx: () => Promise<Ctx>): McpServer {
  const server = new McpServer({ name: '@vise-protocol/mcp-server', version: '1.0.0' });

  const run = async (work: (ctx: Ctx) => Promise<unknown>) => {
    try {
      const result = await work(await getCtx());
      return { content: [{ type: 'text' as const, text: JSON.stringify(result, null, 2) }] };
    } catch (cause) {
      const { code, message } = toViseError(cause);
      return { isError: true, content: [{ type: 'text' as const, text: JSON.stringify({ error: { code, message } }) }] };
    }
  };

  server.registerTool(
    'vise_discover_hedges',
    {
      description:
        'Resolves *.pools.vise.eth via ENSv2 and returns ranked available out-of-range 0DTE Call or Put liquidity slots matching target moneyness and minimum notional.',
      inputSchema: {
        pair: z.string().describe("Trading pair slug matching pool subname, e.g. 'eth-usdc' or 'wbtc-usdc'."),
        direction: z
          .enum(['CALL', 'PUT'])
          .describe('CALL for upside protection / upside capture; PUT for downside tail-risk hedging.'),
        maxOtmPercent: z
          .number()
          .positive()
          .default(5)
          .describe('Maximum distance out-of-the-money in percent relative to current spot price.'),
        minNotionalUsd: z.number().nonnegative().default(100).describe('Minimum collateral notional value in USD.'),
      },
      annotations: { readOnlyHint: true },
    },
    (input) => run((ctx) => discoverHedges(ctx, input)),
  );

  server.registerTool(
    'vise_quote_option',
    {
      description:
        "Calls ViseHook.quotePremium() onchain, verifies buyer's ENSIP-26 maxPremiumUsd cap, and checks ENSIP-31 settlement preference.",
      inputSchema: {
        slotId: z.number().int().positive().describe('Target available ViseHook liquidity slotId.'),
        durationSeconds: duration,
        buyerEns: z.string().describe("Buyer agent ENSv2 subname, e.g. 'macro-01.agents.vise.eth'."),
      },
      annotations: { readOnlyHint: true },
    },
    (input) => run((ctx) => quoteOption(ctx, input)),
  );

  server.registerTool(
    'vise_build_buy_tx',
    {
      description:
        'Validates ENSIP-26 spending limits and ENSIP-28 wallet consent, returning unsigned slippage-guarded calldata for ViseHook.buyOption().',
      inputSchema: {
        slotId: z.number().int().positive(),
        durationSeconds: duration,
        maxPremiumQuote: z
          .string()
          .regex(/^\d+$/)
          .describe('Maximum willing premium in smallest unit of quoteCurrency (e.g. 6-decimal USDC).'),
        buyerEns: z.string(),
        buyerAddress,
      },
      annotations: { readOnlyHint: true },
    },
    ({ buyerAddress: signer, ...input }) =>
      run((ctx) => buildBuyTx(ctx, { ...input, ...(signer && isAddress(signer) ? { buyerAddress: signer } : {}) })),
  );

  server.registerTool(
    'vise_check_settlement',
    {
      description:
        'Inspects an active or settled option position, live internal TWAP vs. strike tick, unrealized intrinsic payoff, and permissionless settlement readiness.',
      inputSchema: { optionId: z.number().int().positive() },
      annotations: { readOnlyHint: true },
    },
    (input) => run((ctx) => checkSettlement(ctx, input)),
  );

  return server;
}
