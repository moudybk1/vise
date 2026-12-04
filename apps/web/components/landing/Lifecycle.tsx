'use client';

import { useState } from 'react';

// One range followed through its life. The chart is a drawing, and says so; the amounts are a
// 24 hour Call as the hook quoted it on a test pool, and the payoff is the contract's formula:
// collateral x (1 - strike / TWAP) = 1.00 x (1 - 3,100 / 3,350) = 0.0746 mWETH.

const BINS = 56;
const FROM = 2800;
const STEP = 10;
const SLOT_BINS = [29, 30]; // 3,090 to 3,110, strike 3,100
const at = (price: number) => ((price - FROM) / (BINS * STEP)) * 100;
/** Ordinary pool liquidity, densest around 3,000. Heights in percent of the plot. */
const amm = (bin: number) => (24 + 22 * Math.exp(-(((bin - 20) / 11) ** 2))).toFixed(2);

type Ledger = [inPool: string, held: string, buyer: string, lp: string];
type Stop = {
  step: string;
  label: string;
  title: string;
  body: string;
  price: number;
  priceLabel: string;
  range: 'curve' | 'clamped' | 'itm';
  ledger: Ledger;
};

const STOPS: Stop[] = [
  {
    step: '01',
    label: 'Out of range',
    title: 'The range sits above the price and earns nothing.',
    body: 'An LP holds 1.00 mWETH between 3,090 and 3,110. Spot is 3,000, so no swap reaches the range and it collects no fees. It is deposited through the hook as a slot.',
    price: 3000,
    priceLabel: 'spot',
    range: 'curve',
    ledger: ['1.00 mWETH', '0.00 mWETH', '0.00 mUSDC', '0.00 mUSDC'],
  },
  {
    step: '02',
    label: 'Option bought',
    title: 'A buyer pays 3.66 mUSDC. The range leaves the curve.',
    body: 'That buys 24 hours of Call cover at a strike of 3,100. The hook removes the range from the pool and holds it as ERC-6909 claims. Of the premium, 3.44 mUSDC goes to the LP, 0.15 to the protocol and 0.07 to whoever settles.',
    price: 3000,
    priceLabel: 'spot',
    range: 'clamped',
    ledger: ['0.00 mWETH', '1.00 mWETH', '0.00 mUSDC', '3.44 mUSDC'],
  },
  {
    step: '03a',
    label: 'Expires below strike',
    title: 'Nothing is owed. The range goes back to work.',
    body: 'At expiry the hook’s time-weighted price is 3,040, under the strike. Anyone can settle. The buyer receives nothing, the full 1.00 mWETH returns to the curve, and the LP keeps the premium.',
    price: 3040,
    priceLabel: 'TWAP at expiry',
    range: 'curve',
    ledger: ['1.00 mWETH', '0.00 mWETH', '0.00 mUSDC', '3.44 mUSDC'],
  },
  {
    step: '03b',
    label: 'Expires above strike',
    title: 'The buyer is paid out of the range itself.',
    body: 'At expiry the time-weighted price is 3,350. The buyer is owed 0.0746 mWETH, which the hook sells for mUSDC through the pool. The LP claims the other 0.9254 mWETH, worth 3,100 mUSDC at that price, and keeps the premium.',
    price: 3350,
    priceLabel: 'TWAP at expiry',
    range: 'itm',
    ledger: ['0.00 mWETH', '0.9254 mWETH', '0.0746 mWETH', '3.44 mUSDC'],
  },
];

const LEDGER_LABELS = ['In the pool', 'Held by the hook', 'Paid to the buyer', 'Earned by the LP'];
const RANGE_STYLE = {
  curve: 'border-oat bg-tick',
  clamped: '-translate-y-6 border-clamped bg-clamped',
  itm: '-translate-y-6 border-itm bg-itm',
};

export function Lifecycle() {
  const [index, setIndex] = useState(0);
  const stop = STOPS[index]!;
  const mark = at(stop.price);

  return (
    <div className="grid gap-x-16 gap-y-14 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <figure className="lg:sticky lg:top-10 lg:self-start">
        <div className="relative" role="img" aria-label={`A drawing of pool liquidity by price. ${stop.label}: ${stop.title}`}>
          <div className="flex h-56 items-end border-b border-line pt-8 sm:h-72 sm:gap-px">
            {Array.from({ length: BINS }, (_, bin) => (
              <span key={bin} className="flex h-full min-w-0 flex-1 flex-col justify-end">
                {SLOT_BINS.includes(bin) ? (
                  <span className={`h-[30%] w-full border-t-2 transition-[translate,background-color,border-color] duration-600 ease-out-expo ${RANGE_STYLE[stop.range]}`} />
                ) : null}
                <span className="w-full bg-tick/55" style={{ height: `${amm(bin)}%` }} />
              </span>
            ))}
          </div>
          <div
            aria-hidden
            className="pointer-events-none absolute inset-y-0 transition-[left] duration-700 ease-out-expo"
            style={{ left: `${mark}%` }}
          >
            <span className="absolute inset-y-0 border-l border-dashed border-oat/70" />
            <span className={`num absolute top-0 text-[0.8125rem] whitespace-nowrap text-oat ${mark > 70 ? 'right-2' : 'left-2'}`}>
              {stop.price.toLocaleString('en-US')} <span className="text-oat-3">{stop.priceLabel}</span>
            </span>
          </div>
        </div>
        <div aria-hidden className="num relative mt-2 h-5 text-xs text-oat-3">
          <span className="absolute left-0">2,800</span>
          <span className="absolute -translate-x-1/2 text-oat-2" style={{ left: `${at(3100)}%` }}>
            strike 3,100
          </span>
          <span className="absolute right-0">3,360</span>
        </div>

        <div className="mt-4 flex items-center justify-between gap-4 border-y border-line py-3">
          <p className="flex min-w-0 items-baseline gap-3 text-[0.9375rem] text-oat" aria-live="polite">
            <span className="num text-iris-2">{stop.step}</span>
            <span className="truncate">{stop.label}</span>
          </p>
          <button
            type="button"
            onClick={() => setIndex((index + 1) % STOPS.length)}
            className="h-9 shrink-0 rounded-full border border-oat-3 px-4 text-[0.8125rem] font-medium text-oat transition-colors duration-200 hover:border-oat hover:bg-raised active:translate-y-px"
          >
            {index === STOPS.length - 1 ? 'Start again' : 'Next step'}
          </button>
        </div>

        <ul className="mt-5 flex flex-wrap gap-x-5 gap-y-1 text-[0.8125rem] text-oat-2">
          {[
            ['bg-tick/55', 'Pool liquidity'],
            ['border-t-2 border-oat bg-tick', 'The range, in the pool'],
            ['bg-clamped', 'Held for an option'],
            ['bg-itm', 'In the money'],
          ].map(([swatch, text]) => (
            <li key={text} className="flex items-center gap-2">
              <span aria-hidden className={`size-2.5 ${swatch}`} />
              {text}
            </li>
          ))}
        </ul>

        <dl className="mt-7 border-b border-line">
          {LEDGER_LABELS.map((label, row) => (
            <div key={label} className="flex items-baseline justify-between gap-6 border-t border-line py-2.5">
              <dt className="text-[0.9375rem] text-oat-2">{label}</dt>
              <dd className="num text-[0.9375rem] text-oat">{stop.ledger[row]}</dd>
            </div>
          ))}
        </dl>
        <figcaption className="mt-4 max-w-[56ch] text-[0.8125rem] leading-5 text-oat-3">
          A drawing, not live data. The premium is the hook’s own quote for 24 hours on a test pool; the payoff follows the contract’s
          settlement formula. The terminal shows the real pool.
        </figcaption>
      </figure>

      <ol className="grid content-start gap-x-8 gap-y-10 sm:grid-cols-2">
        {STOPS.map((candidate, position) => {
          const active = position === index;
          return (
            <li key={candidate.step}>
              <button
                type="button"
                aria-pressed={active}
                onClick={() => setIndex(position)}
                className={`group block w-full border-t pt-4 text-left transition-colors duration-200 ${active ? 'border-iris-2' : 'border-line hover:border-oat-3'}`}
              >
                <span className={`num block text-[0.9375rem] transition-colors duration-200 ${active ? 'text-iris-2' : 'text-oat-3'}`}>{candidate.step}</span>
                <span className={`mt-5 block text-[1.0625rem] leading-6 font-medium transition-colors duration-200 ${active ? 'text-oat' : 'text-oat-2 group-hover:text-oat'}`}>
                  {candidate.title}
                </span>
                <span className={`mt-3 block text-[0.9375rem] leading-6 transition-colors duration-200 ${active ? 'text-oat-2' : 'text-oat-3'}`}>
                  {candidate.body}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
