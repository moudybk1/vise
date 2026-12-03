// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {FixedPointMathLib} from "solady/utils/FixedPointMathLib.sol";
import {TickMath} from "v4-core/src/libraries/TickMath.sol";
import {FixedPoint96} from "v4-core/src/libraries/FixedPoint96.sol";
import {OptionType} from "./ViseTypes.sol";

/// @title VisePricing
/// @notice Upfront premium (moneyness-adjusted Brenner-Subrahmanyam) and bad-debt-free settlement payoff.
/// @dev Everything is in raw token units. Prices come straight from sqrtPriceX96, so token decimals
///      never appear here.
library VisePricing {
    using FixedPointMathLib for uint256;

    uint256 internal constant WAD = 1e18;
    uint256 internal constant SECONDS_PER_YEAR = 31_536_000;
    /// @dev 1 / sqrt(2 * pi)
    uint256 internal constant ATM_FACTOR_WAD = 0.398942e18;
    /// @dev Out-of-the-money decay constant k
    uint256 internal constant MONEYNESS_DECAY_WAD = 1.2e18;
    /// @dev exp(-x) is zero in 1e18 fixed point beyond this
    uint256 internal constant EXP_CUTOFF_WAD = 42e18;

    uint256 internal constant BPS = 10_000;
    uint256 internal constant LP_SHARE_BPS = 9_400;
    uint256 internal constant KEEPER_BOUNTY_BPS = 200;

    /// @notice sigma = max(sqrt(ewmaVariance), minSigma), annualized, 1e18 fixed point.
    function sigma(uint256 ewmaVarianceX18, uint128 minSigmaX18) internal pure returns (uint256) {
        return FixedPointMathLib.max(FixedPointMathLib.sqrtWad(ewmaVarianceX18), minSigmaX18);
    }

    /// @notice premium = max(floor, notional * 0.398942 * sigma * sqrt(tau) * exp(-k * m / (sigma * sqrt(tau))))
    /// @param notionalQuote Collateral valued in quoteCurrency
    /// @param sigmaX18 Annualized volatility
    /// @param duration Option tenor in seconds
    /// @param moneynessX18 |spot - strike| / spot
    /// @param minPremiumQuote Premium floor in quoteCurrency
    function premium(
        uint256 notionalQuote,
        uint256 sigmaX18,
        uint256 duration,
        uint256 moneynessX18,
        uint256 minPremiumQuote
    ) internal pure returns (uint256) {
        // sigma * sqrt(tau)
        uint256 volTime = sigmaX18.mulWad(FixedPointMathLib.sqrtWad((duration * WAD) / SECONDS_PER_YEAR));
        if (volTime == 0) return minPremiumQuote;

        uint256 exponent = MONEYNESS_DECAY_WAD.fullMulDiv(moneynessX18, volTime);
        if (exponent >= EXP_CUTOFF_WAD) return minPremiumQuote;
        uint256 decay = uint256(FixedPointMathLib.expWad(-int256(exponent)));

        uint256 atm = notionalQuote.fullMulDiv(ATM_FACTOR_WAD.mulWad(volTime), WAD);
        return FixedPointMathLib.max(minPremiumQuote, atm.mulWad(decay));
    }

    /// @notice Splits a premium 94% LP / 2% keeper / 4% protocol. The protocol takes the rounding remainder.
    function split(uint256 premiumQuote)
        internal
        pure
        returns (uint256 lpShare, uint256 keeperBounty, uint256 protocolFee)
    {
        lpShare = (premiumQuote * LP_SHARE_BPS) / BPS;
        keeperBounty = (premiumQuote * KEEPER_BOUNTY_BPS) / BPS;
        protocolFee = premiumQuote - lpShare - keeperBounty;
    }

    /// @notice |spot - strike| / spot, in 1e18 fixed point.
    /// @dev Price in quote per base is sqrtP^2 when the quote is currency1 and 1 / sqrtP^2 otherwise.
    function moneyness(uint160 sqrtSpotX96, uint160 sqrtStrikeX96, bool quoteIsCurrency1)
        internal
        pure
        returns (uint256)
    {
        (uint256 num, uint256 den) =
            quoteIsCurrency1 ? (uint256(sqrtStrikeX96), uint256(sqrtSpotX96)) : (uint256(sqrtSpotX96), uint256(sqrtStrikeX96));
        // sqrt(strike / spot). Capped at a 1e12x price ratio: far past the point where the premium is the floor.
        uint256 root = FixedPointMathLib.min(num.fullMulDiv(WAD, den), 1e24);
        uint256 ratio = (root * root) / WAD;
        return ratio > WAD ? ratio - WAD : WAD - ratio;
    }

    /// @notice Values an amount of baseCurrency in quoteCurrency at the given pool price.
    function quoteValueOfBase(uint256 baseAmount, uint160 sqrtPriceX96, bool quoteIsCurrency1)
        internal
        pure
        returns (uint256)
    {
        if (quoteIsCurrency1) {
            return baseAmount.fullMulDiv(sqrtPriceX96, FixedPoint96.Q96).fullMulDiv(sqrtPriceX96, FixedPoint96.Q96);
        }
        return baseAmount.fullMulDiv(FixedPoint96.Q96, sqrtPriceX96).fullMulDiv(FixedPoint96.Q96, sqrtPriceX96);
    }

    /// @notice Buyer payoff at settlement, in the collateral token, rounded down.
    /// @dev CALL in the money (P > K): Q * (P - K) / P.  PUT in the money (P < K): Q * (K - P) / K.
    ///      Both reduce to Q * (1 - 1.0001^-d), where d is the tick distance past the strike in the
    ///      buyer's favour. The result is always <= Q, for any price.
    function settlementPayoff(
        uint256 collateralAmount,
        int24 strikeTick,
        int24 twapTick,
        bool quoteIsCurrency1,
        OptionType optionType
    ) internal pure returns (uint256) {
        int256 distance = int256(twapTick) - int256(strikeTick);
        if (!quoteIsCurrency1) distance = -distance; // now positive means price above strike
        if (optionType == OptionType.PUT) distance = -distance; // now positive means in the money
        if (distance <= 0) return 0;
        if (distance > TickMath.MAX_TICK) distance = TickMath.MAX_TICK;

        uint256 sqrtRatioX96 = TickMath.getSqrtPriceAtTick(int24(-distance));
        uint256 ratioX96 = sqrtRatioX96.fullMulDiv(sqrtRatioX96, FixedPoint96.Q96); // 1.0001^-d, below 2^96
        return collateralAmount.fullMulDiv(FixedPoint96.Q96 - ratioX96, FixedPoint96.Q96);
    }
}
