'use client';

import { useQuery } from '@tanstack/react-query';
import { viseHookAbi, type AccountState, type Option, type Quote, type Slot } from '@vise-protocol/sdk';
import { useState } from 'react';
import { encodeFunctionData, erc20Abi, formatUnits, zeroHash } from 'viem';
import { amount, countdown, percent, precise, price, rounded, shortAddress, tenor } from '@/lib/format';
import type { Snapshot } from '@/lib/server';
import { post, useTx, type ApiError, type TxStep } from './hooks';
import { Amount, Button, Notice, Row, Segmented, Skeleton } from './ui';

export type Wallet = {
  address: `0x${string}` | undefined;
  /** Why the wallet cannot sign right now, or null when it can */
  problem: string | null;
};

const PRESETS = [120, 900, 3600, 14_400, 86_400];
const SHORT_TENOR: Record<number, string> = { 120: '2 min', 900: '15 min', 3600: '1 h', 14_400: '4 h', 86_400: '24 h' };

/** The preset tenors this pool allows, with its own bounds as the fallback. */
export function durationsFor(pool: Snapshot['pool']): number[] {
  const allowed = PRESETS.filter((seconds) => seconds >= pool.minDuration && seconds <= pool.maxDuration);
  return allowed.length > 0 ? allowed : [...new Set([pool.minDuration, pool.maxDuration])];
}

const kindName = (kind: Slot['optionType']) => (kind === 'CALL' ? 'Call' : 'Put');
/** A collateral size: four places for an 18-decimal token, two for a 6-decimal one. */
const size = (raw: string | bigint, token: { decimals: number }) => rounded(raw, token.decimals, token.decimals > 6 ? 4 : 2);

type PanelProps = {
  snapshot: Snapshot;
  slot: Slot | null;
  account: AccountState | undefined;
  wallet: Wallet;
  now: number;
  duration: number;
  onDuration: (seconds: number) => void;
  onDeposit: () => void;
};

/** The right-hand panel for the selected slot: quote and buy, watch and settle, or why neither. */
export function QuotePanel(props: PanelProps) {
  const { snapshot, slot, wallet } = props;
  if (!slot) {
    return (
      <div>
        <h2 className="label text-oat-2">No slots yet</h2>
        <p className="mt-4 text-sm leading-6 text-oat">
          Nobody has deposited out-of-range liquidity in this pool. Deposit a range above or below spot and it becomes
          collateral for one fixed-premium option.
        </p>
        <Button className="mt-5" onClick={props.onDeposit}>
          Deposit liquidity
        </Button>
      </div>
    );
  }

  const option = slot.activeOptionId === null ? null : snapshot.options.find((candidate) => candidate.id === slot.activeOptionId);
  const owned = wallet.address !== undefined && slot.lpOwner.toLowerCase() === wallet.address.toLowerCase();

  return (
    <div>
      {slot.status === 'AVAILABLE' ? (
        <BuyOption key={slot.id} {...props} slot={slot} />
      ) : slot.status === 'LOCKED' && option ? (
        <ActiveOption snapshot={snapshot} slot={slot} option={option} wallet={wallet} now={props.now} />
      ) : slot.status === 'IN_RANGE' ? (
        <div>
          <h2 className="label text-oat-2">Slot {slot.id} / In range</h2>
          <p className="mt-4 text-sm leading-6 text-oat">
            Spot is inside this slot&apos;s range, so it cannot back an option. It earns swap fees like any Uniswap position until the price leaves the range.
          </p>
        </div>
      ) : (
        <ClosedSlot snapshot={snapshot} slot={slot} />
      )}
      {owned && (slot.status === 'AVAILABLE' || slot.status === 'IN_RANGE') ? <Withdraw slot={slot} snapshot={snapshot} wallet={wallet} /> : null}
    </div>
  );
}

function BuyOption({ snapshot, slot, account, wallet, duration, onDuration }: PanelProps & { slot: Slot }) {
  const { pool } = snapshot;
  const { run, busy } = useTx();
  const [reviewing, setReviewing] = useState(false);
  const [payoutInQuote, setPayoutInQuote] = useState(true);

  const quote = useQuery<Quote, ApiError>({
    queryKey: ['quote', slot.id, duration, wallet.address ?? null],
    queryFn: () =>
      post<Quote>('/api/v1/quote', {
        slotId: slot.id,
        durationSeconds: duration,
        ...(wallet.address ? { buyerAddress: wallet.address } : {}),
      }),
    refetchInterval: 5_000,
    retry: false,
  });

  const unit = pool.quote.symbol;
  const decimals = pool.quote.decimals;
  const q = quote.data;
  const exact = (raw: string) => precise(raw, decimals);
  const premiumText = q ? price(Number(formatUnits(BigInt(q.premium.total), decimals))) : null;
  const max = q ? BigInt(q.maxPremiumQuote) : 0n;
  const short = account !== undefined && q !== undefined && BigInt(account.quote.balance) < max;
  const blocked = pool.paused
    ? 'New purchases are paused by the guardian.'
    : (wallet.problem ?? (short ? `Your wallet holds ${amount(account!.quote.balance, decimals)} ${unit}. Mint test tokens under Testnet controls.` : null));

  const buy = async () => {
    if (!q || !account) return;
    const steps: TxStep[] = [];
    if (BigInt(account.quote.hookAllowance) < max) {
      steps.push({
        label: `Approve ${exact(q.maxPremiumQuote)} ${unit} for the hook`,
        to: pool.quote.address,
        data: encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [pool.hook, max] }),
      });
    }
    steps.push({
      label: `Buy ${kindName(slot.optionType)} on slot ${slot.id}`,
      to: pool.hook,
      data: encodeFunctionData({
        abi: viseHookAbi,
        functionName: 'buyOption',
        args: [BigInt(slot.id), duration, zeroHash, max, slot.optionType === 'CALL' ? payoutInQuote : true],
      }),
    });
    await run(steps);
  };

  return (
    <div>
      <h2 className="label text-oat-2">
        Slot {slot.id} / {kindName(slot.optionType)}
      </h2>

      <div className="mt-5" aria-live="polite">
        <p className="num flex flex-wrap items-baseline gap-x-3 text-[3.5rem] leading-none tracking-[-0.03em]">
          {premiumText ?? (quote.isError ? <span className="text-oat-3">n/a</span> : <Skeleton className="h-14 w-40" />)}
          <span className="text-xl tracking-normal text-oat-2">{unit}</span>
        </p>
        <p className="mt-2 text-[0.8125rem] text-oat-2">Upfront premium</p>
      </div>

      {quote.isError ? (
        <div className="mt-4">
          <Notice tone="error">{quote.error.message}</Notice>
        </div>
      ) : null}

      <dl className="mt-5">
        <Row
          label="Strike"
          note={slot.otmPercent === null ? undefined : `${percent(Math.abs(slot.otmPercent))} ${slot.optionType === 'CALL' ? 'above' : 'below'} spot`}
        >
          <Amount value={price(slot.strikePrice)} unit={unit} />
        </Row>
        <div className="border-t border-line py-2.5">
          <dt className="flex items-baseline justify-between text-[0.8125rem] text-oat-2">
            Duration <span className="num text-[0.9375rem] text-oat">{tenor(duration)}</span>
          </dt>
          <dd className="mt-2">
            <Segmented
              label="Duration"
              value={duration}
              onChange={onDuration}
              options={durationsFor(pool).map((seconds) => ({ value: seconds, label: SHORT_TENOR[seconds] ?? tenor(seconds) }))}
            />
          </dd>
        </div>
        <Row label="Collateral" note="Held by the hook until expiry">
          {slot.collateral ? <Amount value={size(slot.collateral.amount, slot.collateral.token)} unit={slot.collateral.token.symbol} /> : 'n/a'}
        </Row>
      </dl>

      {!reviewing ? (
        <Button variant="primary" className="mt-4" disabled={!q} aria-expanded={false} onClick={() => setReviewing(true)}>
          Review quote
        </Button>
      ) : (
        <div className="mt-1">
          <dl>
            <Row label="Premium, exact">{q ? <Amount value={exact(q.premium.total)} unit={unit} /> : 'n/a'}</Row>
            <Row label="Most you can pay" note="1% above the quote. The purchase reverts beyond it.">
              {q ? <Amount value={exact(q.maxPremiumQuote)} unit={unit} /> : 'n/a'}
            </Row>
            <Row label="To the LP / 94%">{q ? <Amount value={exact(q.premium.lpShare94)} unit={unit} /> : 'n/a'}</Row>
            <Row label="To the protocol / 4%">{q ? <Amount value={exact(q.premium.protocolFee4)} unit={unit} /> : 'n/a'}</Row>
            <Row label="Keeper bounty / 2%">{q ? <Amount value={exact(q.premium.keeperBounty2)} unit={unit} /> : 'n/a'}</Row>
            {slot.optionType === 'CALL' ? (
              <div className="border-t border-line py-2.5">
                <dt className="text-[0.8125rem] text-oat-2">If it expires in the money, pay me in</dt>
                <dd className="mt-2">
                  <Segmented
                    label="Payout token"
                    value={payoutInQuote ? 'quote' : 'base'}
                    onChange={(value) => setPayoutInQuote(value === 'quote')}
                    options={[
                      { value: 'quote', label: pool.quote.symbol },
                      { value: 'base', label: pool.base.symbol },
                    ]}
                  />
                </dd>
              </div>
            ) : null}
          </dl>
          {blocked ? (
            <div className="mt-2">
              <Notice tone={wallet.problem ? 'info' : 'warn'}>{blocked}</Notice>
            </div>
          ) : null}
          <Button variant="primary" className="mt-3" disabled={!q || !account || blocked !== null || busy} onClick={buy}>
            {premiumText ? `Buy ${kindName(slot.optionType)} for ${premiumText} ${unit}` : 'Waiting for a quote'}
          </Button>
          <Button variant="quiet" className="mt-3" onClick={() => setReviewing(false)}>
            Back to the quote
          </Button>
        </div>
      )}
    </div>
  );
}

function ActiveOption({ snapshot, slot, option, wallet, now }: { snapshot: Snapshot; slot: Slot; option: Option; wallet: Wallet; now: number }) {
  const { pool } = snapshot;
  const { run, busy } = useTx();
  const left = option.expiry - now;
  const settleable = option.live?.expired === true;
  const token = option.collateral.token;
  const payoff = BigInt(option.live?.buyerPayoff ?? 0);
  const inTheMoney = payoff > 0n;
  const isBuyer = wallet.address !== undefined && option.buyer.toLowerCase() === wallet.address.toLowerCase();

  const settle = () =>
    run([
      {
        label: `Settle option ${option.id}`,
        to: pool.hook,
        data: encodeFunctionData({ abi: viseHookAbi, functionName: 'settleOption', args: [BigInt(option.id)] }),
      },
    ]);

  return (
    <div>
      <h2 className="label text-oat-2">
        Option {option.id} / {kindName(option.optionType)} / Slot {slot.id}
      </h2>

      <div className="mt-5">
        <p className="num text-[3.5rem] leading-none tracking-[-0.03em]" role="timer">
          {countdown(left)}
        </p>
        <p className="mt-2 text-[0.8125rem] text-oat-2">
          {left > 0 ? 'Until expiry' : settleable ? 'Expired. Anyone can settle it now.' : 'Expired. Waiting for the next block.'}
        </p>
      </div>

      <dl className="mt-5">
        <Row label="Strike">
          <Amount value={price(option.strikePrice)} unit={pool.quote.symbol} />
        </Row>
        <Row
          label={`TWAP now / ${pool.twapWindow} s`}
          note={<span className={inTheMoney ? 'text-itm' : undefined}>{inTheMoney ? 'In the money at this TWAP' : 'Out of the money at this TWAP'}</span>}
        >
          <Amount value={price(option.live?.twapPrice ?? pool.twapPrice)} unit={pool.quote.symbol} />
        </Row>
        <Row
          label="Buyer receives if settled now"
          note={inTheMoney && option.settleInQuote && option.optionType === 'CALL' ? `Sold for ${pool.quote.symbol} through the pool at settlement` : undefined}
        >
          <Amount value={size(payoff, token)} unit={token.symbol} />
        </Row>
        <Row label="LP keeps">
          <Amount value={size(option.live?.lpReturn ?? option.collateral.amount, token)} unit={token.symbol} />
        </Row>
        <Row label="Premium paid">
          <Amount value={precise(option.premiumPaid, pool.quote.decimals)} unit={pool.quote.symbol} />
        </Row>
        <Row label="Buyer">{isBuyer ? `${shortAddress(option.buyer)} (you)` : shortAddress(option.buyer)}</Row>
      </dl>

      {settleable && wallet.problem ? (
        <div className="mt-2">
          <Notice>{wallet.problem}</Notice>
        </div>
      ) : null}
      <Button variant="primary" className="mt-3" disabled={!settleable || wallet.problem !== null || busy} onClick={settle}>
        Settle option {option.id}
      </Button>
      <p className="mt-3 text-xs leading-5 text-oat-3">
        Settlement is permissionless. Whoever calls it earns the {precise(option.keeperBounty, pool.quote.decimals)} {pool.quote.symbol} keeper bounty.
      </p>
    </div>
  );
}

/** A closed slot: what its last option paid, or that its LP withdrew it. */
function ClosedSlot({ snapshot, slot }: { snapshot: Snapshot; slot: Slot }) {
  const { pool, options, activity } = snapshot;
  const last = options.findLast((option) => option.slotId === slot.id);
  const settled = last ? activity.find((entry) => entry.event === 'OptionSettled' && String(entry.args.optionId) === String(last.id)) : undefined;
  const token = last?.collateral.token;
  return (
    <div>
      <h2 className="label text-oat-2">Slot {slot.id} / Closed</h2>
      {last && last.status === 'SETTLED_ITM' ? (
        <>
          <p className="mt-4 text-sm leading-6 text-oat">
            Option {last.id} expired <span className="text-itm">in the money</span> and was settled. The buyer was paid from this slot&apos;s collateral; the rest is the
            LP&apos;s to claim.
          </p>
          <dl className="mt-4">
            <Row label="Strike">
              <Amount value={price(last.strikePrice)} unit={pool.quote.symbol} />
            </Row>
            {settled && token ? (
              <>
                <Row label="Buyer received">
                  <Amount value={size(String(settled.args.buyerPayoff), token)} unit={token.symbol} />
                </Row>
                <Row label="Released to the LP">
                  <Amount value={size(String(settled.args.lpReturn), token)} unit={token.symbol} />
                </Row>
              </>
            ) : null}
            <Row label="Premium paid">
              <Amount value={precise(last.premiumPaid, pool.quote.decimals)} unit={pool.quote.symbol} />
            </Row>
          </dl>
        </>
      ) : (
        <p className="mt-4 text-sm leading-6 text-oat">Its LP withdrew this slot. Pick another slot, or deposit a new one.</p>
      )}
    </div>
  );
}

function Withdraw({ slot, snapshot, wallet }: { slot: Slot; snapshot: Snapshot; wallet: Wallet }) {
  const { run, busy } = useTx();
  return (
    <div className="mt-6 border-t border-line pt-4">
      <p className="text-[0.8125rem] leading-5 text-oat-2">You deposited this slot. Withdrawing returns its liquidity and any swap fees to your wallet.</p>
      <Button
        className="mt-3"
        disabled={wallet.problem !== null || busy}
        onClick={() =>
          run([
            {
              label: `Withdraw slot ${slot.id}`,
              to: snapshot.pool.hook,
              data: encodeFunctionData({ abi: viseHookAbi, functionName: 'withdrawSlot', args: [BigInt(slot.id)] }),
            },
          ])
        }
      >
        Withdraw slot {slot.id}
      </Button>
    </div>
  );
}
