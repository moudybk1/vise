'use client';

import { useIsMutating, useQuery } from '@tanstack/react-query';
import { viseHookAbi, type AccountState, type Option, type Quote, type Slot } from '@vise-protocol/sdk';
import { useId, useMemo, useState } from 'react';
import { encodeFunctionData, erc20Abi, formatUnits, zeroHash } from 'viem';
import { amount, countdown, percent, precise, price, rounded, shortAddress, tenor } from '@/lib/format';
import type { Snapshot } from '@/lib/server';
import { AGENT_RUN, post, useTx, type ApiError, type TxStep } from './hooks';
import { Amount, Badge, Button, Label, Notice, Row, Segmented, Skeleton, cx } from './ui';

export type Wallet = {
  /** Opens the wallet menu. Set only while no wallet is connected. */
  connect?: () => void;
  address: `0x${string}` | undefined;
  problem: string | null;
};

const PRESETS = [120, 900, 3600, 14_400, 86_400];
const SHORT_TENOR: Record<number, string> = { 120: '2m', 900: '15m', 3600: '1h', 14_400: '4h', 86_400: '24h' };

export function durationsFor(pool: Snapshot['pool']): number[] {
  const allowed = PRESETS.filter((seconds) => seconds >= pool.minDuration && seconds <= pool.maxDuration);
  return allowed.length > 0 ? allowed : [...new Set([pool.minDuration, pool.maxDuration])];
}

const kindName = (kind: Slot['optionType']) => (kind === 'CALL' ? 'Call' : 'Put');
const size = (raw: string | bigint, token: { decimals: number }) => rounded(raw, token.decimals, token.decimals > 6 ? 4 : 2);

type PanelProps = {
  snapshot: Snapshot;
  slot: Slot | null;
  onSelectSlot?: (slotId: number) => void;
  account: AccountState | undefined;
  wallet: Wallet;
  now: number;
  duration: number;
  onDuration: (seconds: number) => void;
  onDeposit: () => void;
  onOpenTestnet?: () => void;
};

export function QuotePanel(props: PanelProps) {
  const { snapshot, slot, wallet } = props;
  if (!slot) {
    return (
      <div>
        <h2 className="display text-[1.5rem]">No option slots yet</h2>
        <p className="mt-2 leading-6 text-oat-2">
          Deposit out-of-range liquidity above or below spot to create the first option slot in this pool.
        </p>
        <Button variant="primary" className="mt-5" onClick={props.onDeposit}>
          Provide liquidity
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
        <ActiveOption snapshot={snapshot} slot={slot} option={option} wallet={wallet} now={props.now} onSelectSlot={props.onSelectSlot} />
      ) : slot.status === 'IN_RANGE' ? (
        <div>
          <PanelTitle title={`Slot ${slot.id}`} aside="In range" />
          <p className="mt-3 leading-6 text-oat-2">
            The spot price is inside this slot&apos;s range, so it cannot back an option. It earns ordinary Uniswap swap fees until the price leaves the range.
          </p>
        </div>
      ) : (
        <ClosedSlot snapshot={snapshot} slot={slot} />
      )}
      {owned && (slot.status === 'AVAILABLE' || slot.status === 'IN_RANGE') ? <Withdraw slot={slot} snapshot={snapshot} wallet={wallet} /> : null}
    </div>
  );
}

/** Exact Vise protocol payout valued in quote units at settlement TWAP `targetPrice`. */
function calcPayoutQuote(slot: Slot, targetPrice: number): number {
  if (!slot.collateral || targetPrice <= 0) return 0;
  const qty = Number(formatUnits(BigInt(slot.collateral.amount), slot.collateral.token.decimals));
  if (slot.optionType === 'CALL') {
    if (targetPrice <= slot.strikePrice) return 0;
    return qty * (targetPrice - slot.strikePrice);
  }
  if (slot.optionType === 'PUT') {
    if (targetPrice >= slot.strikePrice) return 0;
    return qty * ((slot.strikePrice - targetPrice) / slot.strikePrice);
  }
  return 0;
}

function BuyOption({ snapshot, slot, account, wallet, duration, onDuration, onOpenTestnet }: PanelProps & { slot: Slot }) {
  const { pool } = snapshot;
  const { run, busy } = useTx();
  const [payoutInQuote, setPayoutInQuote] = useState(true);

  const isCall = slot.optionType === 'CALL';
  const defaultMove = useMemo(() => {
    const dist = Math.abs(slot.otmPercent ?? 1);
    const mag = Math.min(12, Math.max(5, Math.ceil(dist + 3)));
    return isCall ? mag : -mag;
  }, [isCall, slot.otmPercent]);
  const [movePct, setMovePct] = useState<number>(defaultMove);

  // Paused while a transaction or the server agent may be locking this slot (see refreshChain).
  const agentRunning = useIsMutating({ mutationKey: AGENT_RUN }) > 0;
  const quote = useQuery<Quote, ApiError>({
    queryKey: ['quote', slot.id, duration, wallet.address ?? null],
    queryFn: () =>
      post<Quote>('/api/v1/quote', {
        slotId: slot.id,
        durationSeconds: duration,
        ...(wallet.address ? { buyerAddress: wallet.address } : {}),
      }),
    enabled: !busy && !agentRunning,
    refetchInterval: 5_000,
    retry: false,
  });

  const unit = pool.quote.symbol;
  const decimals = pool.quote.decimals;
  const q = quote.data;
  const exact = (raw: string) => precise(raw, decimals);
  const premiumNum = q ? Number(formatUnits(BigInt(q.premium.total), decimals)) : null;
  const premiumText = premiumNum !== null ? price(premiumNum) : null;
  const max = q ? BigInt(q.maxPremiumQuote) : 0n;
  const short = account !== undefined && q !== undefined && BigInt(account.quote.balance) < max;
  const blocked = pool.paused
    ? 'New purchases are paused by the guardian.'
    : (wallet.problem ??
      (short ? `Your wallet holds ${amount(account!.quote.balance, decimals)} ${unit}, below the max cost.` : null));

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

  const breakeven = useMemo(() => {
    if (premiumNum === null || !slot.collateral) return null;
    const qty = Number(formatUnits(BigInt(slot.collateral.amount), slot.collateral.token.decimals));
    if (qty <= 0) return null;
    if (isCall) return slot.strikePrice + premiumNum / qty;
    return premiumNum < qty ? slot.strikePrice * (1 - premiumNum / qty) : null;
  }, [premiumNum, slot.collateral, slot.strikePrice, isCall]);

  const collateralText = slot.collateral ? `${size(slot.collateral.amount, slot.collateral.token)} ${slot.collateral.token.symbol}` : 'n/a';

  return (
    <div>
      <PanelTitle title={`${kindName(slot.optionType)} at ${price(slot.strikePrice)}`} unit={unit} aside={`Slot ${slot.id}`} />

      <div className="mt-5" aria-live="polite">
        <Label>Premium, paid once</Label>
        <p className="num mt-2 flex items-baseline gap-x-2.5 text-[3rem] leading-none tracking-[-0.03em] text-oat">
          {premiumText ?? (quote.isError ? <span className="text-oat-3">n/a</span> : <Skeleton className="h-11 w-36" />)}
          <span className="text-[0.9375rem] tracking-normal text-oat-3">{unit}</span>
        </p>
        <p className="mt-3 text-[0.8125rem] leading-5 text-oat-2">
          The most you can lose. Nothing is liquidated.
          {breakeven !== null ? (
            <>
              {' '}
              Breakeven at{' '}
              <span className="num text-oat">
                {price(breakeven)} <span className="text-oat-3">{unit}</span>
              </span>
              .
            </>
          ) : null}
        </p>
      </div>

      {quote.isError && !pool.paused ? (
        <div className="mt-4">
          <Notice tone="error">{quote.error.message}</Notice>
        </div>
      ) : null}

      <div className="mt-6">
        <div className="mb-2 flex items-baseline justify-between">
          <Label>Expires in</Label>
          <span className="num text-xs text-oat-2">{tenor(duration)}</span>
        </div>
        <Segmented
          label="Duration"
          value={duration}
          onChange={onDuration}
          options={durationsFor(pool).map((seconds) => ({ value: seconds, label: SHORT_TENOR[seconds] ?? tenor(seconds) }))}
        />
      </div>

      {isCall ? (
        <div className="mt-5">
          <Label className="mb-2">Paid out in, if in the money</Label>
          <Segmented
            label="Payout token"
            value={payoutInQuote ? 'quote' : 'base'}
            onChange={(value) => setPayoutInQuote(value === 'quote')}
            options={[
              { value: 'quote', label: pool.quote.symbol },
              { value: 'base', label: pool.base.symbol },
            ]}
          />
        </div>
      ) : null}

      {blocked && !wallet.connect ? (
        <div className="mt-5 space-y-2.5">
          <Notice tone={wallet.problem ? 'info' : 'warn'}>{blocked}</Notice>
          {short && onOpenTestnet ? (
            <Button className="w-full" onClick={onOpenTestnet}>
              Mint {unit} in the Testnet tab
            </Button>
          ) : null}
        </div>
      ) : null}

      <Button
        variant="primary"
        className="mt-5"
        disabled={!wallet.connect && (!q || !account || blocked !== null || busy)}
        onClick={wallet.connect ?? buy}
      >
        {wallet.connect ? `Connect a wallet to buy this ${kindName(slot.optionType)}` : busy ? 'Confirming the transaction…' : premiumText ? `Buy ${kindName(slot.optionType)} for ${premiumText} ${unit}` : quote.isError ? 'No quote available' : 'Reading the quote…'}
      </Button>
      <PayoffSimulator
        slot={slot}
        spotPrice={pool.spotPrice}
        quoteSymbol={unit}
        premium={premiumNum ?? 0}
        movePct={movePct}
        onMovePct={setMovePct}
      />

      <details className="group mt-5 border-t border-line text-[0.8125rem]">
        <summary className="flex h-10 items-center justify-between text-oat-2 transition-colors duration-200 hover:text-oat">
          <span>Collateral and fee split</span>
          <span className="label text-oat-3 group-open:hidden">Show</span>
          <span className="label hidden text-oat-3 group-open:inline">Hide</span>
        </summary>
        <dl>
          <Row label="Locked collateral">{collateralText}</Row>
          <Row label="Most you can pay, with 1% slippage">{q ? `${exact(q.maxPremiumQuote)} ${unit}` : 'n/a'}</Row>
          {q ? (
            <>
              <Row label="To the LP, 94%">
                {exact(q.premium.lpShare94)} {unit}
              </Row>
              <Row label="Protocol 4% and keeper 2%">
                {exact(String(BigInt(q.premium.protocolFee4) + BigInt(q.premium.keeperBounty2)))} {unit}
              </Row>
            </>
          ) : null}
        </dl>
      </details>

    </div>
  );
}

/** The panel's heading: what is selected, in the display serif, with its slot or state beside it. */
function PanelTitle({ title, unit, aside }: { title: string; unit?: string; aside?: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <h2 className="display text-[1.5rem] tracking-[-0.015em]">
        {title}
        {unit ? <span className="num ml-2 text-[0.8125rem] tracking-normal text-oat-3">{unit}</span> : null}
      </h2>
      {aside ? <span className="label shrink-0 text-oat-3">{aside}</span> : null}
    </div>
  );
}

/** SVG Payoff Curve with split Profit (Emerald) vs Loss (Muted Slate) clipping + custom slider. */
function PayoffSimulator({
  slot,
  spotPrice,
  quoteSymbol,
  premium,
  movePct,
  onMovePct,
}: {
  slot: Slot;
  spotPrice: number;
  quoteSymbol: string;
  premium: number;
  movePct: number;
  onMovePct: (pct: number) => void;
}) {
  const uid = useId();
  const MIN_PCT = -15;
  const MAX_PCT = 15;
  const targetPrice = spotPrice * (1 + movePct / 100);
  const estPayout = calcPayoutQuote(slot, targetPrice);
  const netProfit = estPayout - premium;
  const multiple = premium > 0 ? estPayout / premium : 0;
  const profitable = netProfit > 0;

  const chart = useMemo(() => {
    const W = 280;
    const H = 68;
    const PAD_TOP = 14;
    const PAD_BOT = 8;
    const steps = 60;
    const points: { pct: number; pnl: number }[] = [];
    for (let i = 0; i <= steps; i++) {
      const pct = MIN_PCT + ((MAX_PCT - MIN_PCT) * i) / steps;
      const p = spotPrice * (1 + pct / 100);
      points.push({ pct, pnl: calcPayoutQuote(slot, p) - premium });
    }
    const maxPnl = Math.max(premium * 2, ...points.map((pt) => pt.pnl), 1);
    const minPnl = Math.min(-premium, -maxPnl * 0.22);
    const span = maxPnl - minPnl || 1;
    const xOf = (pct: number) => ((pct - MIN_PCT) / (MAX_PCT - MIN_PCT)) * W;
    const yOf = (pnl: number) => H - PAD_BOT - ((pnl - minPnl) / span) * (H - PAD_TOP - PAD_BOT);

    const path = points.map((pt, idx) => `${idx === 0 ? 'M' : 'L'}${xOf(pt.pct).toFixed(1)},${yOf(pt.pnl).toFixed(1)}`).join(' ');
    const zeroY = yOf(0);
    const areaPath = `${path} L${W},${zeroY.toFixed(1)} L0,${zeroY.toFixed(1)} Z`;
    const strikePct = ((slot.strikePrice - spotPrice) / spotPrice) * 100;
    const strikeX = strikePct >= MIN_PCT && strikePct <= MAX_PCT ? xOf(strikePct) : null;
    const spotX = xOf(0);
    return { W, H, path, areaPath, zeroY, strikeX, spotX, xOf, yOf };
  }, [slot, spotPrice, premium]);

  const at = (x: number) => `${(x / chart.W) * 100}%`;
  const cursorX = chart.xOf(Math.min(Math.max(movePct, MIN_PCT), MAX_PCT));
  const cursorY = chart.yOf(netProfit);
  const clipAbove = `${uid}-above`;
  const clipBelow = `${uid}-below`;
  const gradFill = `${uid}-grad`;

  return (
    <div className="mt-6 border-t border-line pt-4">
      <div className="flex items-baseline justify-between gap-2">
        <Label>Payoff at expiry</Label>
        {multiple >= 1.1 ? <span className="num text-xs text-itm">{multiple.toFixed(1)}x the premium</span> : null}
      </div>

      {/* Inset by the slider thumb's radius, so the dot sits over the thumb at every value. */}
      <div aria-hidden className="relative mx-[7px] mt-5 h-[72px]">
        <span className="num absolute -top-4 -translate-x-1/2 text-[0.6875rem] leading-none text-oat-3" style={{ left: at(chart.spotX) }}>
          Spot
        </span>
        {chart.strikeX !== null && Math.abs(chart.strikeX - chart.spotX) > 30 ? (
          <span className="num absolute -top-4 -translate-x-1/2 text-[0.6875rem] leading-none text-oat-2" style={{ left: at(chart.strikeX) }}>
            Strike
          </span>
        ) : null}
        <svg viewBox={`0 0 ${chart.W} ${chart.H}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible">
          <defs>
            <clipPath id={clipAbove}>
              <rect x={0} y={0} width={chart.W} height={Math.max(0, chart.zeroY)} />
            </clipPath>
            <clipPath id={clipBelow}>
              <rect x={0} y={chart.zeroY} width={chart.W} height={Math.max(0, chart.H - chart.zeroY + 4)} />
            </clipPath>
            <linearGradient id={gradFill} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#45c398" stopOpacity="0.24" />
              <stop offset="100%" stopColor="#45c398" stopOpacity="0" />
            </linearGradient>
          </defs>

          {/* Zero breakeven dashed baseline */}
          <line
            x1={0}
            y1={chart.zeroY}
            x2={chart.W}
            y2={chart.zeroY}
            stroke="#262a32"
            strokeDasharray="3 3"
            strokeWidth={1}
            vectorEffect="non-scaling-stroke"
          />

          {/* Spot vertical marker */}
          <line x1={chart.spotX} y1={0} x2={chart.spotX} y2={chart.H - 4} stroke="#3a3f48" strokeWidth={1} vectorEffect="non-scaling-stroke" />

          {/* Strike vertical marker */}
          {chart.strikeX !== null && Math.abs(chart.strikeX - chart.spotX) > 30 ? (
            <line
              x1={chart.strikeX}
              y1={0}
              x2={chart.strikeX}
              y2={chart.H - 4}
              stroke="#8d8880"
              strokeDasharray="2 2"
              strokeWidth={1}
              vectorEffect="non-scaling-stroke"
            />
          ) : null}

          {/* Shaded green profit zone (above breakeven only) */}
          <path d={chart.areaPath} fill={`url(#${gradFill})`} clipPath={`url(#${clipAbove})`} />

          {/* Muted slate loss segment (below breakeven) */}
          <path
            d={chart.path}
            fill="none"
            stroke="#8995a6"
            strokeWidth={1.75}
            vectorEffect="non-scaling-stroke"
            strokeLinecap="round"
            strokeLinejoin="round"
            clipPath={`url(#${clipBelow})`}
          />

          {/* Vivid emerald profit segment (above breakeven) */}
          <path
            d={chart.path}
            fill="none"
            stroke="#45c398"
            strokeWidth={2}
            vectorEffect="non-scaling-stroke"
            strokeLinecap="round"
            strokeLinejoin="round"
            clipPath={`url(#${clipAbove})`}
          />

        </svg>
        <span
          className={cx('absolute size-[11px] -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface', profitable ? 'bg-itm' : 'bg-tick')}
          style={{ left: at(cursorX), top: `${(cursorY / chart.H) * 100}%` }}
        />
      </div>

      <div className="mt-1">
        <input
          type="range"
          min={MIN_PCT}
          max={MAX_PCT}
          step={0.5}
          value={movePct}
          onChange={(e) => onMovePct(Number(e.target.value))}
          aria-label="Simulated price move percent at expiry"
          className="vise-slider"
        />
      </div>

      <p className="mt-1 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-[0.8125rem] text-oat-2">
        <span>
          If the price settles at <span className="num text-oat">{price(targetPrice, 0)}</span>{' '}
          <span className="num text-oat-3">{movePct >= 0 ? `+${movePct}%` : `−${Math.abs(movePct)}%`}</span>
        </span>
        <span className={cx('num', profitable ? 'text-itm' : 'text-oat')}>
          {netProfit >= 0 ? `+${price(netProfit)}` : `−${price(Math.abs(netProfit))}`} <span className="text-oat-3">{quoteSymbol}</span>
        </span>
      </p>
    </div>
  );
}

function ActiveOption({
  snapshot,
  slot,
  option,
  wallet,
  now,
  onSelectSlot,
}: {
  snapshot: Snapshot;
  slot: Slot;
  option: Option;
  wallet: Wallet;
  now: number;
  onSelectSlot?: (slotId: number) => void;
}) {
  const { pool, slots } = snapshot;
  const { run, busy } = useTx();
  const left = option.expiry - now;
  const totalSpan = Math.max(1, option.expiry - option.createdAt);
  const progressPct = Math.min(100, Math.max(0, ((now - option.createdAt) / totalSpan) * 100));
  const settleable = option.live?.expired === true;
  const token = option.collateral.token;
  const payoff = BigInt(option.live?.buyerPayoff ?? 0);
  const inTheMoney = payoff > 0n;
  const isBuyer = wallet.address !== undefined && option.buyer.toLowerCase() === wallet.address.toLowerCase();
  const isCall = option.optionType === 'CALL';
  const nextAvailable = slots.find((s) => s.status === 'AVAILABLE');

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
      <PanelTitle
        title={`${isCall ? 'Call' : 'Put'} option ${option.id}`}
        aside={
          <Badge tone={inTheMoney ? 'itm' : settleable ? 'clamped' : 'neutral'}>
            {inTheMoney ? 'In the money' : settleable ? 'Ready to settle' : 'Out of the money'}
          </Badge>
        }
      />

      <div className="mt-5">
        <div className="flex items-baseline justify-between">
          <Label>{left > 0 ? 'Time to expiry' : 'Expired'}</Label>
          {isBuyer ? <Badge tone="oat">Yours</Badge> : <span className="label text-oat-3">Slot {slot.id}</span>}
        </div>
        <p className={cx('num mt-2 text-[3rem] leading-none tracking-[-0.03em]', settleable ? 'text-clamped' : 'text-oat')} role="timer">
          {countdown(left)}
        </p>
        <div className="mt-4 h-px w-full bg-line" aria-hidden>
          <div className={cx('h-[3px] -translate-y-px transition-[width] duration-500', inTheMoney ? 'bg-itm' : 'bg-clamped')} style={{ width: `${100 - progressPct}%` }} />
        </div>
        <p className="mt-4 text-[0.8125rem] leading-5 text-oat-2">
          {left > 0
            ? 'Move the spot price from the Testnet tab to see the payoff change.'
            : settleable
              ? 'Settle now to pay out the option and collect the keeper bounty.'
              : 'Expired. Waiting for the next block.'}
        </p>
      </div>

      <dl className="mt-5 border-b border-line">
        <Row label="Strike price">
          <Amount value={price(option.strikePrice)} unit={pool.quote.symbol} />
        </Row>
        <Row
          label={`Settlement TWAP (${pool.twapWindow}s)`}
          note={<span className={inTheMoney ? 'text-itm' : undefined}>{inTheMoney ? 'In the money at this TWAP' : 'Out of the money at this TWAP'}</span>}
        >
          <Amount value={price(option.live?.twapPrice ?? pool.twapPrice)} unit={pool.quote.symbol} />
        </Row>
        <Row
          label="Buyer payoff now"
          note={inTheMoney && option.settleInQuote && isCall ? `Swapped to ${pool.quote.symbol} at settlement` : undefined}
        >
          <span className={inTheMoney ? 'text-itm' : undefined}>
            <Amount value={size(payoff, token)} unit={token.symbol} />
          </span>
        </Row>
        <Row label="Returned to LP">
          <Amount value={size(option.live?.lpReturn ?? option.collateral.amount, token)} unit={token.symbol} />
        </Row>
      </dl>

      {settleable && wallet.problem ? (
        <div className="mt-3">
          <Notice>{wallet.problem}</Notice>
        </div>
      ) : null}

      <Button variant="primary" className="mt-5" disabled={!settleable || wallet.problem !== null || busy} onClick={settle}>
        {settleable ? `Settle option ${option.id}` : `Settle opens in ${countdown(left)}`}
      </Button>

      <div className="mt-4 flex items-center justify-between text-[0.8125rem] text-oat-3">
        <span>
          Keeper bounty{' '}
          <span className="num text-oat-2">
            {precise(option.keeperBounty, pool.quote.decimals)} {pool.quote.symbol}
          </span>
        </span>
        {nextAvailable && onSelectSlot ? (
          <button
            type="button"
            onClick={() => onSelectSlot(nextAvailable.id)}
            className="text-oat underline decoration-oat-3 hover:decoration-oat"
          >
            See open strikes
          </button>
        ) : null}
      </div>
    </div>
  );
}

function ClosedSlot({ snapshot, slot }: { snapshot: Snapshot; slot: Slot }) {
  const { pool, options, activity } = snapshot;
  const last = options.findLast((option) => option.slotId === slot.id);
  const settled = last ? activity.find((entry) => entry.event === 'OptionSettled' && String(entry.args.optionId) === String(last.id)) : undefined;
  const withdrawn = activity.some((entry) => entry.event === 'SlotWithdrawn' && String(entry.args.slotId) === String(slot.id));
  const swapped = last ? activity.find((entry) => entry.event === 'SettlementSwapped' && String(entry.args.optionId) === String(last.id)) : undefined;
  const token = last?.collateral.token;
  return (
    <div>
      <PanelTitle title={`Slot ${slot.id}`} aside="Closed" />
      {last && last.status === 'SETTLED_ITM' ? (
        <>
          <p className="mt-3 leading-6 text-oat-2">
            Option {last.id} expired <span className="text-itm">in the money</span> and settled. The buyer was paid from collateral; the remainder is claimable by the LP.
          </p>
          <dl className="mt-4 border-b border-line">
            <Row label="Strike">
              <Amount value={price(last.strikePrice)} unit={pool.quote.symbol} />
            </Row>
            {settled && token ? (
              <>
                <Row
                  label="Buyer received"
                  note={swapped ? `${size(String(swapped.args.baseSold), token)} ${token.symbol} of it paid as ${size(String(swapped.args.quoteOut), pool.quote)} ${pool.quote.symbol}` : undefined}
                >
                  <Amount value={size(String(settled.args.buyerPayoff), token)} unit={token.symbol} />
                </Row>
                <Row label="Released to LP">
                  <Amount value={size(String(settled.args.lpReturn), token)} unit={token.symbol} />
                </Row>
              </>
            ) : null}
          </dl>
        </>
      ) : last && last.status === 'SETTLED_OTM' && !withdrawn ? (
        <p className="mt-3 leading-6 text-oat-2">
          Option {last.id} expired out of the money, but spot had moved into or across the range, so the collateral could not go back on the curve. It is claimable by the LP.
        </p>
      ) : (
        <p className="mt-3 leading-6 text-oat-2">Its LP withdrew this slot. Pick another strike or deposit a new slot.</p>
      )}
    </div>
  );
}

function Withdraw({ slot, snapshot, wallet }: { slot: Slot; snapshot: Snapshot; wallet: Wallet }) {
  const { run, busy } = useTx();
  return (
    <details className="group mt-5 border-y border-line text-[0.8125rem]">
      <summary className="flex h-10 items-center justify-between text-oat-2 transition-colors duration-200 hover:text-oat">
        <span>You own slot {slot.id}</span>
        <span className="label text-oat-3 group-open:hidden">Manage</span>
        <span className="label hidden text-oat-3 group-open:inline">Hide</span>
      </summary>
      <p className="leading-5 text-oat-3">Withdrawing returns this slot&apos;s collateral and any accrued swap fees to your wallet.</p>
      <Button
        className="my-3 w-full"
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
    </details>
  );
}
