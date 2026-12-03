'use client';

import { useQuery } from '@tanstack/react-query';
import { viseHookAbi, type AccountState, type Option, type Quote, type Slot } from '@vise-protocol/sdk';
import { useId, useMemo, useState } from 'react';
import { encodeFunctionData, erc20Abi, formatUnits, zeroHash } from 'viem';
import { amount, countdown, percent, precise, price, rounded, shortAddress, tenor } from '@/lib/format';
import type { Snapshot } from '@/lib/server';
import { post, useTx, type ApiError, type TxStep } from './hooks';
import { Amount, Badge, Button, Notice, Row, Segmented, Skeleton, cx } from './ui';

export type Wallet = {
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
      <div className="py-2">
        <h2 className="text-sm font-semibold text-oat">No option slots yet</h2>
        <p className="mt-1.5 text-xs leading-5 text-oat-2">
          Deposit out-of-range liquidity above or below spot to create the first option slot in this pool.
        </p>
        <Button variant="primary" className="mt-4" onClick={props.onDeposit}>
          Provide LP Liquidity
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
        <div className="py-1">
          <div className="flex items-center gap-2">
            <span className="num text-sm font-semibold text-oat">Slot #{slot.id}</span>
            <Badge tone="neutral">In range</Badge>
          </div>
          <p className="mt-2.5 text-xs leading-5 text-oat-2">
            Spot price is currently inside this slot&apos;s range, so it cannot back an option. It earns standard Uniswap swap fees until price leaves the range.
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

  const quote = useQuery<Quote, ApiError>({
    queryKey: ['quote', slot.id, duration, wallet.address ?? null],
    queryFn: () =>
      post<Quote>('/api/v1/quote', {
        slotId: slot.id,
        durationSeconds: duration,
        ...(wallet.address ? { buyerAddress: wallet.address } : {}),
      }),
    enabled: !busy,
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

  return (
    <div>
      {/* Clean Header + Upfront Cost directly on the card surface (no nested box fatigue) */}
      <div className="border-b border-white/[0.06] pb-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Badge tone={isCall ? 'call' : 'put'}>{isCall ? '↑ CALL' : '↓ PUT'}</Badge>
            <span className="num text-sm font-semibold text-oat">
              Strike {price(slot.strikePrice)} <span className="font-normal text-oat-3">{unit}</span>
            </span>
          </div>
          <span className="num text-xs text-oat-3">Slot #{slot.id}</span>
        </div>

        <div className="mt-4 flex items-end justify-between gap-3" aria-live="polite">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-[0.6875rem] font-semibold uppercase tracking-wider text-oat-3">Upfront Cost</span>
              <span className="text-[0.6875rem] font-medium text-itm">· No liquidation</span>
            </div>
            <p className="num mt-1 flex items-baseline gap-x-2 text-[2.125rem] leading-none font-semibold tracking-[-0.03em] text-oat">
              {premiumText ?? (quote.isError ? <span className="text-oat-3">n/a</span> : <Skeleton className="h-8 w-28" />)}
              <span className="text-xs font-medium tracking-normal text-oat-3">{unit}</span>
            </p>
          </div>

          {breakeven !== null ? (
            <div className="text-right">
              <span className="block text-[0.6875rem] font-semibold uppercase tracking-wider text-oat-3">Breakeven</span>
              <span className="num mt-1 block text-sm font-semibold text-oat">
                {price(breakeven)} <span className="font-normal text-oat-3">{unit}</span>
              </span>
            </div>
          ) : null}
        </div>
      </div>

      {quote.isError ? (
        <div className="mt-3.5">
          <Notice tone="error">{quote.error.message}</Notice>
        </div>
      ) : null}

      {/* Single Recessed Canvas Panel: Interactive P&L Curve + Custom Slider */}
      <PayoffSimulator
        slot={slot}
        spotPrice={pool.spotPrice}
        quoteSymbol={unit}
        baseSymbol={pool.base.symbol}
        premium={premiumNum ?? 0}
        movePct={movePct}
        onMovePct={setMovePct}
      />

      {/* Duration selector */}
      <div className="mt-4">
        <div className="mb-1.5 flex items-baseline justify-between">
          <span className="text-[0.6875rem] font-semibold uppercase tracking-wider text-oat-3">Expiry Duration</span>
          <span className="num text-xs text-oat-2">{tenor(duration)}</span>
        </div>
        <Segmented
          label="Duration"
          value={duration}
          onChange={onDuration}
          options={durationsFor(pool).map((seconds) => ({ value: seconds, label: SHORT_TENOR[seconds] ?? tenor(seconds) }))}
        />
      </div>

      {/* Payout currency selector for Calls */}
      {isCall ? (
        <div className="mt-3.5">
          <span className="mb-1.5 block text-[0.6875rem] font-semibold uppercase tracking-wider text-oat-3">
            Payout Currency (if ITM)
          </span>
          <Segmented
            label="Payout token"
            value={payoutInQuote ? 'quote' : 'base'}
            onChange={(value) => setPayoutInQuote(value === 'quote')}
            options={[
              { value: 'quote', label: `${pool.quote.symbol} (quote)` },
              { value: 'base', label: `${pool.base.symbol} (base)` },
            ]}
          />
        </div>
      ) : null}

      {/* Clean Hairline Details Accordion (no extra box border) */}
      <details className="mt-4 border-t border-white/[0.06] pt-3 text-xs text-oat-3">
        <summary className="flex items-center justify-between font-medium text-oat-2 transition-colors hover:text-oat">
          <span>Collateral &amp; fee split</span>
          <span className="num text-oat-3">
            {slot.collateral ? `${size(slot.collateral.amount, slot.collateral.token)} ${slot.collateral.token.symbol}` : ''} ▾
          </span>
        </summary>
        <dl className="mt-2.5 space-y-1.5">
          <div className="flex justify-between">
            <dt>Locked collateral</dt>
            <dd className="num text-oat-2">
              {slot.collateral ? `${size(slot.collateral.amount, slot.collateral.token)} ${slot.collateral.token.symbol}` : 'n/a'}
            </dd>
          </div>
          <div className="flex justify-between">
            <dt>Max cost (1% slippage cap)</dt>
            <dd className="num text-oat-2">{q ? `${exact(q.maxPremiumQuote)} ${unit}` : 'n/a'}</dd>
          </div>
          {q ? (
            <>
              <div className="flex justify-between">
                <dt>LP yield share (94%)</dt>
                <dd className="num text-oat-2">{exact(q.premium.lpShare94)} {unit}</dd>
              </div>
              <div className="flex justify-between">
                <dt>Protocol (4%) + Keeper (2%)</dt>
                <dd className="num text-oat-2">
                  {exact(String(BigInt(q.premium.protocolFee4) + BigInt(q.premium.keeperBounty2)))} {unit}
                </dd>
              </div>
            </>
          ) : null}
        </dl>
      </details>

      {blocked ? (
        <div className="mt-3.5 space-y-2">
          <Notice tone={wallet.problem ? 'info' : 'warn'}>{blocked}</Notice>
          {short && onOpenTestnet ? (
            <Button className="w-full" onClick={onOpenTestnet}>
              Open Testnet Faucet to Mint {unit}
            </Button>
          ) : null}
        </div>
      ) : null}

      {/* Hardware-Style Primary CTA */}
      <button
        type="button"
        disabled={!q || !account || blocked !== null || busy}
        onClick={buy}
        className="group mt-4 flex h-12 w-full items-center justify-between rounded-xl bg-oat pr-2 pl-4 text-sm font-semibold text-[#181122] shadow-[0_0_24px_-6px_rgba(244,242,238,0.32)] transition-all duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] hover:bg-white active:scale-[0.985] disabled:cursor-not-allowed disabled:border disabled:border-white/[0.08] disabled:bg-white/[0.04] disabled:text-oat-2/75 disabled:shadow-none disabled:active:scale-100"
      >
        <span>
          {busy
            ? 'Confirming transaction…'
            : premiumText
              ? `Buy ${kindName(slot.optionType)} · ${premiumText} ${unit}`
              : 'Loading quote…'}
        </span>
        <span
          aria-hidden
          className="flex size-8 items-center justify-center rounded-lg bg-[#181122]/10 text-base transition-transform duration-200 group-hover:translate-x-0.5 group-disabled:bg-white/[0.06]"
        >
          →
        </span>
      </button>
    </div>
  );
}

/** SVG Payoff Curve with split Profit (Emerald) vs Loss (Muted Slate) clipping + custom slider. */
function PayoffSimulator({
  slot,
  spotPrice,
  quoteSymbol,
  baseSymbol,
  premium,
  movePct,
  onMovePct,
}: {
  slot: Slot;
  spotPrice: number;
  quoteSymbol: string;
  baseSymbol: string;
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

  const cursorX = chart.xOf(Math.min(Math.max(movePct, MIN_PCT), MAX_PCT));
  const cursorY = chart.yOf(netProfit);
  const clipAbove = `${uid}-above`;
  const clipBelow = `${uid}-below`;
  const gradFill = `${uid}-grad`;

  return (
    <div className="mt-4 rounded-xl border border-white/[0.06] bg-canvas/75 p-3.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[0.6875rem] font-semibold uppercase tracking-wider text-oat-3">P&amp;L Simulator at Expiry</span>
        {multiple >= 1.1 ? (
          <span className="num rounded-full bg-itm/15 px-2 py-0.5 text-[0.6875rem] font-bold text-itm">
            {multiple.toFixed(1)}x return
          </span>
        ) : (
          <span className="text-[0.6875rem] text-oat-3">Max loss capped</span>
        )}
      </div>

      <svg viewBox={`0 0 ${chart.W} ${chart.H}`} className="mt-2 h-[68px] w-full overflow-visible" aria-hidden>
        <defs>
          <clipPath id={clipAbove}>
            <rect x={0} y={0} width={chart.W} height={Math.max(0, chart.zeroY)} />
          </clipPath>
          <clipPath id={clipBelow}>
            <rect x={0} y={chart.zeroY} width={chart.W} height={Math.max(0, chart.H - chart.zeroY + 4)} />
          </clipPath>
          <linearGradient id={gradFill} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#34d399" stopOpacity="0.24" />
            <stop offset="100%" stopColor="#34d399" stopOpacity="0.0" />
          </linearGradient>
        </defs>

        {/* Zero breakeven dashed baseline */}
        <line
          x1={0}
          y1={chart.zeroY}
          x2={chart.W}
          y2={chart.zeroY}
          stroke="rgba(255,255,255,0.1)"
          strokeDasharray="3 3"
          strokeWidth={1}
        />

        {/* Spot vertical marker + micro label */}
        <line x1={chart.spotX} y1={12} x2={chart.spotX} y2={chart.H - 4} stroke="rgba(255,255,255,0.14)" strokeWidth={1} />
        <text x={chart.spotX} y={9} textAnchor="middle" fill="rgba(173,181,198,0.65)" fontSize="8" fontFamily="var(--font-terminal-sans)">
          Spot
        </text>

        {/* Strike vertical marker */}
        {chart.strikeX !== null && Math.abs(chart.strikeX - chart.spotX) > 22 ? (
          <>
            <line
              x1={chart.strikeX}
              y1={12}
              x2={chart.strikeX}
              y2={chart.H - 4}
              stroke="rgba(182,149,219,0.35)"
              strokeDasharray="2 2"
              strokeWidth={1}
            />
            <text
              x={chart.strikeX}
              y={9}
              textAnchor="middle"
              fill="rgba(197,169,232,0.8)"
              fontSize="8"
              fontFamily="var(--font-terminal-sans)"
            >
              Strike
            </text>
          </>
        ) : null}

        {/* Shaded green profit zone (above breakeven only) */}
        <path d={chart.areaPath} fill={`url(#${gradFill})`} clipPath={`url(#${clipAbove})`} />

        {/* Muted slate loss segment (below breakeven) */}
        <path
          d={chart.path}
          fill="none"
          stroke="#64748b"
          strokeWidth={1.75}
          strokeLinecap="round"
          strokeLinejoin="round"
          clipPath={`url(#${clipBelow})`}
        />

        {/* Vivid emerald profit segment (above breakeven) */}
        <path
          d={chart.path}
          fill="none"
          stroke="#34d399"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          clipPath={`url(#${clipAbove})`}
        />

        {/* Interactive target dot */}
        <circle
          cx={cursorX}
          cy={cursorY}
          r={4.5}
          fill={profitable ? '#34d399' : '#94a3b8'}
          stroke="#08090d"
          strokeWidth={1.75}
        />
      </svg>

      {/* Custom styled sleek slider */}
      <div className="mt-1.5">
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

      {/* Simulated Outcome Readout */}
      <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-white/[0.06] pt-2 text-xs">
        <div>
          <span className="text-oat-3">At </span>
          <span className="num font-semibold text-oat">{price(targetPrice, 0)}</span>
          <span className={cx('num ml-1 text-[0.6875rem]', movePct >= 0 ? 'text-itm' : 'text-clamped')}>
            ({movePct >= 0 ? `+${movePct}%` : `−${Math.abs(movePct)}%`})
          </span>
        </div>
        <div className="text-right">
          <span className="text-oat-3">Net P&amp;L </span>
          <span className={cx('num font-semibold', profitable ? 'text-itm' : 'text-oat-2')}>
            {netProfit >= 0 ? `+${price(netProfit)}` : `−${price(Math.abs(netProfit))}`} {quoteSymbol}
          </span>
        </div>
      </div>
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
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Badge tone={isCall ? 'call' : 'put'}>{isCall ? '↑ CALL' : '↓ PUT'}</Badge>
          <span className="num text-sm font-semibold text-oat">Option #{option.id}</span>
        </div>
        <Badge tone={inTheMoney ? 'itm' : settleable ? 'clamped' : 'neutral'}>
          {inTheMoney ? 'In the money' : settleable ? 'Ready to settle' : 'Out of the money'}
        </Badge>
      </div>

      {/* Countdown + Progress Bar */}
      <div className="mt-3.5 rounded-xl border border-white/[0.06] bg-canvas/75 p-4">
        <div className="flex items-center justify-between">
          <span className="text-[0.6875rem] font-semibold uppercase tracking-wider text-oat-3">
            {left > 0 ? 'Time Remaining' : 'Status'}
          </span>
          {isBuyer ? <Badge tone="oat">Your Option</Badge> : <span className="num text-xs text-oat-3">Slot #{slot.id}</span>}
        </div>
        <p
          className={cx('num mt-2 text-[2.125rem] leading-none font-semibold tracking-[-0.03em]', settleable ? 'text-clamped' : 'text-oat')}
          role="timer"
        >
          {countdown(left)}
        </p>

        <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.06]" aria-hidden>
          <div
            className={cx('h-full rounded-full transition-all duration-500', inTheMoney ? 'bg-itm' : 'bg-clamped')}
            style={{ width: `${100 - progressPct}%` }}
          />
        </div>

        <p className="mt-2.5 text-xs text-oat-2">
          {left > 0
            ? 'Use "Shock spot" in the Strike Map to test ITM payoff live.'
            : settleable
              ? 'Expired! Settle now to distribute payout and earn the keeper bounty.'
              : 'Expired. Waiting for next block…'}
        </p>
      </div>

      <dl className="mt-3.5">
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

      <Button variant="primary" className="mt-4" disabled={!settleable || wallet.problem !== null || busy} onClick={settle}>
        {settleable ? `Settle Option #${option.id}` : `Settle available in ${countdown(left)}`}
      </Button>

      <div className="mt-2.5 flex items-center justify-between text-xs text-oat-3">
        <span>
          Keeper bounty:{' '}
          <span className="num text-oat-2">
            {precise(option.keeperBounty, pool.quote.decimals)} {pool.quote.symbol}
          </span>
        </span>
        {nextAvailable && onSelectSlot ? (
          <button
            type="button"
            onClick={() => onSelectSlot(nextAvailable.id)}
            className="font-medium text-[#d7c6ec] hover:text-oat"
          >
            Browse open strikes →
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
  const token = last?.collateral.token;
  return (
    <div className="py-1">
      <div className="flex items-center gap-2">
        <span className="num text-sm font-semibold text-oat">Slot #{slot.id}</span>
        <Badge tone="neutral">Closed</Badge>
      </div>
      {last && last.status === 'SETTLED_ITM' ? (
        <>
          <p className="mt-2.5 text-xs leading-5 text-oat-2">
            Option #{last.id} expired <span className="text-itm">in the money</span> and settled. The buyer was paid from collateral; the remainder is claimable by the LP.
          </p>
          <dl className="mt-3">
            <Row label="Strike">
              <Amount value={price(last.strikePrice)} unit={pool.quote.symbol} />
            </Row>
            {settled && token ? (
              <>
                <Row label="Buyer received">
                  <Amount value={size(String(settled.args.buyerPayoff), token)} unit={token.symbol} />
                </Row>
                <Row label="Released to LP">
                  <Amount value={size(String(settled.args.lpReturn), token)} unit={token.symbol} />
                </Row>
              </>
            ) : null}
          </dl>
        </>
      ) : (
        <p className="mt-2.5 text-xs leading-5 text-oat-2">Its LP withdrew this slot. Pick another strike above or deposit a new slot.</p>
      )}
    </div>
  );
}

function Withdraw({ slot, snapshot, wallet }: { slot: Slot; snapshot: Snapshot; wallet: Wallet }) {
  const { run, busy } = useTx();
  return (
    <details className="mt-3.5 border-t border-white/[0.06] pt-3 text-xs">
      <summary className="flex items-center justify-between font-medium text-oat-2 transition-colors hover:text-oat">
        <span>Manage your LP slot #{slot.id}</span>
        <span className="text-oat-3">Owner ▾</span>
      </summary>
      <p className="mt-2 leading-5 text-oat-3">
        Withdrawing returns this slot&apos;s collateral and any accrued swap fees directly to your wallet.
      </p>
      <Button
        className="mt-3 w-full"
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
        Withdraw Slot #{slot.id}
      </Button>
    </details>
  );
}
