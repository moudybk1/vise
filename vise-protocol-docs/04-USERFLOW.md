# 04 — End-to-End User Flows & State Machines

---

## 1. Option & Liquidity Slot State Machines

### 1.1 Liquidity Slot Lifecycle
```text
                   depositOORLiquidity()
                            |
                            v
                    +---------------+
                    |   AVAILABLE   | <-----------------------------+
                    | (In AMM Pool) |                               |
                    +-------+-------+                               |
                            |                                       |
         +------------------+-------------------+                   |
         |                                      |                   |
  withdrawSlot()                           buyOption()              |
  (LP Exits)                        (Clamp via ERC-6909)            |
         |                                      |                   |
         v                                      v                   |
  +-------------+                       +---------------+           |
  |  WITHDRAWN  |                       |    LOCKED     |           |
  |  (Terminal) |                       | (In ERC-6909) |           |
  +-------------+                       +-------+-------+           |
                                                |                   |
                                         settleOption()             |
                                        (block.ts >= exp)           |
                                                |                   |
                      +-------------------------+-------------------+
                      |                                             |
          [OTM & Spot Still OOR]                     [ITM OR Spot Drifted In-Range]
                      |                                             |
      (Auto re-seated via modifyLiquidity(+L))       (Credited to claimableUnlocked)
                      |                                             |
                      +---------------------------------------------+
                                                                    |
                                                                    v
                                                       +-------------------------+
                                                       | CLAIMABLE_BY_LP         |
                                                       | (LP calls claimUnlocked)|
                                                       +-------------------------+
```

### 1.2 Option Position Lifecycle
```text
  buyOption() ---> [ ACTIVE ] ---(expiry reached & settleOption())---+---> [ SETTLED_ITM ] (Payoff to Buyer; Remainder to LP)
                                                                     |
                                                                     +---> [ SETTLED_OTM ] (0 to Buyer; 100% Returned to LP)
```

---

## 2. Detailed Execution Sequence Diagrams

### Flow A: LP Deposits Out-of-Range Liquidity
```text
LP Wallet                Vise Terminal               ViseHook.sol              Uniswap v4 PoolManager
    |                          |                          |                              |
    |-- 1. Pick OOR Strike --->|                          |                              |
    |   (e.g., Call @ $3100)   |                          |                              |
    |<-- 2. Preview Yield -----|                          |                              |
    |-- 3. Approve mWETH -------------------------------> |                              |
    |-- 4. depositOORLiquidity(key, tickL, tickU, amt) -> |                              |
    |                          |                          |-- 5. Check slot0.tick OOR -->|
    |                          |                          |-- 6. unlock(DEPOSIT_OOR) --->|
    |                          |                          |-- 7. modifyLiquidity(+L) --->|
    |                          |                          |-- 8. settle(mWETH) --------->|
    |<-- 9. Emit SlotCreated(slotId) & Update Tick Map ---|                              |
```

### Flow B: Autonomous Agent Discovers, Quotes & Purchases 0DTE Hedge
```text
Vol / News Feed     Hedger Agent         ENSv2 (Sepolia)       MCP Server         ViseHook.sol          PoolManager
      |                  |                      |                   |                   |                    |
      |-- 1. Vol Alert ->|                      |                   |                   |                    |
      |                  |-- 2. Resolve pool -->|                   |                   |                    |
      |                  |   & agent ENSIP-26/31|                   |                   |                    |
      |                  |<-- 3. Hook, MaxPrem, |                   |                   |                    |
      |                  |       USDC Pref -----|                   |                   |                    |
      |                  |-- 4. vise_discover_hedges ----------->|                   |                    |
      |                  |<-- 5. Best Available OOR slotId ---------|                   |                    |
      |                  |-- 6. vise_quote_option -------------->|-- quotePremium -->|                    |
      |                  |<-- 7. Fixed Quote: 24.50 USDC -----------|<------------------|                    |
      |                  |-- 8. Verify 24.50 <= ENSIP-26 cap        |                   |                    |
      |                  |-- 9. buyOption(slotId, 1h, ensNode, maxPrem, settleInQuote)->|                    |
      |                  |                      |                   |                   |-- 10. Pull USDC -->|
      |                  |                      |                   |                   |  (94% LP/4%/2% K)  |
      |                  |                      |                   |                   |-- 11. unlock() --->|
      |                  |                      |                   |                   |-- 12. modify(-L) ->|
      |                  |                      |                   |                   |-- 13. mint 6909 -->|
      |<-- 14. Emit OptionPurchased(optionId, expiry) ----------------------------------|                    |
```

### Flow C: Permissionless Settlement at Expiry (ITM Call with ENSIP-31 USDC Routing)
```text
Settlement Keeper             ViseHook.sol                   Uniswap v4 PoolManager        Agent / LP
        |                          |                                   |                        |
        |-- 1. expiry reached ---->|                                   |                        |
        |-- 2. settleOption(id) -->|                                   |                        |
        |                          |-- 3. Read Ring-Buffer TWAP        |                        |
        |                          |   (twapTick > strikeTick -> ITM)  |                        |
        |                          |-- 4. Compute buyerPayoff_base     |                        |
        |                          |      & lpReturn_base              |                        |
        |                          |-- 5. unlock(SETTLE_OPTION) ------>|                        |
        |                          |-- 6. burn ERC-6909 collateral --->|                        |
        |                          |-- 7. [settleInQuote == true]      |                        |
        |                          |      swap(buyerPayoff_base->USDC, |                        |
        |                          |           INTERNAL_MAGIC) ------->|                        |
        |                          |      (afterSwap skips oracle!)    |                        |
        |                          |-- 8. take(USDC, buyer, usdcOut) ->|-------> USDC to Agent  |
        |                          |-- 9. credit claimableUnlocked --->|-------> Strike Value   |
        |                          |      [lpOwner][base] += lpReturn  |         ready for LP   |
        |<-- 10. Transfer 2% USDC Keeper Bounty & Emit OptionSettled --|                        |
```

### Flow D: LP Claiming Premiums & Withdrawing Principal
1. **Claiming Upfront Yield (Always Unlocked):**
   - LP clicks **Claim Yield** -> calls `claimPremiums(quoteCurrency)`.
   - Transfers accumulated 94% USDC option premiums immediately, even if `slot.isLocked == true`.
2. **Withdrawing Principal Liquidity:**
   - Case 1 (`slot.isLocked == true`): Transaction reverts cleanly with `SlotLockedUntil(option.expiry)` and UI displays exact countdown timer until unlock.
   - Case 2 (`slot.isLocked == false` & still in AMM): `withdrawSlot(slotId)` calls `modifyLiquidity(-L)` inside `unlockCallback` and transfers principal + accrued spot swap fees to LP.
   - Case 3 (Post-ITM or OTM In-Range Fallback): LP calls `claimUnlocked(currency)` to withdraw unlocked ERC-6909 balances immediately.
