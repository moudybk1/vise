# 02 — System & Smart Contract Blueprint

**Protocol:** Vise (`ViseHook.sol`)  
**Core Dependencies:** Uniswap v4 (`v4-core`, `v4-periphery`), Solady (`FixedPointMathLib`, `ReentrancyGuardTransient`), ENSv2 (ENSIP-25, 26, 28, 31)

---

## 1. End-to-End Architecture Diagram

```text
+---------------------------------------------------------------------------------------+
|                          AUTONOMOUS AGENTS & TERMINAL LAYER                           |
|                                                                                       |
|  [External AI Agents]        [Vise Hedger Agent]            [Vise Web Terminal]       |
|   (Claude / ElizaOS /         (Monitors Vol/Macro ->         (Next.js 15 Dark Mode:   |
|    Coinbase AgentKit)          MCP -> Signs buyOption)        Tick Map, Yield, Sim)   |
+------------+----------------------------+--------------------------------+------------+
             | MCP (SSE / Stdio)          | REST / Viem                    | Wagmi / Viem
             v                            v                                v
+---------------------------------------------------------------------------------------+
|                            APPLICATION & KEEPER MIDDLEWARE                            |
|                                                                                       |
|  +------------------------+   +-------------------------+   +----------------------+  |
|  | @vise-protocol/        |   | Next.js API / SDK Layer |   | Settlement Keeper    |  |
|  | mcp-server             |   | - Lean Mode: Direct RPC |   | - Watches active     |  |
|  | - discover_hedges      |   |   Multicall + 5s Cache  |   |   expiry queue       |  |
|  | - quote_0dte_option    |   | - Prod Mode: Ponder DB  |   | - Calls settleOption |  |
|  | - build_buy_tx         |   |   + Redis Cache         |   | - Claims 2% USDC fee |  |
|  +-----------+------------+   +------------+------------+   +----------+-----------+  |
+--------------|-----------------------------|---------------------------|--------------+
               |                             |                           |
               +-----------------------------+---------------------------+
                                             | JSON-RPC / WebSocket
                                             v
+---------------------------------------------------------------------------------------+
|                       ONCHAIN PROTOCOL LAYER (SEPOLIA / UNICHAIN)                     |
|                                                                                       |
|  +---------------------------------------+   +-------------------------------------+  |
|  |          ENSv2 Registry Layer         |   |        Uniswap v4 PoolManager       |  |
|  |  - eth-usdc.pools.vise.eth            |   |  - Active Spot AMM Curves           |  |
|  |  - macro-01.agents.vise.eth           |   |  - ERC-6909 Internal Claim Vault    |  |
|  |  - ENSIP-25/26/28/31 Live Records     |   +------------------+------------------+  |
|  +-------------------+-------------------+                      ^                     |
|                      | Read/Verify                              | unlockCallback()    |
|                      v                                          | modifyLiquidity()   |
|  +--------------------------------------------------------------+------------------+  |
|  |                      ViseHook.sol (BaseHook — 2 Flags Only)                     |  |
|  |                                                                                 |  |
|  |  [Hook Callbacks]                     [Core Option Engine]                      |  |
|  |  - afterInitialize()                  - depositOORLiquidity()                   |  |
|  |  - afterSwap() [with Anti-Pollution   - buyOption() [USDC Premium + ERC-6909]   |  |
|  |    Guard for internal auto-swaps]     - settleOption() [TWAP ITM/OTM + ENSIP31] |  |
|  |                                       - withdrawSlot() [isLocked Guard]         |  |
|  |                                       - claimPremiums() & claimUnlocked()       |  |
|  |                                                                                 |  |
|  |  [Internal Libraries]                                                           |  |
|  |  - ViseTypes.sol   |   ViseOracle.sol (TWAP + EWMA)   |   VisePricing.sol       |  |
|  +---------------------------------------------------------------------------------+  |
+---------------------------------------------------------------------------------------+
```

---

## 2. Smart Contract Architecture (`contracts/src/`)

### 2.1 Minimal Hook Permissions (2 Flags Only)
`ViseHook` explicitly enables **only** two hook callbacks:
```solidity
function getHookPermissions() public pure override returns (Hooks.Permissions memory) {
    return Hooks.Permissions({
        beforeInitialize: false,
        afterInitialize: true,   // Seed TWAP ring buffer, EWMA floor, and dynamic quoteCurrency
        beforeAddLiquidity: false,
        afterAddLiquidity: false,
        beforeRemoveLiquidity: false, // Omitted: ViseHook owns positions directly; guarded in withdrawSlot()
        afterRemoveLiquidity: false,
        beforeSwap: false,
        afterSwap: true,         // Update TWAP + EWMA variance (guarded against internal settlement swaps)
        beforeDonate: false,
        afterDonate: false,
        beforeSwapReturnDelta: false,
        afterSwapReturnDelta: false,
        afterAddLiquidityReturnDelta: false,
        afterRemoveLiquidityReturnDelta: false
    });
}
```

### 2.2 Dynamic `quoteCurrency` Configuration
Uniswap v4 requires `currency0 < currency1` numerically by contract address. Therefore, USDC is not guaranteed to be `currency1` across every deployment or testnet mock pair.
- Each pool stores `PoolConfig` during initialization:
  - `Currency quoteCurrency` (USDC — used for 100% of premiums, protocol fees, keeper bounties, and Put collateral).
  - `Currency baseCurrency` (WETH/WBTC — used for Call collateral).
  - `bool quoteIsCurrency1` (cached boolean to orient tick math cleanly: when `quoteIsCurrency1 == true`, price increases with tick; when `false`, price inverts cleanly).

### 2.3 Core Data Structures (`ViseTypes.sol`)

```solidity
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {PoolId} from "v4-core/types/PoolId.sol";
import {Currency} from "v4-core/types/Currency.sol";

enum OptionType {
    CALL, // Single-sided baseCurrency (above spot price)
    PUT   // Single-sided quoteCurrency (below spot price)
}

enum OptionStatus {
    NONE,
    ACTIVE,
    SETTLED_ITM,
    SETTLED_OTM
}

enum UnlockAction {
    DEPOSIT_OOR,
    CLAMP_FOR_OPTION,
    SETTLE_OPTION,
    WITHDRAW_SLOT
}

struct PoolConfig {
    Currency baseCurrency;
    Currency quoteCurrency;
    bool quoteIsCurrency1;
    bool initialized;
    uint32 twapWindow;         // e.g., 30s on Sepolia demo; 300s on Mainnet
    uint128 minSigmaX18;       // Volatility floor, e.g., 0.40e18 (40% annualized)
    uint256 minPremiumQuote;   // Anti-griefing floor in quoteCurrency (e.g., 1e6 = 1 USDC)
}

struct LiquiditySlot {
    address lpOwner;
    PoolId poolId;
    int24 tickLower;
    int24 tickUpper;
    uint128 liquidity;
    bool isLocked;
    bool withdrawn;
    uint256 activeOptionId;
    uint256 totalPremiumEarned; // Denominated in quoteCurrency
}

struct OptionPosition {
    uint256 slotId;
    PoolId poolId;
    address buyer;
    bytes32 buyerEnsNode;       // ENSv2 node hash (ENSIP-25/26)
    OptionType optionType;
    int24 strikeTick;           // Midpoint tick: (tickLower + tickUpper) / 2
    Currency collateralCurrency;// baseCurrency (Call) or quoteCurrency (Put)
    uint256 collateralAmount;   // Exact ERC-6909 claim amount minted on clamp
    uint256 premiumPaid;        // Total paid in quoteCurrency
    uint256 keeperBounty;       // 2% of premiumPaid in quoteCurrency
    uint64 createdAt;
    uint64 expiry;
    bool settleInQuote;         // Driven by ENSIP-31 preference
    OptionStatus status;
}

struct OracleObservation {
    uint32 blockTimestamp;
    int56 tickCumulative;
    bool initialized;
}

struct PoolOracleState {
    uint16 index;
    uint16 cardinality;         // Fixed ring buffer size, e.g., 32 slots
    int24 lastTick;
    uint32 lastTimestamp;
    uint128 ewmaVarianceX18;    // Annualized realized variance scaled 1e18
}
```

---

## 3. Oracle Anti-Pollution Guard & Volatility Math (`ViseOracle.sol`)

### 3.1 Anti-Pollution Guard in `afterSwap`
When a Call option settles ITM and `option.settleInQuote == true`, `ViseHook` swaps `buyerPayoff` from `baseCurrency` into `quoteCurrency` internally inside `unlockCallback`. To prevent this settlement swap from corrupting the TWAP or artificially spiking EWMA volatility:

```solidity
bytes32 public constant INTERNAL_SETTLEMENT_MAGIC = keccak256("VISE_INTERNAL_SETTLEMENT_V1");

function _afterSwap(
    address sender,
    PoolKey calldata key,
    IPoolManager.SwapParams calldata,
    BalanceDelta,
    bytes calldata hookData
) internal override returns (bytes4, int128) {
    // Anti-pollution guard: ignore internal ENSIP-31 settlement swaps initiated by ViseHook
    if (sender == address(this) && hookData.length == 32 && bytes32(hookData) == INTERNAL_SETTLEMENT_MAGIC) {
        return (BaseHook.afterSwap.selector, 0);
    }

    PoolId poolId = key.toId();
    (, int24 currentTick,,) = poolManager.getSlot0(poolId);
    _recordObservationAndVol(poolId, currentTick);
    return (BaseHook.afterSwap.selector, 0);
}
```

### 3.2 Ring-Buffer TWAP & EWMA Variance
- **TWAP Computation:** On every public swap where `block.timestamp > lastTimestamp`, append `(blockTimestamp, prevCumulative + int56(lastTick) * int56(uint56(dt)))` to `observations[poolId][nextIndex]`.
- At `settleOption()`, compute `twapTick = (cumNow - cumTarget) / int56(uint56(twapWindow))` using binary search over the ring buffer (or linear extrapolation if zero swaps occurred since the last observation).
- **EWMA Realized Variance:**
  - Clamp `absDeltaTick = min(|currentTick - lastTick|, MAX_TICK_DELTA)` (e.g., `MAX_TICK_DELTA = 1000`, ~10% per step) to neutralize flash-swap oracle distortion.
  - Convert tick return to log-return squared: $r^2 pprox (\Delta	ext{tick} 	imes 0.0001)^2$.
  - Annualize over `dt` (clamped to `minDt = 12s`) and blend with decay factor $\lambda = 0.94$:
    $$\sigma^2_{	ext{new}} = 0.94 \cdot \sigma^2_{	ext{old}} + 0.06 \cdot rac{r^2 \cdot 31{,}536{,}000}{\max(dt, 12)}$$

---

## 4. Option Pricing & Exact Settlement Mathematics

### 4.1 Deterministic Onchain Pricing (`VisePricing.sol`)
Computed strictly in `quoteCurrency` (USDC) using Solady `FixedPointMathLib`:

1. Compute notional value of the OOR slot in `quoteCurrency`:
   - For **PUT**: `notionalQuote = collateralAmount` (already in USDC).
   - For **CALL**: `notionalQuote = collateralAmount * spotPriceQuotePerBase` (derived from `slot0.sqrtPriceX96`).
2. Compute annualized volatility: $\sigma = \max(\sqrt{	ext{ewmaVarianceX18}}, 	ext{minSigmaX18})$.
3. Compute annualized time-to-expiry: $	au = T / 31{,}536{,}000$.
4. Compute ATM Brenner-Subrahmanyam base premium:
   $$	ext{BasePrem} = 	ext{notionalQuote} 	imes 0.398942 	imes \sigma 	imes \sqrt{	au}$$
5. Apply OTM exponential moneyness decay ($m = |P_{	ext{spot}} - K| / P_{	ext{spot}}$, $k = 1.2$):
   $$	ext{PremiumQuote} = \max\left(	ext{minPremiumQuote},\; 	ext{BasePrem} 	imes \exp\left(-k \cdot rac{m}{\sigma \cdot \sqrt{	au}}ight)ight)$$
6. Split `PremiumQuote` atomically inside `buyOption()`:
   - `lpShare = (premium * 9400) / 10000` (94% credited to `claimablePremiums[lpOwner][quoteCurrency]`)
   - `keeperBounty = (premium * 200) / 10000` (2% escrowed on `OptionPosition`)
   - `protocolFee = premium - lpShare - keeperBounty` (4% credited to `protocolTreasury`, zero rounding dust)

### 4.2 Exact Bad-Debt-Free Settlement Math
Let $K$ be strike price at `strikeTick` (`quote` per `base`) and $P_T$ be settlement TWAP price at `twapTick`. All division rounds **down** for `buyerPayoff` (`mulDivDown`) and gives the exact remainder to the LP (`lpReturn = collateralAmount - buyerPayoff`).

| Option Type | Condition | `buyerPayoff` (in Collateral Token) | `lpReturn` (in Collateral Token) | Economic Verification |
| :--- | :--- | :--- | :--- | :--- |
| **CALL** ($Q_{	ext{base}}$ locked) | OTM ($P_T \le K$) | `0` | $Q_{	ext{base}}$ | LP recovers 100% base collateral + keeps 94% upfront USDC premium. |
| **CALL** ($Q_{	ext{base}}$ locked) | ITM ($P_T > K$) | $Q_{	ext{base}} \cdot rac{P_T - K}{P_T}$ | $Q_{	ext{base}} - 	ext{buyerPayoff}$ | LP's retained base tokens equal value $Q_{	ext{base}} \cdot K$ in USDC + 94% upfront premium. Buyer receives exact intrinsic profit. |
| **PUT** ($Q_{	ext{quote}}$ locked) | OTM ($P_T \ge K$) | `0` | $Q_{	ext{quote}}$ | LP recovers 100% USDC collateral + keeps 94% upfront USDC premium. |
| **PUT** ($Q_{	ext{quote}}$ locked) | ITM ($P_T < K$) | $Q_{	ext{quote}} \cdot rac{K - P_T}{K}$ | $Q_{	ext{quote}} - 	ext{buyerPayoff}$ | Strictly bounded by $Q_{	ext{quote}}$ even if $P_T 	o 0$. Zero insolvency possible. |

### 4.3 ERC-6909 Internal Accounting Lifecycle
1. **Clamp (`buyOption`):** Inside `unlockCallback(CLAMP_FOR_OPTION)`, call `poolManager.modifyLiquidity(key, {tickLower, tickUpper, liquidityDelta: -int128(slot.liquidity)}, "")`. Read the exact positive `BalanceDelta` returned for the single-sided collateral currency, then call `poolManager.mint(address(this), collateralCurrency.toId(), exactCollateralAmount)`. Zero external ERC-20 transfers occur for collateral.
2. **Settle (`settleOption`):** Inside `unlockCallback(SETTLE_OPTION)`, call `poolManager.burn(address(this), collateralCurrency.toId(), option.collateralAmount)`:
   - **OTM & Still OOR:** Re-seat via `poolManager.modifyLiquidity(key, +L)` using the burned claim balance.
   - **OTM & Spot Drifted In-Range:** Credit `claimableUnlocked[lpOwner][collateralCurrency] += option.collateralAmount` (leave as ERC-6909 or transfer on claim).
   - **ITM:**
     - If `optionType == CALL && option.settleInQuote == true`: swap `buyerPayoff` internally via `poolManager.swap(..., INTERNAL_SETTLEMENT_MAGIC)` and call `poolManager.take(quoteCurrency, buyer, quoteOut)`.
     - Else: call `poolManager.take(collateralCurrency, buyer, buyerPayoff)`.
     - Credit `lpReturn` to `claimableUnlocked[lpOwner][collateralCurrency]` (and let LP withdraw or re-deploy at their chosen new OOR tick).

---

## 5. ENSv2 Namespace & Record Architecture

Vise integrates **four ENSIPs** functionally (no cosmetic-only name display):

| Subname Pattern | ENSIP | Record Key | Functional Role in Vise |
| :--- | :--- | :--- | :--- |
| `eth-usdc.pools.vise.eth` | ENSIP-26 | `vise.hookAddress` | Dynamically resolves `ViseHook` address for agents & UI. |
| `eth-usdc.pools.vise.eth` | ENSIP-26 | `vise.poolId` | Resolves canonical Uniswap v4 `PoolId` bytes32. |
| `eth-usdc.pools.vise.eth` | ENSIP-26 | `agent.mcp` | Points AI agents to `https://mcp.vise.exchange/sse`. |
| `macro-01.agents.vise.eth` | ENSIP-25 | `agent.registry` | Links agent subname to onchain ERC-8004 agent registry entry. |
| `macro-01.agents.vise.eth` | ENSIP-26 | `agent.maxPremiumUsd` | Hard spending guardrail checked by SDK/MCP before signing `buyOption()`. |
| `macro-01.agents.vise.eth` | ENSIP-28 | `accounts.owned` | Signed consent binding agent EOA/Smart Account to its ENS subname. |
| `macro-01.agents.vise.eth` | ENSIP-31 | `payment.preference` | Declares preferred ITM settlement token (e.g., USDC vs WETH), driving `settleInQuote`. |
