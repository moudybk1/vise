// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {PoolId} from "v4-core/src/types/PoolId.sol";
import {Currency} from "v4-core/src/types/Currency.sol";

enum OptionType {
    CALL, // Single-sided baseCurrency (above spot price)
    PUT // Single-sided quoteCurrency (below spot price)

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
    WITHDRAW_SLOT,
    CLAIM_UNLOCKED
}

/// @notice Risk parameters the guardian sets when it allowlists a pool, before the pool is initialized.
struct PoolParams {
    Currency quoteCurrency; // Must be one of the pool's two currencies
    uint32 twapWindow; // e.g. 30s on the Sepolia demo; 300s on mainnet
    uint32 minDuration; // Shortest option tenor in seconds
    uint32 maxDuration; // Longest option tenor in seconds
    uint128 minSigmaX18; // Volatility floor, e.g. 0.40e18 (40% annualized)
    uint256 minPremiumQuote; // Anti-griefing premium floor in quoteCurrency
    uint256 minSlotNotionalQuote; // Smallest slot the hook accepts, valued in quoteCurrency
}

struct PoolConfig {
    Currency baseCurrency;
    Currency quoteCurrency;
    bool quoteIsCurrency1; // true: price (quote per base) rises with tick
    bool initialized;
    uint32 twapWindow;
    uint128 minSigmaX18;
    uint256 minPremiumQuote;
    uint256 minSlotNotionalQuote;
    uint32 minDuration;
    uint32 maxDuration;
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
    bytes32 buyerEnsNode; // ENS node hash of the buying agent (policy is checked offchain)
    OptionType optionType;
    int24 strikeTick; // Midpoint tick: (tickLower + tickUpper) / 2
    Currency collateralCurrency; // baseCurrency (Call) or quoteCurrency (Put)
    uint256 collateralAmount; // Exact ERC-6909 claim amount minted on clamp
    uint256 premiumPaid; // Total paid in quoteCurrency
    uint256 keeperBounty; // 2% of premiumPaid in quoteCurrency
    uint64 createdAt;
    uint64 expiry;
    bool settleInQuote; // Buyer's payout preference (ENSIP-31)
    OptionStatus status;
}

struct OracleObservation {
    uint32 blockTimestamp;
    int56 tickCumulative;
    bool initialized;
}

/// @dev Packs into one storage slot, so a swap touches this slot and one observation.
struct PoolOracleState {
    uint16 index; // Position of the newest observation in the ring buffer
    uint16 cardinality; // Number of populated observations
    int24 lastTick; // Tick after the most recent public swap
    uint32 lastTimestamp; // Timestamp of the most recent public swap
    int56 tickCumulative; // Tick-seconds accumulated up to lastTimestamp
    uint112 ewmaVarianceX18; // Annualized realized variance scaled 1e18
}

event PoolConfigured(
    PoolId indexed poolId,
    Currency baseCurrency,
    Currency quoteCurrency,
    bool quoteIsCurrency1,
    uint32 twapWindow,
    uint128 minSigmaX18
);

event SlotCreated(
    uint256 indexed slotId,
    address indexed lpOwner,
    PoolId indexed poolId,
    int24 tickLower,
    int24 tickUpper,
    uint128 liquidity
);

event OptionPurchased(
    uint256 indexed optionId,
    uint256 indexed slotId,
    address indexed buyer,
    bytes32 buyerEnsNode,
    OptionType optionType,
    uint256 collateralAmount,
    uint256 premiumQuote,
    uint64 expiry,
    bool settleInQuote
);

event OptionSettled(
    uint256 indexed optionId,
    uint256 indexed slotId,
    OptionStatus status,
    int24 settlementTwapTick,
    uint256 buyerPayoff,
    uint256 lpReturn,
    address indexed keeper
);

/// @notice An in-the-money Call was paid out in quoteCurrency through the pool (ENSIP-31 preference).
event SettlementSwapped(uint256 indexed optionId, uint256 baseSold, uint256 quoteOut);

/// @notice Emitted after every public swap. The TWAP is not included: computing it walks the ring
///         buffer, which every swapper would pay for. Indexers derive it from the tick series.
event OracleUpdated(PoolId indexed poolId, int24 spotTick, uint128 ewmaVarianceX18);

event SlotWithdrawn(uint256 indexed slotId, address indexed lpOwner, uint256 amount0, uint256 amount1);

event PremiumsClaimed(address indexed account, Currency indexed currency, uint256 amount);

event UnlockedClaimed(address indexed account, Currency indexed currency, uint256 amount);

event PauseSet(bool paused);

event GuardianSet(address guardian);

event TreasurySet(address treasury);

error NotGuardian();
error EntryPaused();
error InvalidPoolParams();
error PoolNotAllowed();
error PoolAlreadyInitialized();
error PoolNotInitialized();
error InvalidTickRange();
error ZeroLiquidity();
error SlotBelowMinNotional(uint256 notionalQuote, uint256 minNotionalQuote);
error SlotNotOutOfRange();
error SlotNotAvailable();
error SlotAlreadyLocked();
error SlotLockedUntil(uint64 expiry);
error NotSlotOwner();
error InvalidDuration();
error PremiumExceedsMax(uint256 premium, uint256 maxPremium);
error OptionNotActive();
error OptionNotExpired(uint64 expiry);
error NothingToClaim();
error UnexpectedUnlock();
