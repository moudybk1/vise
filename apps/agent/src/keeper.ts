import { settleExpired } from '@vise-protocol/sdk';
import { formatEther } from 'viem';
import { connect, every, log, signer } from './common.ts';

// Settlement keeper: every 6 seconds, settle whatever has expired. Settlement is permissionless,
// so anyone may run this; the caller earns each option's 2% keeper bounty.
//
//   npm run keeper            poll forever
//   npm run keeper -- --once  one pass, then exit

const once = process.argv.includes('--once');
const ctx = await connect();
const { key, account } = signer(ctx, 'KEEPER_PRIVATE_KEY', 'AGENT_PRIVATE_KEY');
const balance = await ctx.client.getBalance({ address: account.address });
log(`Keeper ${account.address} on chain ${ctx.config.chainId}, hook ${ctx.deployment.hook} (${formatEther(balance)} ETH for gas)`);
if (balance === 0n) log('This wallet has no ETH for gas: settlements will fail until it is funded.');

await every(6, once, async () => {
  const settled = await settleExpired(ctx, key);
  for (const result of settled) {
    const outcome = result.status === 'SETTLED_ITM' ? 'in the money' : result.status === 'SETTLED_OTM' ? 'out of the money' : 'settled';
    log(`Option ${result.optionId} settled ${outcome}: ${result.txHash}`);
  }
  if (once && settled.length === 0) log('Nothing has expired.');
});
