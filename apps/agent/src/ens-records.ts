import { readPool, resolverAbi } from '@vise-protocol/sdk';
import { createWalletClient, http, toHex } from 'viem';
import { normalize, packetToBytes } from 'viem/ens';
import { addressOfKeyOrNull, connect, log, signer } from './common.ts';

// Prints the ENS text records that make the pool discoverable and give the agent its policy.
//
//   npm run ens:records             print them
//   npm run ens:records -- --write  set the ones that differ, signing with ENS_OWNER_PRIVATE_KEY
//
// --write targets an ENSv2 PermissionedResolver (setText takes the DNS-encoded name), the
// resolver that serves each name or its closest ancestor. The key needs ROLE_SET_TEXT on it.

const write = process.argv.includes('--write');
const ctx = await connect();
const { config, deployment } = ctx;
const pool = await readPool(ctx);
const agentWallet = addressOfKeyOrNull(process.env.AGENT_PRIVATE_KEY);
const appUrl = process.env.PUBLIC_APP_URL?.trim().replace(/\/$/, '');

const names: [name: string | null, envName: string, records: [key: string, value: string | null, why?: string][]][] = [
  [
    config.ensPoolName,
    'ENS_POOL_NAME',
    [
      ['vise.hookAddress', deployment.hook],
      ['vise.poolId', deployment.poolId],
      ['vise.quoteCurrency', pool.quote.address],
      ['agent.mcp', appUrl ? `${appUrl}/api/mcp` : null, 'set PUBLIC_APP_URL to the deployed site'],
    ],
  ],
  [
    config.ensAgentName,
    'ENS_AGENT_NAME',
    [
      ['agent.role', '0dte-hedging-agent'],
      ['agent.maxPremiumUsd', String(config.agentMaxPremiumUsd)],
      ['accounts.owned', agentWallet ? `eip155:${config.chainId}:${agentWallet}` : null, 'set AGENT_PRIVATE_KEY'],
      ['payment.preference', `eip155:${config.chainId}/erc20:${pool.quote.address}`],
    ],
  ],
];

for (const [name, envName, records] of names) {
  console.log(`\n${name ?? `(${envName} is not set)`}`);
  for (const [key, value, why] of records) console.log(`  ${key.padEnd(22)} ${value ?? `-- ${why}`}`);
}
console.log('\nagent.registry (ENSIP-25) is left out: it points at an ERC-8004 registry entry, which this project does not create.');

if (write) {
  const client = ctx.ensClient;
  if (!client) {
    console.error(`\nENS is not available on chain ${config.chainId}. Set ENS_RPC_URL to a Sepolia or mainnet endpoint.`);
    process.exit(1);
  }
  // The owner signs on the ENS chain, which may differ from the pool's chain.
  const { account } = signer(ctx, 'ENS_OWNER_PRIVATE_KEY');
  const wallet = createWalletClient({ account, chain: client.chain, transport: http(config.ensRpcUrl ?? config.rpcUrls[0]) });
  log(`Writing as ${account.address} on chain ${client.chain?.id}`);
  const ur = config.ensUniversalResolver ? { universalResolverAddress: config.ensUniversalResolver } : {};
  for (const [name, , records] of names) {
    if (!name) continue;
    const normalized = normalize(name);
    const resolver = await client.getEnsResolver({ name: normalized, ...ur });
    for (const [key, value] of records) {
      if (value === null) continue;
      const current = await client.getEnsText({ name: normalized, key, ...ur }).catch(() => null);
      if (current === value) {
        log(`${name} ${key} already set`);
        continue;
      }
      const hash = await wallet.writeContract({
        address: resolver,
        abi: resolverAbi,
        functionName: 'setText',
        args: [toHex(packetToBytes(normalized)), key, value],
        chain: client.chain,
      });
      await client.waitForTransactionReceipt({ hash });
      log(`${name} ${key} set: ${hash}`);
    }
  }
} else {
  console.log('\nSet these in the ENS app, or rerun with --write and ENS_OWNER_PRIVATE_KEY.');
}
