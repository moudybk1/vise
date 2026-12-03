'use client';

import type { HistogramBin, Pool, Slot } from '@vise-protocol/sdk';
import { useMemo, useState } from 'react';
import { price, rounded } from '@/lib/format';
import { cx } from './ui';

const STATUS_TEXT: Record<Slot['status'], string> = {
  AVAILABLE: 'available',
  IN_RANGE: 'in range',
  LOCKED: 'reserved for an option',
  CLOSED: 'closed',
};

/** What a slot is, in one line: "Slot 3 / Put 2,983.95 / 6,000.00 mUSDC". */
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
};

/**
 * Liquidity by price tick, one bar per tick spacing. Slate is liquidity on the curve (a Vise slot
 * carries an Oat cap), Amber is a
 * range an option has taken off the curve, Emerald is a clamped range that is in the money.
 */
export function Histogram({ pool, bins, slots, selectedSlotId, onSelect }: Props) {
  const [hovered, setHovered] = useState<number | null>(null);

  const view = useMemo(() => {
    const open = slots.filter((slot) => slot.status !== 'CLOSED');
    const columns = bins.map((bin) => {
      const covering = open.filter((slot) => slot.tickLower <= bin.tickLower && bin.tickUpper <= slot.tickUpper);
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
  }, [bins, slots, selectedSlotId, pool.spotPrice]);

  const { columns, max, spotAt } = view;
  const focus = hovered === null ? null : (columns[hovered] ?? null);
  const selected = slots.find((slot) => slot.id === selectedSlotId) ?? null;
  const axis = [0, 0.25, 0.5, 0.75, 1].map((at) => {
    const bin = bins[Math.min(bins.length - 1, Math.floor(at * bins.length))];
    return bin ? price(at === 1 ? bin.priceHigh : bin.priceLow, 0) : '';
  });
  const height = (value: number) => (max > 0 && value > 0 ? `${Math.max((value / max) * 100, 1.5)}%` : '0%');

  return (
    <section aria-labelledby="histogram-title" className="px-4 pt-5 pb-4 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <h2 id="histogram-title" className="label text-oat-2">
          Liquidity by price tick
        </h2>
        <ul className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-oat-2">
          <LegendItem className="bg-tick">Active AMM ticks</LegendItem>
          <LegendItem className="border-t-2 border-oat bg-tick">Open Vise slots</LegendItem>
          <LegendItem className="bg-clamped">Clamped ticks</LegendItem>
          <LegendItem className="bg-itm">In the money</LegendItem>
        </ul>
      </div>

      {max === 0 ? (
        <p className="mt-4 flex h-56 items-center justify-center border border-line text-[0.8125rem] text-oat-2">
          No liquidity within {price(((bins.at(-1)?.priceHigh ?? 0) / pool.spotPrice - 1) * 100, 0)}% of spot yet.
        </p>
      ) : (
        <div className="relative mt-4" onMouseLeave={() => setHovered(null)}>
          <div
            role="img"
            aria-label={`Liquidity from ${axis[0]} to ${axis[4]} ${pool.quote.symbol}. Spot is ${price(pool.spotPrice)}. ${slots.filter((slot) => slot.status === 'LOCKED').length} slot(s) reserved for options.`}
            className="relative flex h-56 items-end border-b border-line sm:gap-px"
          >
            {columns.map((column, index) => {
              const isSelected = column.slot !== null && column.slot.id === selectedSlotId;
              const bars = (
                <>
                  <span
                    className={cx('w-full transition-[height,background-color] duration-200', column.bin.itm ? 'bg-itm' : 'bg-clamped')}
                    style={{ height: height(column.clamped) }}
                  />
                  <span
                    className={cx('w-full bg-tick transition-[height] duration-200', column.vise > 0 && 'border-t-2 border-oat')}
                    style={{ height: height(column.vise) }}
                  />
                  <span className="w-full bg-tick transition-[height] duration-200" style={{ height: height(column.amm) }} />
                  {/* The selected slot is underlined on the baseline. */}
                  <span className={cx('h-[3px] w-full shrink-0 transition-colors duration-150', isSelected ? 'bg-oat' : 'bg-transparent')} />
                </>
              );
              const shared = cx(
                'flex h-full min-w-0 flex-1 flex-col justify-end transition-colors duration-150',
                hovered === index && 'bg-raised',
              );
              return column.slot ? (
                // The slot table is the keyboard path to the same selection.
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

          {spotAt !== null ? (
            <div aria-hidden className="pointer-events-none absolute inset-y-0" style={{ left: `${spotAt}%` }}>
              <span className="absolute inset-y-0 border-l border-dotted border-oat" />
              <span className={cx('num absolute top-0 whitespace-nowrap bg-canvas px-1.5 text-xs text-oat', spotAt > 78 ? 'right-1' : 'left-1')}>
                {price(pool.spotPrice)} <span className="text-oat-3">spot</span>
              </span>
            </div>
          ) : null}
        </div>
      )}

      <div aria-hidden className="num mt-1.5 flex justify-between text-xs text-oat-3">
        {axis.map((value, index) => (
          <span key={index}>{value}</span>
        ))}
      </div>

      <p className="num mt-3 min-h-5 text-xs text-oat-2">
        {focus ? (
          <>
            {price(focus.bin.priceLow)} to {price(focus.bin.priceHigh)} {pool.quote.symbol}
            <span className="text-oat-3"> / </span>
            {focus.slot ? `${describeSlot(focus.slot)} / ${STATUS_TEXT[focus.slot.status]}` : focus.amm > 0 ? 'AMM liquidity' : 'no liquidity'}
          </>
        ) : selected ? (
          <>
            Selected<span className="text-oat-3"> / </span>
            {describeSlot(selected)} / {STATUS_TEXT[selected.status]}
          </>
        ) : (
          <span className="text-oat-3">Pick a slot in the chart or the table to quote it.</span>
        )}
      </p>
    </section>
  );
}

function LegendItem({ className, children }: { className: string; children: React.ReactNode }) {
  return (
    <li className="flex items-center gap-2">
      <span aria-hidden className={cx('size-2.5', className)} />
      {children}
    </li>
  );
}
