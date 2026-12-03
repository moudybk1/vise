'use client';

import type { HistogramBin, Pool, Slot } from '@vise-protocol/sdk';
import { useMemo, useState } from 'react';
import { percent, price, rounded } from '@/lib/format';
import { cx } from './ui';

const STATUS_TEXT: Record<Slot['status'], string> = {
  AVAILABLE: 'Available',
  IN_RANGE: 'In range',
  LOCKED: 'Active option',
  CLOSED: 'Closed',
};

const SHOCKS = [-5, -2, 2, 5];

export function describeSlot(slot: Slot): string {
  const kind = slot.optionType === 'CALL' ? 'Call' : slot.optionType === 'PUT' ? 'Put' : 'strike';
  const collateral = slot.collateral
    ? ` / ${rounded(slot.collateral.amount, slot.collateral.token.decimals)} ${slot.collateral.token.symbol}`
    : '';
  return `Slot ${slot.id} / ${kind} ${price(slot.strikePrice)}${collateral}`;
}

type Props = {
  pool: Pool;
  bins: HistogramBin[];
  slots: Slot[];
  selectedSlotId: number | null;
  onSelect: (slotId: number) => void;
  quickShock?: {
    disabled: boolean;
    onShock: (percent: number) => void;
    error: string | null;
  };
};

export function Histogram({ pool, bins, slots, selectedSlotId, onSelect, quickShock }: Props) {
  const [hovered, setHovered] = useState<number | null>(null);

  const openSlots = useMemo(
    () => [...slots].filter((slot) => slot.status !== 'CLOSED').sort((a, b) => a.strikePrice - b.strikePrice),
    [slots],
  );

  const view = useMemo(() => {
    const columns = bins.map((bin) => {
      const covering = openSlots.filter((slot) => slot.tickLower <= bin.tickLower && bin.tickUpper <= slot.tickUpper);
      const slot = covering.find((candidate) => candidate.id === selectedSlotId) ?? covering[0] ?? null;
      const vise = Number(bin.vise);
      return { bin, slot, amm: Number(bin.active) - vise, vise, clamped: Number(bin.clamped) };
    });
    const max = Math.max(0, ...columns.map((column) => column.amm + column.vise + column.clamped));
    const spotIndex = bins.findIndex((bin) => bin.current);
    const spotBin = bins[spotIndex];
    const within = spotBin ? (pool.spotPrice - spotBin.priceLow) / (spotBin.priceHigh - spotBin.priceLow) : 0;
    const spotAt = spotBin ? ((spotIndex + Math.min(Math.max(within, 0), 1)) / bins.length) * 100 : null;
    return { columns, max, spotAt };
  }, [bins, openSlots, selectedSlotId, pool.spotPrice]);

  const { columns, max, spotAt } = view;
  const focus = hovered === null ? null : (columns[hovered] ?? null);
  const hoveredPct = hovered === null || bins.length === 0 ? 50 : ((hovered + 0.5) / bins.length) * 100;
  const axis = [0, 0.25, 0.5, 0.75, 1].map((at) => {
    const bin = bins[Math.min(bins.length - 1, Math.floor(at * bins.length))];
    return bin ? price(at === 1 ? bin.priceHigh : bin.priceLow, 0) : '';
  });
  const height = (value: number) => (max > 0 && value > 0 ? `${Math.max((value / max) * 100, 3)}%` : '0%');

  return (
    <section aria-labelledby="histogram-title" className="t-card p-5">
      {/* Market Pair Header + Pool Stats + Shock Spot */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/[0.06] pb-3.5">
        <div>
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h1 id="histogram-title" className="flex items-center gap-2 text-lg font-bold tracking-tight text-oat">
              <span aria-hidden className="size-2 rounded-full bg-itm" />
              <span>
                {pool.base.symbol}
                <span className="mx-1 font-normal text-oat-3">/</span>
                {pool.quote.symbol}
              </span>
            </h1>
            <span className="num text-base font-semibold text-itm">
              {price(pool.spotPrice)} <span className="text-xs font-normal text-oat-3">{pool.quote.symbol}</span>
            </span>
          </div>
          <p className="num mt-1 text-xs text-oat-3">
            TWAP ({pool.twapWindow}s) <span className="text-oat-2">{price(pool.twapPrice)}</span>
            <span className="mx-2 text-white/15">·</span>
            IV <span className="text-oat-2">{percent(pool.sigma * 100, 1)}</span>
            <span className="mx-2 text-white/15">·</span>
            Fee <span className="text-oat-2">{percent(pool.key.fee / 10_000)}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <ul className="hidden items-center gap-x-3 text-xs text-oat-3 sm:flex">
            <LegendItem className="bg-white/20">AMM</LegendItem>
            <LegendItem className="bg-[#b695db]">Open</LegendItem>
            <LegendItem className="bg-clamped">Active</LegendItem>
            <LegendItem className="bg-itm">ITM</LegendItem>
          </ul>

          {quickShock ? (
            <div className="flex items-center gap-1 rounded-lg border border-white/[0.07] bg-canvas/60 px-2 py-1">
              <span className="mr-1 text-[0.6875rem] font-medium text-oat-3">Shock spot</span>
              {SHOCKS.map((pct) => (
                <button
                  key={pct}
                  type="button"
                  disabled={quickShock.disabled}
                  onClick={() => quickShock.onShock(pct)}
                  className={cx(
                    'num rounded px-1.5 py-0.5 text-[0.6875rem] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40',
                    pct > 0 ? 'text-itm hover:bg-itm/15' : 'text-clamped hover:bg-clamped/15',
                  )}
                >
                  {pct > 0 ? `+${pct}%` : `−${Math.abs(pct)}%`}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      </div>
      {quickShock?.error ? <p className="mt-2 text-xs text-danger">{quickShock.error}</p> : null}

      {/* 4 Clean Strike Selection Cards */}
      {openSlots.length > 0 ? (
        <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4" role="group" aria-label="Select option strike">
          {openSlots.map((slot) => {
            const isSelected = slot.id === selectedSlotId;
            const isCall = slot.optionType === 'CALL';
            const isLocked = slot.status === 'LOCKED';
            return (
              <button
                key={slot.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => onSelect(slot.id)}
                className={cx(
                  'group relative flex flex-col justify-between rounded-xl border px-3.5 py-2.5 text-left transition-all duration-200 ease-[cubic-bezier(0.32,0.72,0,1)]',
                  isSelected
                    ? 'border-white/25 bg-raised shadow-[0_1px_0_rgba(255,255,255,0.08)_inset,0_8px_20px_-8px_rgba(0,0,0,0.6)]'
                    : 'border-white/[0.06] bg-white/[0.02] hover:border-white/[0.14] hover:bg-white/[0.04]',
                )}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span className={cx('text-[0.6875rem] font-bold tracking-wide', isCall ? 'text-itm' : 'text-clamped')}>
                    {isCall ? '↑ CALL' : '↓ PUT'}
                  </span>
                  <span
                    className={cx(
                      'rounded-full px-1.5 py-0.5 text-[0.625rem] font-medium leading-none',
                      isLocked ? 'bg-clamped/15 text-clamped' : 'bg-white/[0.06] text-oat-2',
                    )}
                  >
                    {isLocked ? 'Active' : 'Open'}
                  </span>
                </div>
                <div className="mt-1.5 flex items-baseline justify-between gap-1">
                  <span className="num text-[0.9375rem] font-semibold text-oat">{price(slot.strikePrice, 0)}</span>
                  {slot.otmPercent !== null ? (
                    <span className="num text-[0.6875rem] text-oat-3">
                      {isCall ? '+' : '−'}
                      {percent(Math.abs(slot.otmPercent), 1)}
                    </span>
                  ) : null}
                </div>
              </button>
            );
          })}
        </div>
      ) : null}

      {/* Calm, Anti-Moiré Liquidity Canvas (smooth continuous AMM bed + crisp slot towers) */}
      {max === 0 ? (
        <p className="mt-4 flex h-44 items-center justify-center rounded-xl border border-white/[0.06] bg-canvas/60 text-sm text-oat-2">
          No liquidity within {price(((bins.at(-1)?.priceHigh ?? 0) / pool.spotPrice - 1) * 100, 0)}% of spot yet.
        </p>
      ) : (
        <div
          className="relative mt-4 overflow-hidden rounded-xl border border-white/[0.06] bg-canvas/75 px-4 pt-9 pb-3"
          onMouseLeave={() => setHovered(null)}
        >
          {/* Subtle Directional Zone Tints */}
          {spotAt !== null ? (
            <div aria-hidden className="pointer-events-none absolute inset-0">
              <div
                className="absolute inset-y-0 left-0 bg-gradient-to-r from-clamped/[0.03] to-transparent"
                style={{ width: `${spotAt}%` }}
              />
              <div
                className="absolute inset-y-0 right-0 bg-gradient-to-l from-itm/[0.03] to-transparent"
                style={{ width: `${100 - spotAt}%` }}
              />
            </div>
          ) : null}

          {/* Clean Top Bar: Put Zone on left, Spot Pill centered on Spot line, Call Zone on right */}
          <div className="pointer-events-none absolute inset-x-4 top-2.5 flex items-center justify-between text-[0.6875rem] text-oat-3">
            <span>← Put zone</span>
            <span>Call zone →</span>
          </div>

          {spotAt !== null ? (
            <div
              aria-hidden
              className="pointer-events-none absolute top-2 z-10 -translate-x-1/2"
              style={{ left: `${Math.min(Math.max(spotAt, 18), 82)}%` }}
            >
              <span className="num rounded-full border border-white/[0.14] bg-surface px-2.5 py-0.5 text-[0.6875rem] font-semibold text-oat shadow-md">
                Spot {price(pool.spotPrice)}
              </span>
            </div>
          ) : null}

          {/* Hover Tooltip (only when hovering) */}
          {focus ? (
            <div
              aria-hidden
              className="pointer-events-none absolute top-9 z-20 -translate-x-1/2 rounded-lg border border-white/[0.12] bg-raised/95 px-2.5 py-1 text-[0.6875rem] whitespace-nowrap shadow-xl backdrop-blur-md"
              style={{ left: `${Math.min(Math.max(hoveredPct, 16), 84)}%` }}
            >
              {focus.slot ? (
                <div className="flex items-center gap-2">
                  <span className={cx('font-bold', focus.slot.optionType === 'CALL' ? 'text-itm' : 'text-clamped')}>
                    {focus.slot.optionType === 'CALL' ? '↑ CALL' : '↓ PUT'} #{focus.slot.id}
                  </span>
                  <span className="num text-oat">{price(focus.slot.strikePrice)}</span>
                  <span className="text-oat-3">· {STATUS_TEXT[focus.slot.status]}</span>
                </div>
              ) : (
                <span className="num text-oat-2">
                  {price(focus.bin.priceLow, 0)}–{price(focus.bin.priceHigh, 0)} {pool.quote.symbol}
                </span>
              )}
            </div>
          ) : null}

          <div className="relative">
            {/* Subtle horizontal reference lines */}
            <div aria-hidden className="pointer-events-none absolute inset-0 flex flex-col justify-between">
              <div className="border-t border-white/[0.035]" />
              <div className="border-t border-white/[0.035]" />
              <div />
            </div>

            {/* Smooth continuous AMM bed (zero gap between non-slot bins = zero barcode moiré!) */}
            <div
              role="img"
              aria-label={`Liquidity from ${axis[0]} to ${axis[4]} ${pool.quote.symbol}. Spot is ${price(pool.spotPrice)}.`}
              className="relative flex h-36 items-end border-b border-white/[0.09]"
            >
              {columns.map((column, index) => {
                const isSelected = column.slot !== null && column.slot.id === selectedSlotId;
                const isHovered = hovered === index;
                const bars = (
                  <>
                    {column.clamped > 0 ? (
                      <span
                        className={cx(
                          'mx-[0.5px] w-[calc(100%-1px)] rounded-t-[2px] transition-all duration-300',
                          column.bin.itm
                            ? 'bg-gradient-to-t from-itm/70 to-itm'
                            : 'bg-gradient-to-t from-clamped/70 to-clamped',
                        )}
                        style={{ height: height(column.clamped) }}
                      />
                    ) : null}
                    {column.vise > 0 ? (
                      <span
                        className={cx(
                          'mx-[0.5px] w-[calc(100%-1px)] rounded-t-[2px] transition-all duration-300',
                          isSelected
                            ? 'bg-gradient-to-t from-iris to-[#efe4fc]'
                            : 'bg-gradient-to-t from-iris/60 to-[#c5a9e8]',
                        )}
                        style={{ height: height(column.vise) }}
                      />
                    ) : null}
                    {column.amm > 0 ? (
                      <span
                        className={cx(
                          'w-full border-t transition-colors duration-150',
                          column.slot
                            ? 'border-white/20 bg-white/[0.11]'
                            : 'border-white/[0.1] bg-white/[0.055]',
                          isHovered && 'bg-white/[0.16]',
                        )}
                        style={{ height: height(column.amm) }}
                      />
                    ) : null}
                    <span
                      className={cx(
                        'h-[2px] w-full shrink-0 transition-colors duration-150',
                        isSelected ? 'bg-oat' : isHovered && column.slot ? 'bg-iris' : 'bg-transparent',
                      )}
                    />
                  </>
                );
                const shared = cx(
                  'flex h-full min-w-0 flex-1 flex-col justify-end transition-colors duration-150',
                  column.slot && 'cursor-pointer',
                  isHovered && 'bg-white/[0.03]',
                );
                return column.slot ? (
                  <button
                    key={column.bin.tickLower}
                    type="button"
                    tabIndex={-1}
                    aria-hidden
                    className={shared}
                    onMouseEnter={() => setHovered(index)}
                    onClick={() => onSelect(column.slot!.id)}
                  >
                    {bars}
                  </button>
                ) : (
                  <span key={column.bin.tickLower} aria-hidden className={shared} onMouseEnter={() => setHovered(index)}>
                    {bars}
                  </span>
                );
              })}
            </div>

            {/* Clean vertical dashed Spot line */}
            {spotAt !== null ? (
              <div aria-hidden className="pointer-events-none absolute inset-y-0" style={{ left: `${spotAt}%` }}>
                <span className="absolute inset-y-0 border-l border-dashed border-oat/55" />
              </div>
            ) : null}
          </div>

          <div aria-hidden className="num mt-2 flex justify-between text-[0.6875rem] text-oat-3">
            {axis.map((value, index) => (
              <span key={index}>{value}</span>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

function LegendItem({ className, children }: { className: string; children: React.ReactNode }) {
  return (
    <li className="flex items-center gap-1.5">
      <span aria-hidden className={cx('size-2 rounded-full', className)} />
      {children}
    </li>
  );
}
