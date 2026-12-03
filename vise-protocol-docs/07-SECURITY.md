# 07 — Security Architecture, Threat Model & Formal Verification

---

## 1. DeFi & Agentic Threat Matrix

| Threat Vector | Severity | Attack Mechanism | Vise Mitigation |
| :--- | :--- | :--- | :--- |
| **Flash-Loan Expiry Manipulation** | **Critical** | Attacker borrows massive capital in the expiry block to push `slot0.tick` past strike, calls `settleOption()`, and repays flash loan. | `settleOption()` strictly reads the multi-block **Ring-Buffer TWAP**—never raw `slot0.tick`. Single-block price spikes have negligible impact. |
| **Oracle Pollution via ENSIP-31 Auto-Swap** | **Critical** | Internal `ViseHook` settlement swap (WETH -> USDC) triggers `afterSwap()`, distorting TWAP and spiking EWMA volatility for subsequent options. | `ViseHook` passes `INTERNAL_SETTLEMENT_MAGIC` in `hookData`; `afterSwap()` verifies `sender == address(this)` + magic bytes and returns early without mutating oracle state. External callers cannot spoof `sender == address(this)`. |
| **`unlockCallback` Spoofing** | **Critical** | External attacker directly calls `unlockCallback()` with crafted calldata to drain ERC-6909 claims. | Strict `onlyPoolManager` check (`msg.sender == address(poolManager)`) combined with EIP-1153 transient storage flag (`_unlockPending`) asserting Vise itself initiated the unlock. |
| **ERC-6909 Accounting Drift / Insolvency** | **Critical** | Rounding discrepancies between `modifyLiquidity(-L)` and payoff math leave Hook short of ERC-6909 claims. | Record the exact `BalanceDelta` returned during clamp per `optionId`; round `buyerPayoff` strictly **down** (`mulDivDown`) and assign `lpReturn = collateralAmount - buyerPayoff` (zero dust drift). |
| **Reentrancy & Non-Standard Tokens** | **High** | Fee-on-transfer, rebasing, or ERC-777 callback tokens re-enter `buyOption()` or `claimUnlocked()`. | Solady `ReentrancyGuardTransient` (EIP-1153), strict CEI (*Checks-Effects-Interactions*), and pool allowlist rejecting fee-on-transfer/rebasing tokens. |
| **Wash-Swap Volatility Suppression** | **High** | Attacker executes micro-swaps to suppress EWMA variance and purchase severely underpriced 0DTE options. | Enforces hard volatility floor `minSigmaX18` (e.g., `40%` annualized) and clamps per-step tick delta (`MAX_TICK_DELTA = 1000`) so wash trades cannot collapse or spike EWMA. |
| **Currency Ordering Assumption Bug** | **High** | Hardcoding USDC as `currency1` breaks accounting if USDC address `<` WETH address on a target chain. | Dynamically stores `quoteCurrency`, `baseCurrency`, and `quoteIsCurrency1` in `PoolConfig` during initialization; all tick comparisons branch explicitly on `quoteIsCurrency1`. |
| **Expired Option Lock Griefing** | **Medium** | Buyer abandons an OTM option to keep LP capital locked indefinitely. | `settleOption()` is 100% **permissionless** and escrows a guaranteed **2% USDC Keeper Bounty** upfront, ensuring profitable automated settlement within 1–2 blocks. |
| **ENSv2 Identity Spoofing** | **Medium** | Rogue wallet submits another agent's `ensNode` to bypass limits or hijack ENSIP-31 settings. | SDK/MCP verifies `msg.sender` appears inside the signed ENSIP-28 `accounts.owned` record of `buyerEnsNode`; onchain `settleInQuote` only benefits `option.buyer` (cannot divert funds to another address). |
| **Dust Lock Griefing** | **Medium** | Attacker locks large LP slots with negligible premiums or creates unprofitable keeper bounties. | Enforces `MIN_SLOT_NOTIONAL` and `minPremiumQuote` (`>= 1 USDC` testnet / `>= 5 USDC` mainnet). |

---

## 2. Formal Smart Contract Invariants (Foundry Stateful Fuzzing)

`contracts/test/ViseInvariant.t.sol` runs `10,000` stateful fuzz sequences across randomized swaps, LP deposits, option purchases, settlements, and withdrawals asserting 6 mathematical invariants at every step:

1. **ERC-6909 Solvency Invariant:**
   `poolManager.balanceOf(address(hook), currencyId) >= sum(activeOptions[currency].collateralAmount) + sum(claimableUnlocked[currency])`
2. **Payoff Conservation Invariant:**
   For every settled option: `buyerPayoff + lpReturn == option.collateralAmount` (strict equality, zero wei leaked).
3. **Premium Conservation Invariant:**
   For every purchased option: `lpShare + protocolFee + keeperBounty == premiumPaid` (all in `quoteCurrency`).
4. **Principal Lock Integrity Invariant:**
   Whenever `slots[slotId].isLocked == true`, any call to `withdrawSlot(slotId)` MUST revert with `SlotLockedUntil`.
5. **Strict Single-Sided OOR Invariant:**
   No Call option is active unless `spotAtPurchase < strikeLower` (oriented by `quoteIsCurrency1`); no Put option unless `spotAtPurchase > strikeUpper`.
6. **Oracle Immunity Invariant:**
   Internal ENSIP-31 settlement swaps produce **zero state delta** in `poolOracles[poolId].ewmaVarianceX18` and `observations`.

---

## 3. Emergency Controls & Unstoppable Exits

- **Scoped Guardian Pause (3-of-5 Multisig in Mainnet):** May pause **only** new risk entry functions (`depositOORLiquidity()` and `buyOption()`).
- **Unstoppable User Exits:** `settleOption()`, `withdrawSlot()` (for unlocked slots), `claimPremiums()`, and `claimUnlocked()` can **never** be paused or censored by any admin key.
- **No Upgradeability on Core Accounting:** `ViseHook.sol` is deployed as an immutable `CREATE2` contract—zero proxy admin keys can touch locked ERC-6909 collateral.

---

## 4. Pre-Mainnet Audit Checklist
- Static analysis: **Slither** + **Aderyn** with zero unresolved High/Medium findings.
- Fuzzing & Formal Verification: **Foundry Invariant Suite** (100k runs) + **Certora / Halmos** symbolic verification of `VisePricing.sol` and `ViseSettlement` payoff bounds.
- Independent Audit: 2-week competitive audit (Cantina / Spearbit / Sherlock) + Immunefi bug bounty prior to lifting the initial `$5M` mainnet TVL cap.
