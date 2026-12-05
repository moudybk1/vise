'use client';

import type { HistogramBin, Pool, Slot } from '@vise-protocol/sdk';
import { useMemo, useState } from 'react';
import { price, rounded } from '@/lib/format';
import { cx } from './ui';

const STATUS_TEXT: Record<Slot['status'], string> = {
  AVAILABLE: 'Available',
  IN_RANGE: 'In range',
  LOCKED: 'Active option',
  CLOSED: 'Closed',
};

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

export function Histogram({ pool, bins, slots, selectedSlotId, onSelect }: Props) {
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
    // Pool liquidity is context, so it never fills more than half the height: alone in view, a full
    // height band reads as an empty box.
    const ammMax = Math.max(0, ...columns.map((column) => column.amm));
    const max = Math.max(ammMax * 2, ...columns.map((column) => column.amm + column.vise + column.clamped));
    const spotIndex = bins.findIndex((bin) => bin.current);
    const spotBin = bins[spotIndex];
    const within = spotBin ? (pool.spotPrice - spotBin.priceLow) / (spotBin.priceHigh - spotBin.priceLow) : 0;
    const spotAt = spotBin ? ((spotIndex + Math.min(Math.max(within, 0), 1)) / bins.length) * 100 : null;
    return { columns, max, spotAt };
  }, [bins, openSlots, selectedSlotId, pool.spotPrice]);

  const { columns, max, spotAt } = view;
  // The selected slot's label goes on its outer edge: the first bin left of spot, the last bin right of it.
  const selected = columns.flatMap((column, index) => (column.slot !== null && column.slot.id === selectedSlotId ? [index] : []));
  const label = selected.length
    ? (() => {
        const left = spotAt === null || ((selected.at(-1)! + 1) / columns.length) * 100 <= spotAt;
        return { left, index: left ? selected[0]! : selected.at(-1)! };
      })()
    : null;
  const focus = hovered === null ? null : (columns[hovered] ?? null);
  const hoveredPct = hovered === null || bins.length === 0 ? 50 : ((hovered + 0.5) / bins.length) * 100;
  const axis = [0, 0.25, 0.5, 0.75, 1].map((at) => {
    const bin = bins[Math.min(bins.length - 1, Math.floor(at * bins.length))];
    return bin ? price(at === 1 ? bin.priceHigh : bin.priceLow, 0) : '';
  });
  const height = (value: number) => (max > 0 && value > 0 ? `${Math.max((value / max) * 100, 3)}%` : '0%');

  const kindOf = (slot: Slot) => (slot.optionType === 'CALL' ? 'Call' : slot.optionType === 'PUT' ? 'Put' : 'Slot');

  return (
    <section aria-labelledby="histogram-title">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
        <h2 id="histogram-title" className="text-[0.9375rem] font-medium text-oat">
          Liquidity by price
        </h2>
        <ul className="flex flex-wrap gap-x-5 gap-y-1 text-[0.8125rem] text-oat-2">
          <LegendItem className="bg-tick/40">Pool</LegendItem>
          <LegendItem className="bg-oat">Open slot</LegendItem>
          <LegendItem className="bg-clamped">Option live</LegendItem>
          <LegendItem className="bg-itm">In the money</LegendItem>
        </ul>
      </div>

      {max === 0 ? (
        <p className="mt-5 flex h-44 items-center justify-center border-y border-line text-oat-2">
          No liquidity within {price(((bins.at(-1)?.priceHigh ?? 0) / pool.spotPrice - 1) * 100, 0)}% of spot yet.
        </p>
      ) : (
        <div className="relative mt-5 pt-9" onMouseLeave={() => setHovered(null)}>
          <div aria-hidden className="label pointer-events-none absolute inset-x-0 top-0 hidden justify-between text-oat-3 sm:flex">
            <span>Puts below spot</span>
            <span>Calls above spot</span>
          </div>

          {spotAt !== null ? (
            <span
              aria-hidden
              className="num pointer-events-none absolute top-0 z-10 -translate-x-1/2 bg-canvas px-2 text-[0.8125rem] whitespace-nowrap text-oat"
              style={{ left: `${Math.min(Math.max(spotAt, 22), 78)}%` }}
            >
              Spot {price(pool.spotPrice)}
            </span>
          ) : null}

          {focus ? (
            <div
              aria-hidden
              className="pointer-events-none absolute top-9 z-20 -translate-x-1/2 border border-line bg-raised px-2.5 py-1.5 text-[0.8125rem] whitespace-nowrap"
              style={{ left: `${Math.min(Math.max(hoveredPct, 16), 84)}%` }}
            >
              {focus.slot ? (
                <span className="num text-oat">
                  {kindOf(focus.slot)} {price(focus.slot.strikePrice)} <span className="text-oat-3">/ {STATUS_TEXT[focus.slot.status]}</span>
                </span>
              ) : (
                <span className="num text-oat-2">
                  {price(focus.bin.priceLow, 0)} to {price(focus.bin.priceHigh, 0)} {pool.quote.symbol}
                </span>
              )}
            </div>
          ) : null}

          <div className="relative">
            <div
              role="img"
              aria-label={`Liquidity from ${axis[0]} to ${axis[4]} ${pool.quote.symbol}. Spot is ${price(pool.spotPrice)}.`}
              className="relative flex h-48 items-end border-b border-line"
            >
              {columns.map((column, index) => {
                const isSelected = column.slot !== null && column.slot.id === selectedSlotId;
                const isHovered = hovered === index;
                const named = index === label?.index;
                const bars = (
                  <>
                    {named ? (
                      // Pinned beside the slot at the height of its top, on the side away from spot, so it never
                      // reads as a caption on spot or covers a bar.
                      <span
                        className={cx('absolute z-10 h-0 w-0', label.left ? 'left-0' : 'right-0')}
                        style={{ bottom: `max(calc(${height(column.amm + column.vise + column.clamped)} - 0.875rem), 0px)` }}
                      >
                        <span className={cx('num absolute bottom-0 bg-canvas px-1.5 text-xs leading-[0.875rem] whitespace-nowrap text-iris-2', label.left ? 'right-0' : 'left-0')}>
                          {kindOf(column.slot!)} {price(column.slot!.strikePrice)}
                        </span>
                      </span>
                    ) : null}
                    {column.clamped > 0 ? (
                      <span
                        className={cx('mx-px w-[calc(100%-2px)] transition-[height] duration-300', column.bin.itm ? 'bg-itm' : 'bg-clamped')}
                        style={{ height: height(column.clamped) }}
                      />
                    ) : null}
                    {column.vise > 0 ? (
                      <span
                        className={'mx-px w-[calc(100%-2px)] bg-oat transition-[height] duration-300'}
                        style={{ height: height(column.vise) }}
                      />
                    ) : null}
                    {column.amm > 0 ? (
                      <span
                        className={cx('w-full transition-colors duration-150', isHovered ? 'bg-tick/50' : column.slot ? 'bg-tick/35' : 'bg-tick/20')}
                        style={{ height: height(column.amm) }}
                      />
                    ) : null}
                  </>
                );
                const shared = 'relative flex h-full min-w-0 flex-1 flex-col justify-end';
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
                    {isSelected ? <span className="absolute inset-x-0 -bottom-[4px] h-[3px] bg-iris-2" /> : null}
                  </button>
                ) : (
                  <span key={column.bin.tickLower} aria-hidden className={shared} onMouseEnter={() => setHovered(index)}>
                    {bars}
                  </span>
                );
              })}
            </div>

            {spotAt !== null ? <span aria-hidden className="pointer-events-none absolute inset-y-0 border-l border-dashed border-oat/60" style={{ left: `${spotAt}%` }} /> : null}
          </div>

          <div aria-hidden className="num mt-2.5 flex justify-between text-xs text-oat-3">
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
    <li className="flex items-center gap-2">
      <span aria-hidden className={cx('size-2.5', className)} />
      {children}
    </li>
  );
}
