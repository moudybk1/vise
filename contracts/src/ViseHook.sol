// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {IPoolManager} from "v4-core/src/interfaces/IPoolManager.sol";
import {IHooks} from "v4-core/src/interfaces/IHooks.sol";
import {IUnlockCallback} from "v4-core/src/interfaces/callback/IUnlockCallback.sol";
import {Hooks} from "v4-core/src/libraries/Hooks.sol";
import {StateLibrary} from "v4-core/src/libraries/StateLibrary.sol";
import {TickMath} from "v4-core/src/libraries/TickMath.sol";
import {SqrtPriceMath} from "v4-core/src/libraries/SqrtPriceMath.sol";
import {PoolKey} from "v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "v4-core/src/types/PoolId.sol";
import {Currency} from "v4-core/src/types/Currency.sol";
import {BalanceDelta} from "v4-core/src/types/BalanceDelta.sol";
import {ModifyLiquidityParams, SwapParams} from "v4-core/src/types/PoolOperation.sol";
import {LiquidityAmounts} from "v4-periphery/src/libraries/LiquidityAmounts.sol";
import {ReentrancyGuardTransient} from "solady/utils/ReentrancyGuardTransient.sol";
import {SafeTransferLib} from "solady/utils/SafeTransferLib.sol";
import {BaseHook} from "./base/BaseHook.sol";
import {ViseOracle} from "./libraries/ViseOracle.sol";
import {VisePricing} from "./libraries/VisePricing.sol";
import "./libraries/ViseTypes.sol";

/// @title ViseHook
/// @notice Turns out-of-range Uniswap v4 liquidity into fully collateralized, fixed-premium 0DTE options.
/// @dev The hook owns every LP position it accepts (`depositOORLiquidity`). When an option is bought the
///      position is removed from the curve and held as ERC-6909 claims in the PoolManager until
///      settlement. Only two hook flags are used: `afterInitialize` and `afterSwap`.
contract ViseHook is BaseHook, IUnlockCallback, ReentrancyGuardTransient {
    using PoolIdLibrary for PoolKey;
    using StateLibrary for IPoolManager;

    /// @notice hookData tag carried by the hook's own in-the-money settlement swap.
    bytes32 public constant INTERNAL_SETTLEMENT_MAGIC = keccak256("VISE_INTERNAL_SETTLEMENT_V1");

    /// @notice The settlement swap stops this many ticks (~1%) past the TWAP; the rest is paid in base.
    int24 public constant SETTLEMENT_SWAP_MAX_TICK_SLIPPAGE = 100;

    /// @dev Transient flag: set by `_unlock`, consumed by `unlockCallback`.
    bytes32 private constant UNLOCK_PENDING_SLOT = bytes32(uint256(keccak256("vise.unlockPending")) - 1);

    /// @notice May allowlist pools and pause new risk entry. Cannot touch collateral or block exits.
    address public guardian;
    /// @notice Receives the 4% protocol share.
    address public treasury;
    /// @notice When true, `depositOORLiquidity` and `buyOption` revert. Exits always work.
    bool public paused;

    /// @notice Next unused slot id. Existing ids are 1..nextSlotId-1.
    uint256 public nextSlotId = 1;
    /// @notice Next unused option id. Existing ids are 1..nextOptionId-1.
    uint256 public nextOptionId = 1;

    mapping(PoolId => PoolConfig) public poolConfigs;
    mapping(PoolId => PoolKey) public poolKeys;
    mapping(PoolId => PoolOracleState) public poolOracles;
    mapping(PoolId => OracleObservation[32]) public observations;
    mapping(uint256 => LiquiditySlot) public slots;
    mapping(uint256 => OptionPosition) public options;

    /// @notice Premiums owed to an LP, held by the hook as plain ERC-20. Claimable at any time.
    mapping(address => mapping(Currency => uint256)) public claimablePremiums;
    /// @notice Unlocked collateral and swap fees owed to an account, held as ERC-6909 claims.
    mapping(address => mapping(Currency => uint256)) public claimableUnlocked;
    /// @notice Protocol share accrued per currency.
    mapping(Currency => uint256) public protocolFees;

    modifier onlyGuardian() {
        if (msg.sender != guardian) revert NotGuardian();
        _;
    }

    modifier whenNotPaused() {
        if (paused) revert EntryPaused();
        _;
    }

    constructor(IPoolManager _poolManager, address _guardian, address _treasury) BaseHook(_poolManager) {
        guardian = _guardian;
        treasury = _treasury;
    }

    // ---------------------------------------------------------------------------------------------
    // Hook permissions and callbacks
    // ---------------------------------------------------------------------------------------------

    function getHookPermissions() public pure override returns (Hooks.Permissions memory) {
        return Hooks.Permissions({
            beforeInitialize: false,
            afterInitialize: true, // Seed the TWAP ring buffer and the volatility floor
            beforeAddLiquidity: false,
            afterAddLiquidity: false,
            beforeRemoveLiquidity: false, // Not needed: the hook owns the positions; see withdrawSlot()
            afterRemoveLiquidity: false,
            beforeSwap: false,
            afterSwap: true, // Update TWAP and EWMA variance
            beforeDonate: false,
            afterDonate: false,
            beforeSwapReturnDelta: false,
            afterSwapReturnDelta: false,
            afterAddLiquidityReturnDelta: false,
            afterRemoveLiquidityReturnDelta: false
        });
    }

    function _afterInitialize(address, PoolKey calldata key, uint160, int24 tick) internal override returns (bytes4) {
        PoolId id = key.toId();
        PoolConfig storage cfg = poolConfigs[id];
        if (cfg.twapWindow == 0) revert PoolNotAllowed();

        cfg.initialized = true;
        poolKeys[id] = key;
        uint112 seedVarianceX18 = uint112((uint256(cfg.minSigmaX18) * cfg.minSigmaX18) / 1e18);
        ViseOracle.initialize(poolOracles[id], observations[id], tick, seedVarianceX18);

        emit PoolConfigured(
            id, cfg.baseCurrency, cfg.quoteCurrency, cfg.quoteIsCurrency1, cfg.twapWindow, cfg.minSigmaX18
        );
        return IHooks.afterInitialize.selector;
    }

    function _afterSwap(address sender, PoolKey calldata key, SwapParams calldata, BalanceDelta, bytes calldata hookData)
        internal
        override
        returns (bytes4, int128)
    {
        // Anti-pollution guard: the hook's own settlement swap must never move the oracle.
        // v4-core already skips a hook's callbacks for calls the hook itself makes (Hooks.afterSwap
        // returns early when msg.sender == hook), so this branch is defence in depth.
        if (sender == address(this) && hookData.length == 32 && bytes32(hookData) == INTERNAL_SETTLEMENT_MAGIC) {
            return (IHooks.afterSwap.selector, 0);
        }

        PoolId id = key.toId();
        (, int24 tick,,) = poolManager.getSlot0(id);
        uint112 varianceX18 = ViseOracle.record(poolOracles[id], observations[id], tick);
        emit OracleUpdated(id, tick, varianceX18);
        return (IHooks.afterSwap.selector, 0);
    }

    // ---------------------------------------------------------------------------------------------
    // Guardian
    // ---------------------------------------------------------------------------------------------

    /// @notice Allowlists a pool and fixes its risk parameters. Must be called before the pool is initialized.
    /// @dev Only standard ERC-20 pairs: no native currency, no fee-on-transfer or rebasing tokens.
    function allowPool(PoolKey calldata key, PoolParams calldata p) external onlyGuardian {
        if (address(key.hooks) != address(this)) revert InvalidPoolParams();
        // ponytail: ERC-20 pairs only. Native ETH pools need payable deposits and refunds; add when a
        // pool with currency0 == address(0) has to be supported.
        if (key.currency0.isAddressZero()) revert InvalidPoolParams();

        bool quoteIsCurrency1 = p.quoteCurrency == key.currency1;
        if (!quoteIsCurrency1 && !(p.quoteCurrency == key.currency0)) revert InvalidPoolParams();
        if (
            p.twapWindow == 0 || p.minDuration < p.twapWindow || p.maxDuration < p.minDuration
                || p.minSigmaX18 < 0.01e18 || p.minSigmaX18 > 10e18
        ) revert InvalidPoolParams();

        PoolConfig storage cfg = poolConfigs[key.toId()];
        if (cfg.initialized) revert PoolAlreadyInitialized();

        cfg.baseCurrency = quoteIsCurrency1 ? key.currency0 : key.currency1;
        cfg.quoteCurrency = p.quoteCurrency;
        cfg.quoteIsCurrency1 = quoteIsCurrency1;
        cfg.twapWindow = p.twapWindow;
        cfg.minSigmaX18 = p.minSigmaX18;
        cfg.minPremiumQuote = p.minPremiumQuote;
        cfg.minSlotNotionalQuote = p.minSlotNotionalQuote;
        cfg.minDuration = p.minDuration;
        cfg.maxDuration = p.maxDuration;
    }

    /// @notice Pauses or resumes new deposits and option purchases. Settlement and exits are never paused.
    function setPaused(bool paused_) external onlyGuardian {
        paused = paused_;
        emit PauseSet(paused_);
    }

    /// @notice Hands the guardian role over. Setting it to the zero address renounces it for good.
    function setGuardian(address guardian_) external onlyGuardian {
        guardian = guardian_;
        emit GuardianSet(guardian_);
    }

    function setTreasury(address treasury_) external onlyGuardian {
        if (treasury_ == address(0)) revert InvalidPoolParams();
        treasury = treasury_;
        emit TreasurySet(treasury_);
    }

    /// @notice Sends the accrued protocol share to the treasury. Anyone may call.
    function claimProtocolFees(Currency currency) external nonReentrant returns (uint256 amount) {
        amount = protocolFees[currency];
        if (amount == 0) revert NothingToClaim();
        protocolFees[currency] = 0;
        SafeTransferLib.safeTransfer(Currency.unwrap(currency), treasury, amount);
    }

    // ---------------------------------------------------------------------------------------------
    // LP: deposit, withdraw, claim
    // ---------------------------------------------------------------------------------------------

    /// @notice Deposits single-sided liquidity into a range that is out of range right now.
    /// @param amount Maximum amount of the single-sided token to pull. The token is base when the
    ///        range sits above spot (a Call slot) and quote when it sits below (a Put slot).
    /// @return slotId The new slot
    function depositOORLiquidity(PoolKey calldata key, int24 tickLower, int24 tickUpper, uint256 amount)
        external
        nonReentrant
        whenNotPaused
        returns (uint256 slotId)
    {
        PoolId id = key.toId();
        PoolConfig memory cfg = poolConfigs[id];
        if (!cfg.initialized) revert PoolNotInitialized();
        if (tickLower >= tickUpper) revert InvalidTickRange();

        (uint160 sqrtPriceX96, int24 tick,,) = poolManager.getSlot0(id);
        (bool outOfRange, bool holdsCurrency0) = _side(tick, tickLower, tickUpper);
        if (!outOfRange) revert SlotNotOutOfRange();

        uint160 sqrtLower = TickMath.getSqrtPriceAtTick(tickLower);
        uint160 sqrtUpper = TickMath.getSqrtPriceAtTick(tickUpper);
        uint128 liquidity = holdsCurrency0
            ? LiquidityAmounts.getLiquidityForAmount0(sqrtLower, sqrtUpper, amount)
            : LiquidityAmounts.getLiquidityForAmount1(sqrtLower, sqrtUpper, amount);
        if (liquidity == 0) revert ZeroLiquidity();

        bool collateralIsQuote = holdsCurrency0 != cfg.quoteIsCurrency1;
        uint256 notional =
            collateralIsQuote ? amount : VisePricing.quoteValueOfBase(amount, sqrtPriceX96, cfg.quoteIsCurrency1);
        if (notional < cfg.minSlotNotionalQuote) revert SlotBelowMinNotional(notional, cfg.minSlotNotionalQuote);

        slotId = nextSlotId++;
        slots[slotId] = LiquiditySlot({
            lpOwner: msg.sender,
            poolId: id,
            tickLower: tickLower,
            tickUpper: tickUpper,
            liquidity: liquidity,
            isLocked: false,
            withdrawn: false,
            activeOptionId: 0,
            totalPremiumEarned: 0
        });

        _unlock(UnlockAction.DEPOSIT_OOR, slotId, uint160(msg.sender), 0);
        emit SlotCreated(slotId, msg.sender, id, tickLower, tickUpper, liquidity);
    }

    /// @notice Withdraws a slot's principal and accrued swap fees.
    /// @dev Reverts with `SlotLockedUntil` while an option holds the slot, for any caller.
    function withdrawSlot(uint256 slotId) external nonReentrant {
        LiquiditySlot storage slot = slots[slotId];
        if (slot.isLocked) revert SlotLockedUntil(options[slot.activeOptionId].expiry);
        if (msg.sender != slot.lpOwner) revert NotSlotOwner();
        if (slot.withdrawn) revert SlotNotAvailable();

        slot.withdrawn = true;
        (uint256 amount0, uint256 amount1) =
            abi.decode(_unlock(UnlockAction.WITHDRAW_SLOT, slotId, 0, 0), (uint256, uint256));
        emit SlotWithdrawn(slotId, msg.sender, amount0, amount1);
    }

    /// @notice Claims the caller's earned premiums. Works while the slot is locked.
    function claimPremiums(Currency currency) external nonReentrant returns (uint256 amount) {
        amount = claimablePremiums[msg.sender][currency];
        if (amount == 0) revert NothingToClaim();
        claimablePremiums[msg.sender][currency] = 0;
        SafeTransferLib.safeTransfer(Currency.unwrap(currency), msg.sender, amount);
        emit PremiumsClaimed(msg.sender, currency, amount);
    }

    /// @notice Claims collateral released by a settlement, and swap fees collected on clamp.
    function claimUnlocked(Currency currency) external nonReentrant returns (uint256 amount) {
        amount = claimableUnlocked[msg.sender][currency];
        if (amount == 0) revert NothingToClaim();
        claimableUnlocked[msg.sender][currency] = 0;
        _unlock(UnlockAction.CLAIM_UNLOCKED, uint160(Currency.unwrap(currency)), uint160(msg.sender), amount);
        emit UnlockedClaimed(msg.sender, currency, amount);
    }

    // ---------------------------------------------------------------------------------------------
    // Buyer: purchase
    // ---------------------------------------------------------------------------------------------

    /// @notice Buys a fixed-premium option against an available out-of-range slot.
    /// @param duration Tenor in seconds, within the pool's [minDuration, maxDuration]
    /// @param buyerEnsNode ENS node of the buying agent. Recorded, not verified onchain.
    /// @param maxPremium Slippage guard: reverts if the premium is higher
    /// @param settleInQuote For a Call: pay an in-the-money payoff in quoteCurrency through the pool
    function buyOption(uint256 slotId, uint32 duration, bytes32 buyerEnsNode, uint256 maxPremium, bool settleInQuote)
        external
        nonReentrant
        whenNotPaused
        returns (uint256 optionId)
    {
        LiquiditySlot storage slot = slots[slotId];
        if (slot.lpOwner == address(0) || slot.withdrawn) revert SlotNotAvailable();
        if (slot.isLocked) revert SlotAlreadyLocked();
        PoolConfig memory cfg = poolConfigs[slot.poolId];
        if (duration < cfg.minDuration || duration > cfg.maxDuration) revert InvalidDuration();

        (bool outOfRange, OptionType optionType, Currency collateral,, int24 strikeTick, uint256 premium) =
            _quote(slot, cfg, duration);
        if (!outOfRange) revert SlotNotOutOfRange();
        if (premium > maxPremium) revert PremiumExceedsMax(premium, maxPremium);

        (uint256 lpShare, uint256 keeperBounty, uint256 protocolFee) = VisePricing.split(premium);

        optionId = nextOptionId++;
        slot.isLocked = true;
        slot.activeOptionId = optionId;
        slot.totalPremiumEarned += lpShare;
        claimablePremiums[slot.lpOwner][cfg.quoteCurrency] += lpShare;
        protocolFees[cfg.quoteCurrency] += protocolFee;

        uint64 expiry = uint64(block.timestamp) + duration;
        options[optionId] = OptionPosition({
            slotId: slotId,
            poolId: slot.poolId,
            buyer: msg.sender,
            buyerEnsNode: buyerEnsNode,
            optionType: optionType,
            strikeTick: strikeTick,
            collateralCurrency: collateral,
            collateralAmount: 0, // set from the exact BalanceDelta in the clamp callback
            premiumPaid: premium,
            keeperBounty: keeperBounty,
            createdAt: uint64(block.timestamp),
            expiry: expiry,
            settleInQuote: settleInQuote,
            status: OptionStatus.ACTIVE
        });

        SafeTransferLib.safeTransferFrom(Currency.unwrap(cfg.quoteCurrency), msg.sender, address(this), premium);
        uint256 collateralAmount = abi.decode(_unlock(UnlockAction.CLAMP_FOR_OPTION, optionId, 0, 0), (uint256));

        emit OptionPurchased(
            optionId, slotId, msg.sender, buyerEnsNode, optionType, collateralAmount, premium, expiry, settleInQuote
        );
    }

    // ---------------------------------------------------------------------------------------------
    // Anyone: settle
    // ---------------------------------------------------------------------------------------------

    /// @notice Settles an expired option against the hook's TWAP. Permissionless; pays the caller the bounty.
    function settleOption(uint256 optionId) external nonReentrant {
        OptionPosition storage option = options[optionId];
        if (option.status != OptionStatus.ACTIVE) revert OptionNotActive();
        if (block.timestamp < option.expiry) revert OptionNotExpired(option.expiry);

        PoolConfig memory cfg = poolConfigs[option.poolId];
        int24 twapTick = _twapTick(option.poolId);
        uint256 buyerPayoff = VisePricing.settlementPayoff(
            option.collateralAmount, option.strikeTick, twapTick, cfg.quoteIsCurrency1, option.optionType
        );
        uint256 lpReturn = option.collateralAmount - buyerPayoff;

        OptionStatus status = buyerPayoff > 0 ? OptionStatus.SETTLED_ITM : OptionStatus.SETTLED_OTM;
        option.status = status;
        LiquiditySlot storage slot = slots[option.slotId];
        slot.isLocked = false;
        slot.activeOptionId = 0;

        _unlock(UnlockAction.SETTLE_OPTION, optionId, buyerPayoff, uint256(int256(twapTick)));

        SafeTransferLib.safeTransfer(Currency.unwrap(cfg.quoteCurrency), msg.sender, option.keeperBounty);
        emit OptionSettled(optionId, option.slotId, status, twapTick, buyerPayoff, lpReturn, msg.sender);
    }

    // ---------------------------------------------------------------------------------------------
    // Views
    // ---------------------------------------------------------------------------------------------

    /// @notice Upfront premium in quoteCurrency for `slotId` over `duration` seconds.
    function quotePremium(uint256 slotId, uint32 duration) external view returns (uint256 premium) {
        LiquiditySlot storage slot = slots[slotId];
        if (slot.lpOwner == address(0) || slot.withdrawn) revert SlotNotAvailable();
        if (slot.isLocked) revert SlotAlreadyLocked();
        PoolConfig memory cfg = poolConfigs[slot.poolId];
        if (duration < cfg.minDuration || duration > cfg.maxDuration) revert InvalidDuration();
        bool outOfRange;
        (outOfRange,,,,, premium) = _quote(slot, cfg, duration);
        if (!outOfRange) revert SlotNotOutOfRange();
    }

    /// @notice What a slot would underwrite if bought now. All zero unless the slot is in the pool and out of range.
    function previewSlot(uint256 slotId)
        external
        view
        returns (
            bool outOfRange,
            OptionType optionType,
            Currency collateralCurrency,
            uint256 collateralAmount,
            int24 strikeTick
        )
    {
        LiquiditySlot storage slot = slots[slotId];
        if (slot.lpOwner == address(0) || slot.withdrawn || slot.isLocked) {
            return (false, OptionType.CALL, Currency.wrap(address(0)), 0, 0);
        }
        (outOfRange, optionType, collateralCurrency, collateralAmount, strikeTick,) =
            _quote(slot, poolConfigs[slot.poolId], 0);
    }

    /// @notice Settlement outcome if `optionId` were settled at this block.
    function previewSettlement(uint256 optionId)
        external
        view
        returns (int24 twapTick, uint256 buyerPayoff, uint256 lpReturn, bool expired)
    {
        OptionPosition storage option = options[optionId];
        if (option.status != OptionStatus.ACTIVE) revert OptionNotActive();
        twapTick = _twapTick(option.poolId);
        buyerPayoff = VisePricing.settlementPayoff(
            option.collateralAmount,
            option.strikeTick,
            twapTick,
            poolConfigs[option.poolId].quoteIsCurrency1,
            option.optionType
        );
        lpReturn = option.collateralAmount - buyerPayoff;
        expired = block.timestamp >= option.expiry;
    }

    /// @notice Spot, TWAP, active liquidity and volatility for a pool, in one call.
    function getPoolState(PoolId id)
        external
        view
        returns (
            uint160 sqrtPriceX96,
            int24 spotTick,
            int24 twapTick,
            uint128 liquidity,
            uint128 ewmaVarianceX18,
            uint256 sigmaX18
        )
    {
        (sqrtPriceX96, spotTick,,) = poolManager.getSlot0(id);
        twapTick = _twapTick(id);
        liquidity = poolManager.getLiquidity(id);
        ewmaVarianceX18 = poolOracles[id].ewmaVarianceX18;
        sigmaX18 = VisePricing.sigma(ewmaVarianceX18, poolConfigs[id].minSigmaX18);
    }

    // ---------------------------------------------------------------------------------------------
    // Unlock callback
    // ---------------------------------------------------------------------------------------------

    function _unlock(UnlockAction action, uint256 a, uint256 b, uint256 c) private returns (bytes memory) {
        bytes32 slot = UNLOCK_PENDING_SLOT;
        assembly ("memory-safe") {
            tstore(slot, 1)
        }
        return poolManager.unlock(abi.encode(action, a, b, c));
    }

    /// @dev Only the PoolManager can call this, and only inside an unlock this contract started.
    function unlockCallback(bytes calldata data) external onlyPoolManager returns (bytes memory) {
        bytes32 slot = UNLOCK_PENDING_SLOT;
        uint256 pending;
        assembly ("memory-safe") {
            pending := tload(slot)
            tstore(slot, 0)
        }
        if (pending != 1) revert UnexpectedUnlock();

        (UnlockAction action, uint256 a, uint256 b, uint256 c) =
            abi.decode(data, (UnlockAction, uint256, uint256, uint256));
        if (action == UnlockAction.DEPOSIT_OOR) return _onDeposit(a, address(uint160(b)));
        if (action == UnlockAction.CLAMP_FOR_OPTION) return _onClamp(a);
        if (action == UnlockAction.SETTLE_OPTION) return _onSettle(a, b, int24(int256(c)));
        if (action == UnlockAction.WITHDRAW_SLOT) return _onWithdraw(a);
        return _onClaimUnlocked(Currency.wrap(address(uint160(a))), address(uint160(b)), c);
    }

    /// @dev Adds the slot's liquidity to the curve and pulls the single-sided token from the LP.
    function _onDeposit(uint256 slotId, address payer) private returns (bytes memory) {
        LiquiditySlot storage slot = slots[slotId];
        PoolKey memory key = poolKeys[slot.poolId];
        (BalanceDelta delta,) = poolManager.modifyLiquidity(
            key, _liquidityParams(slot, slotId, int256(uint256(slot.liquidity))), ""
        );
        _settleFrom(key.currency0, payer, delta.amount0());
        _settleFrom(key.currency1, payer, delta.amount1());
        return "";
    }

    /// @dev Removes the slot from the curve and keeps everything in the PoolManager as ERC-6909 claims.
    ///      No ERC-20 moves. Returns the exact collateral amount.
    function _onClamp(uint256 optionId) private returns (bytes memory) {
        OptionPosition storage option = options[optionId];
        LiquiditySlot storage slot = slots[option.slotId];
        PoolKey memory key = poolKeys[slot.poolId];

        (BalanceDelta delta, BalanceDelta fees) = poolManager.modifyLiquidity(
            key, _liquidityParams(slot, option.slotId, -int256(uint256(slot.liquidity))), ""
        );
        // On removal both deltas are non-negative: principal plus the swap fees the range earned.
        uint256 total0 = uint128(delta.amount0());
        uint256 total1 = uint128(delta.amount1());
        if (total0 > 0) poolManager.mint(address(this), key.currency0.toId(), total0);
        if (total1 > 0) poolManager.mint(address(this), key.currency1.toId(), total1);

        bool collateralIs0 = option.collateralCurrency == key.currency0;
        uint256 collateralAmount =
            collateralIs0 ? total0 - uint128(fees.amount0()) : total1 - uint128(fees.amount1());
        option.collateralAmount = collateralAmount;

        // Swap fees belong to the LP. An out-of-range position has no principal in the other token,
        // so everything on that side is fees.
        address lp = slot.lpOwner;
        uint256 lpFee0 = collateralIs0 ? total0 - collateralAmount : total0;
        uint256 lpFee1 = collateralIs0 ? total1 : total1 - collateralAmount;
        if (lpFee0 > 0) claimableUnlocked[lp][key.currency0] += lpFee0;
        if (lpFee1 > 0) claimableUnlocked[lp][key.currency1] += lpFee1;

        return abi.encode(collateralAmount);
    }

    /// @dev Distributes a settled option's collateral.
    ///      Out of the money and still out of range on the same side: the liquidity goes back on the curve.
    ///      Otherwise the LP's part stays as ERC-6909 claims for `claimUnlocked`, and the slot is closed.
    function _onSettle(uint256 optionId, uint256 buyerPayoff, int24 twapTick) private returns (bytes memory) {
        OptionPosition storage option = options[optionId];
        LiquiditySlot storage slot = slots[option.slotId];
        PoolKey memory key = poolKeys[option.poolId];
        Currency collateral = option.collateralCurrency;
        uint256 collateralAmount = option.collateralAmount;
        address lp = slot.lpOwner;

        if (buyerPayoff == 0) {
            bool collateralIs0 = collateral == key.currency0;
            (, int24 tick,,) = poolManager.getSlot0(option.poolId);
            (bool outOfRange, bool holdsCurrency0) = _side(tick, slot.tickLower, slot.tickUpper);
            if (outOfRange && holdsCurrency0 == collateralIs0) {
                uint160 sqrtLower = TickMath.getSqrtPriceAtTick(slot.tickLower);
                uint160 sqrtUpper = TickMath.getSqrtPriceAtTick(slot.tickUpper);
                // Re-derive liquidity from the claim amount: adding rounds up, so the original
                // liquidity could need one wei more than was removed.
                uint128 liquidity = collateralIs0
                    ? LiquidityAmounts.getLiquidityForAmount0(sqrtLower, sqrtUpper, collateralAmount)
                    : LiquidityAmounts.getLiquidityForAmount1(sqrtLower, sqrtUpper, collateralAmount);
                if (liquidity > 0) {
                    slot.liquidity = liquidity;
                    (BalanceDelta delta,) = poolManager.modifyLiquidity(
                        key, _liquidityParams(slot, option.slotId, int256(uint256(liquidity))), ""
                    );
                    uint256 used = uint128(-(collateralIs0 ? delta.amount0() : delta.amount1()));
                    poolManager.burn(address(this), collateral.toId(), used);
                    if (collateralAmount > used) claimableUnlocked[lp][collateral] += collateralAmount - used;
                    return "";
                }
            }
            // Spot drifted into the range or across it: re-seating would need both tokens.
            claimableUnlocked[lp][collateral] += collateralAmount;
        } else {
            poolManager.burn(address(this), collateral.toId(), buyerPayoff);
            uint256 payInCollateral = buyerPayoff;
            if (option.settleInQuote && option.optionType == OptionType.CALL) {
                payInCollateral -= _swapPayoffToQuote(optionId, key, collateral, option.buyer, buyerPayoff, twapTick);
            }
            _takeOrCredit(collateral, option.buyer, payInCollateral);
            claimableUnlocked[lp][collateral] += collateralAmount - buyerPayoff;
        }

        slot.liquidity = 0;
        slot.withdrawn = true;
        return "";
    }

    /// @dev Sells up to `amount` of base for quote and sends the quote to the buyer. The swap stops at
    ///      SETTLEMENT_SWAP_MAX_TICK_SLIPPAGE past the TWAP, so the caller of settleOption cannot
    ///      sandwich it for more than that. Whatever was not sold is paid in base by the caller.
    /// @return sold Amount of base that was swapped
    function _swapPayoffToQuote(
        uint256 optionId,
        PoolKey memory key,
        Currency base,
        address buyer,
        uint256 amount,
        int24 twapTick
    ) private returns (uint256 sold) {
        bool zeroForOne = base == key.currency0;
        int24 limitTick =
            zeroForOne ? twapTick - SETTLEMENT_SWAP_MAX_TICK_SLIPPAGE : twapTick + SETTLEMENT_SWAP_MAX_TICK_SLIPPAGE;
        if (limitTick <= TickMath.MIN_TICK) limitTick = TickMath.MIN_TICK + 1;
        if (limitTick >= TickMath.MAX_TICK) limitTick = TickMath.MAX_TICK - 1;
        uint160 limit = TickMath.getSqrtPriceAtTick(limitTick);

        (uint160 sqrtPriceX96,,,) = poolManager.getSlot0(key.toId());
        if (zeroForOne ? sqrtPriceX96 <= limit : sqrtPriceX96 >= limit) return 0;

        SwapParams memory params =
            SwapParams({zeroForOne: zeroForOne, amountSpecified: -int256(amount), sqrtPriceLimitX96: limit});
        // A failing swap must never block settlement: fall back to paying in base.
        try poolManager.swap(key, params, abi.encode(INTERNAL_SETTLEMENT_MAGIC)) returns (BalanceDelta delta) {
            (int128 baseDelta, int128 quoteDelta) =
                zeroForOne ? (delta.amount0(), delta.amount1()) : (delta.amount1(), delta.amount0());
            sold = uint128(-baseDelta);
            uint256 quoteOut = uint128(quoteDelta);
            _takeOrCredit(zeroForOne ? key.currency1 : key.currency0, buyer, quoteOut);
            emit SettlementSwapped(optionId, sold, quoteOut);
        } catch {}
    }

    /// @dev Removes the slot's liquidity and sends principal plus swap fees to the LP.
    function _onWithdraw(uint256 slotId) private returns (bytes memory) {
        LiquiditySlot storage slot = slots[slotId];
        PoolKey memory key = poolKeys[slot.poolId];
        (BalanceDelta delta,) = poolManager.modifyLiquidity(
            key, _liquidityParams(slot, slotId, -int256(uint256(slot.liquidity))), ""
        );
        slot.liquidity = 0;
        uint256 amount0 = uint128(delta.amount0());
        uint256 amount1 = uint128(delta.amount1());
        if (amount0 > 0) poolManager.take(key.currency0, slot.lpOwner, amount0);
        if (amount1 > 0) poolManager.take(key.currency1, slot.lpOwner, amount1);
        return abi.encode(amount0, amount1);
    }

    function _onClaimUnlocked(Currency currency, address account, uint256 amount) private returns (bytes memory) {
        poolManager.burn(address(this), currency.toId(), amount);
        poolManager.take(currency, account, amount);
        return "";
    }

    // ---------------------------------------------------------------------------------------------
    // Internals
    // ---------------------------------------------------------------------------------------------

    /// @dev Pays `to` in ERC-20. If the transfer fails (a blocked recipient, say), the amount stays in
    ///      the PoolManager as a claim the recipient can collect later, so settlement cannot be stopped.
    function _takeOrCredit(Currency currency, address to, uint256 amount) private {
        if (amount == 0) return;
        try poolManager.take(currency, to, amount) {}
        catch {
            poolManager.mint(address(this), currency.toId(), amount);
            claimableUnlocked[to][currency] += amount;
        }
    }

    /// @dev Pays a negative delta to the PoolManager from `payer`.
    function _settleFrom(Currency currency, address payer, int128 delta) private {
        if (delta >= 0) return;
        poolManager.sync(currency);
        SafeTransferLib.safeTransferFrom(Currency.unwrap(currency), payer, address(poolManager), uint128(-delta));
        poolManager.settle();
    }

    /// @dev Each slot is its own position: the salt is the slot id.
    function _liquidityParams(LiquiditySlot storage slot, uint256 slotId, int256 liquidityDelta)
        private
        view
        returns (ModifyLiquidityParams memory)
    {
        return ModifyLiquidityParams({
            tickLower: slot.tickLower,
            tickUpper: slot.tickUpper,
            liquidityDelta: liquidityDelta,
            salt: bytes32(slotId)
        });
    }

    /// @dev Mirrors Pool.modifyLiquidity: below the range a position is all currency0, at or above
    ///      its upper tick it is all currency1.
    function _side(int24 tick, int24 tickLower, int24 tickUpper)
        private
        pure
        returns (bool outOfRange, bool holdsCurrency0)
    {
        if (tick < tickLower) return (true, true);
        if (tick >= tickUpper) return (true, false);
        return (false, false);
    }

    function _twapTick(PoolId id) private view returns (int24) {
        return ViseOracle.consult(poolOracles[id], observations[id], poolConfigs[id].twapWindow);
    }

    /// @dev What the slot holds right now and what it costs to lock it for `duration`.
    ///      `duration == 0` skips pricing.
    function _quote(LiquiditySlot storage slot, PoolConfig memory cfg, uint32 duration)
        private
        view
        returns (
            bool outOfRange,
            OptionType optionType,
            Currency collateral,
            uint256 collateralAmount,
            int24 strikeTick,
            uint256 premium
        )
    {
        (uint160 sqrtPriceX96, int24 tick,,) = poolManager.getSlot0(slot.poolId);
        bool holdsCurrency0;
        (outOfRange, holdsCurrency0) = _side(tick, slot.tickLower, slot.tickUpper);
        if (!outOfRange) return (false, OptionType.CALL, Currency.wrap(address(0)), 0, 0, 0);

        uint160 sqrtLower = TickMath.getSqrtPriceAtTick(slot.tickLower);
        uint160 sqrtUpper = TickMath.getSqrtPriceAtTick(slot.tickUpper);
        // Same rounding as the removal in the clamp callback, so this equals the collateral that gets locked.
        collateralAmount = holdsCurrency0
            ? SqrtPriceMath.getAmount0Delta(sqrtLower, sqrtUpper, slot.liquidity, false)
            : SqrtPriceMath.getAmount1Delta(sqrtLower, sqrtUpper, slot.liquidity, false);

        bool collateralIsQuote = holdsCurrency0 != cfg.quoteIsCurrency1;
        optionType = collateralIsQuote ? OptionType.PUT : OptionType.CALL;
        collateral = collateralIsQuote ? cfg.quoteCurrency : cfg.baseCurrency;
        strikeTick = (slot.tickLower + slot.tickUpper) / 2;
        if (duration == 0) return (true, optionType, collateral, collateralAmount, strikeTick, 0);

        uint256 notional = collateralIsQuote
            ? collateralAmount
            : VisePricing.quoteValueOfBase(collateralAmount, sqrtPriceX96, cfg.quoteIsCurrency1);
        premium = VisePricing.premium(
            notional,
            VisePricing.sigma(poolOracles[slot.poolId].ewmaVarianceX18, cfg.minSigmaX18),
            duration,
            VisePricing.moneyness(sqrtPriceX96, TickMath.getSqrtPriceAtTick(strikeTick), cfg.quoteIsCurrency1),
            cfg.minPremiumQuote
        );
    }

    /// @dev Sepolia and the target L2s all support EIP-1153, so the guard is transient everywhere.
    function _useTransientReentrancyGuardOnlyOnMainnet() internal pure override returns (bool) {
        return false;
    }
}
