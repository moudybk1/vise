// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {OracleObservation, PoolOracleState} from "./ViseTypes.sol";

/// @title ViseOracle
/// @notice Ring-buffer TWAP and EWMA realized-variance estimator fed by `afterSwap`.
/// @dev One observation is written per block that contains a public swap. The tick stored in
///      `lastTick` is the tick after the latest swap, and it is the tick that accrues into the
///      cumulative until the next swap. A swap and a settlement in the same block therefore give
///      the swapped price zero weight in the TWAP.
library ViseOracle {
    // ponytail: 32 observations cover the last 32 blocks that had a swap. If the TWAP window spans
    // more swap-blocks than that (fast L2, long window) `consult` averages over the history it has.
    // Make this a per-pool parameter before deploying with a window longer than 32 blocks.
    uint16 internal constant CARDINALITY = 32;

    /// @dev Per-step tick move is capped (~10%) so one swap cannot spike the estimator.
    uint256 internal constant MAX_TICK_DELTA = 1000;
    /// @dev Floor on the annualization interval, so same-block swaps are not annualized over zero.
    uint256 internal constant MIN_DT = 12;
    uint256 internal constant SECONDS_PER_YEAR = 31_536_000;
    /// @dev (1 tick = 1 bp log return)^2 in 1e18 fixed point: (1e-4)^2 * 1e18.
    uint256 internal constant TICK_RETURN_SQUARED_X18 = 1e10;

    function initialize(
        PoolOracleState storage state,
        OracleObservation[CARDINALITY] storage observations,
        int24 tick,
        uint112 seedVarianceX18
    ) internal {
        uint32 nowTs = uint32(block.timestamp);
        observations[0] = OracleObservation({blockTimestamp: nowTs, tickCumulative: 0, initialized: true});
        // Pre-pay the storage for the rest of the ring so later swaps only overwrite non-zero slots.
        for (uint256 i = 1; i < CARDINALITY; ++i) {
            observations[i].blockTimestamp = 1;
        }
        state.index = 0;
        state.cardinality = 1;
        state.lastTick = tick;
        state.lastTimestamp = nowTs;
        state.tickCumulative = 0;
        state.ewmaVarianceX18 = seedVarianceX18;
    }

    /// @notice Records the tick after a public swap and folds the move into the EWMA variance.
    /// @return ewmaVarianceX18 The updated variance
    function record(PoolOracleState storage state, OracleObservation[CARDINALITY] storage observations, int24 tick)
        internal
        returns (uint112 ewmaVarianceX18)
    {
        PoolOracleState memory s = state;
        uint32 nowTs = uint32(block.timestamp);
        uint32 dt = nowTs - s.lastTimestamp;

        if (dt > 0) {
            s.tickCumulative += int56(s.lastTick) * int56(uint56(dt));
            s.index = (s.index + 1) % CARDINALITY;
            observations[s.index] =
                OracleObservation({blockTimestamp: nowTs, tickCumulative: s.tickCumulative, initialized: true});
            if (s.cardinality < CARDINALITY) ++s.cardinality;
            s.lastTimestamp = nowTs;
        }

        int256 move = int256(tick) - int256(s.lastTick);
        uint256 absMove = uint256(move < 0 ? -move : move);
        if (absMove > MAX_TICK_DELTA) absMove = MAX_TICK_DELTA;
        uint256 interval = dt < MIN_DT ? MIN_DT : dt;
        uint256 sample = (absMove * absMove * TICK_RETURN_SQUARED_X18 * SECONDS_PER_YEAR) / interval;
        // lambda = 0.94. The largest sample is ~2.6e22, far inside uint112.
        ewmaVarianceX18 = uint112((uint256(s.ewmaVarianceX18) * 94 + sample * 6) / 100);

        state.index = s.index;
        state.cardinality = s.cardinality;
        state.lastTick = tick;
        state.lastTimestamp = s.lastTimestamp;
        state.tickCumulative = s.tickCumulative;
        state.ewmaVarianceX18 = ewmaVarianceX18;
    }

    /// @notice Time-weighted average tick over the trailing `window` seconds.
    /// @dev With no swap inside the window the tick was constant, so the TWAP is `lastTick`.
    function consult(PoolOracleState storage state, OracleObservation[CARDINALITY] storage observations, uint32 window)
        internal
        view
        returns (int24)
    {
        PoolOracleState memory s = state;
        uint32 nowTs = uint32(block.timestamp);
        if (window == 0 || window >= nowTs) return s.lastTick;
        uint32 target = nowTs - window;
        if (target >= s.lastTimestamp) return s.lastTick;

        int56 cumulativeNow = s.tickCumulative + int56(s.lastTick) * int56(uint56(nowTs - s.lastTimestamp));

        // The newest observation always mirrors (lastTimestamp, tickCumulative).
        uint32 newerTimestamp = s.lastTimestamp;
        int56 newerCumulative = s.tickCumulative;
        uint16 cursor = s.index;
        for (uint16 i = 1; i < s.cardinality; ++i) {
            cursor = cursor == 0 ? CARDINALITY - 1 : cursor - 1;
            OracleObservation memory older = observations[cursor];
            if (older.blockTimestamp <= target) {
                // The tick was constant between two consecutive observations, so this division is exact.
                int56 tickBetween =
                    (newerCumulative - older.tickCumulative) / int56(uint56(newerTimestamp - older.blockTimestamp));
                int56 cumulativeTarget =
                    older.tickCumulative + tickBetween * int56(uint56(target - older.blockTimestamp));
                return _average(cumulativeNow - cumulativeTarget, window);
            }
            newerTimestamp = older.blockTimestamp;
            newerCumulative = older.tickCumulative;
        }

        // History is shorter than the window: average over what exists.
        uint32 span = nowTs - newerTimestamp;
        if (span == 0) return s.lastTick;
        return _average(cumulativeNow - newerCumulative, span);
    }

    /// @dev Rounds toward negative infinity, as Uniswap v3's oracle does.
    function _average(int56 cumulativeDelta, uint32 span) private pure returns (int24 tick) {
        int56 divisor = int56(uint56(span));
        tick = int24(cumulativeDelta / divisor);
        if (cumulativeDelta < 0 && cumulativeDelta % divisor != 0) --tick;
    }
}
