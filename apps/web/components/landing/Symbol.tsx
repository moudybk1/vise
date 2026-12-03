'use client';

import { useState } from 'react';

const STATES = {
  pool: { label: 'In the pool', caption: 'The range is ordinary Uniswap liquidity. Out of range, it earns nothing.' },
  reserved: { label: 'Reserved for an option', caption: 'The same range, set aside as collateral for one option.' },
} as const;
type State = keyof typeof STATES;

/**
 * The supplied symbol, with its band free to move: inside the circle the range is in the pool,
 * slid aside it is reserved for an option. The outlines are the brand kit's own paths.
 */
export function Symbol() {
  const [state, setState] = useState<State>('reserved');
  return (
    <figure className="mx-auto w-full max-w-[27.5rem] lg:max-w-[32.5rem]">
      <svg viewBox="0 0 482 420" className="block w-full overflow-visible" role="img" aria-label={`The Vise symbol. ${STATES[state].label}.`}>
        <path
          d="M0.02 207.25C1.25 113.23 64.82 31.49 155.65 7.16C246.47 -17.18 342.4 21.82 390.48 102.63L0.02 207.25ZM419.92 215.87C417.32 308.7 354.06 388.81 264.35 412.85C174.65 436.88 79.8 399.14 31.14 320.04L419.92 215.87Z"
          className="fill-aubergine"
          fillRule="evenodd"
        />
        <path
          d="M62.04 203.06 458.31 96.88C472.74 124.76 480.74 155.51 481.72 186.89L86.77 292.71C71.93 265.05 63.48 234.42 62.04 203.06Z"
          fillRule="evenodd"
          className="band-enter fill-iris transition-transform duration-700 ease-out-expo"
          style={{ transform: state === 'pool' ? 'translate(-62px, 16.6px)' : 'none' }}
        />
      </svg>
      <figcaption className="mt-8">
        <div role="radiogroup" aria-label="State of the range" className="flex gap-6 border-t border-rule pt-3">
          {(Object.keys(STATES) as State[]).map((key) => (
            <button
              key={key}
              type="button"
              role="radio"
              aria-checked={state === key}
              onClick={() => setState(key)}
              className={`label -mt-[13px] border-t pt-3 transition-colors duration-200 ${state === key ? 'border-aubergine text-aubergine' : 'border-transparent text-ink-2 hover:text-aubergine'}`}
            >
              {STATES[key].label}
            </button>
          ))}
        </div>
        <p className="mt-3 min-h-12 text-[0.9375rem] leading-6 text-ink-2" aria-live="polite">
          {STATES[state].caption}
        </p>
      </figcaption>
    </figure>
  );
}
