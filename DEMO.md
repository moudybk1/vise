# Demo video and submission notes

## 3-minute video script

Record <https://vise-omega.vercel.app> on Sepolia with a browser wallet that holds a little Sepolia ETH. Before you start, open `/terminal`, connect, and mint test tokens once, so that nothing waits on a faucet while you record. Every number below comes from the chain, so yours will differ.

| Time | On screen | Say |
| --- | --- | --- |
| 0:00–0:20 | Landing page | "Concentrated liquidity that sits out of range earns nothing. Vise is a Uniswap v4 hook that turns that idle range into fully collateralized options that expire within a day. A buyer pays one fixed premium, and the payoff can never exceed the collateral." |
| 0:20–0:45 | `/terminal`, the histogram | "This is the live pool on Sepolia. Grey is ordinary liquidity. The white bars are Vise slots, LP ranges deposited through the hook above and below spot. The site reads the hook and pool from `eth-usdc.pools.vise.eth` on ENS v2, not from an address in its config." Open the *ENS and MCP* tab for a second. |
| 0:45–1:05 | *Provide liquidity* | Deposit 1 mWETH as a Call 1% above spot. "An LP deposits single-sided liquidity out of range. It becomes a slot, and 94% of every premium it sells goes to the LP." |
| 1:05–1:35 | *Testnet*, then *Agent buys a Call* | "Now an autonomous agent. It talks to the Vise MCP server, discovers the nearest slot, quotes it onchain, and checks the spending cap and wallet list in `macro-01.agents.vise.eth`. Then it buys." Point at the steps it lists, then at the amber bar: "The range has left the curve. It is held as ERC-6909 claims in the PoolManager until expiry." |
| 1:35–2:00 | *Buy an option*, 2m, buy with your wallet | "Anyone can buy too. The premium is fixed before you sign: here it is the 1 mUSDC floor for two minutes." |
| 2:00–2:30 | *Testnet* +5%, then the position | "A macro shock: a real swap through the pool. Settlement uses the hook's own 30-second TWAP, never the last trade." The bar turns emerald. "In the money." |
| 2:30–2:50 | Countdown ends, *Settle* | "At expiry anyone can settle and earn the 2% keeper bounty. The payoff is swapped to mUSDC inside the same unlock, and that swap never touches the oracle." Show *Buyer received* and the LP's claim. |
| 2:50–3:00 | README, *Live on Sepolia* | "Every step is a Sepolia transaction, the source is verified, and it is all open source." |

If a judge's shock leaves a side without a slot, the site deposits a fresh one within about a minute of someone opening the terminal. Expired options settle themselves a minute after expiry.

## Uniswap developer feedback form

<https://developers.uniswap.org/hackathon-feedback>. The name, email and Telegram fields, and the terms checkbox, are yours to fill in. Suggested answers for the rest:

- **Which hackathon:** ETHGlobal Agentic Markets
- **Completed a project:** Yes
- **What did you build:** Vise, a Uniswap v4 hook that turns out-of-range concentrated liquidity into fully collateralized, fixed-premium options that expire within a day. It ships with an MCP server and an autonomous hedging agent that discovers pools and its spending policy through ENS. Live: https://vise-omega.vercel.app. Code: https://github.com/moudybk1/vise
- **AI-powered or agentic:** Yes: a bot / agent that executes onchain actions
- **Integrated Uniswap:** Yes
- **Time to first integration:** a judgement call. The hook itself took more than 8 hours.
- **Biggest blocker:** `BaseHook` and `HookMiner` are gone from v4-periphery's main branch, while most tutorials still import them. Contract size is another: a hook that holds positions, prices options and keeps an oracle is close to EIP-170 straight away.
- **Hardest part of an agentic app:** keeping keys out of the server. Every MCP tool returns unsigned calldata, and the agent signs locally.
- **Docs and support ratings, support used, continue building:** yours to decide.
- **What support was missing:** a documented paragraph on `noSelfCall` (a hook's own PoolManager calls skip its callbacks), guidance on splitting a hook across contracts, and a canonical test swap router on each testnet.
- **Additional feedback:** the full write-up is https://github.com/moudybk1/vise/blob/main/FEEDBACK.md

## Etherscan verification

The hook, both mock tokens and the swap router are verified on Sourcify and Blockscout. Etherscan needs your API key, which is free at etherscan.io/myapikey. With `ETHERSCAN_API_KEY` set, run this from `contracts/`:

```bash
forge verify-contract 0x0290F5Acc71d66578072e54d089A39a0329FD040 src/ViseHook.sol:ViseHook --chain sepolia --etherscan-api-key $ETHERSCAN_API_KEY --constructor-args $(cast abi-encode "f(address,address,address)" 0xE03A1074c86CFeDd5C142C4F04F1a1536e203543 0xaa2A50eD004661464a26877332d0394082c46948 0xaa2A50eD004661464a26877332d0394082c46948) --watch
```
