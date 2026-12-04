'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Segmented } from '@/components/terminal/ui';
import { LiveLine } from './LiveLine';

const STATES = { pool: 'In the pool', reserved: 'Held for an option' } as const;
type State = keyof typeof STATES;

// The brand kit's own outlines: the circle's two halves, and the band.
const HALVES =
  'M0.02 207.25C1.25 113.23 64.82 31.49 155.65 7.16C246.47 -17.18 342.4 21.82 390.48 102.63L0.02 207.25ZM419.92 215.87C417.32 308.7 354.06 388.81 264.35 412.85C174.65 436.88 79.8 399.14 31.14 320.04L419.92 215.87Z';
const BAND = 'M62.04 203.06 458.31 96.88C472.74 124.76 480.74 155.51 481.72 186.89L86.77 292.71C71.93 265.05 63.48 234.42 62.04 203.06Z';

/**
 * The supplied symbol as the page's light source. Slid aside, the band is reserved for an option
 * and lit; back inside the circle it is ordinary pool liquidity and the light goes out.
 */
export function Hero() {
  const [state, setState] = useState<State>('reserved');
  const lit = state === 'reserved';
  const fade = `transition-opacity duration-700 ease-out-expo ${lit ? 'opacity-100' : 'opacity-0'}`;

  return (
    <section className="relative overflow-hidden">
      <div
        aria-hidden
        className={`light-enter pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_56%_46%_at_50%_46%,rgba(149,119,184,0.2),transparent_100%)] ${fade}`}
      />
      <div className="relative mx-auto flex min-h-[calc(100dvh-4rem)] max-w-[90rem] flex-col items-center px-5 pt-1 text-center sm:pt-4 sm:px-8 lg:px-12">
        <div className="flex w-full flex-1 flex-col items-center justify-center">
          <svg
            viewBox="0 0 482 420"
            className="block w-[clamp(11rem,25vw,21.5rem)] shrink-0 overflow-visible sm:w-[clamp(14rem,min(32vw,36dvh),21.5rem)]"
            role="img"
            aria-label={`The Vise symbol. Its band is ${STATES[state].toLowerCase()}.`}
          >
            <defs>
              {/* Runs along the band's normal from the middle of its lower edge, so the core lies under the whole band. */}
              <linearGradient id="hero-beam" gradientUnits="userSpaceOnUse" x1="284.2" y1="239.8" x2="470.7" y2="935.3">
                <stop offset="0" stopColor="#d8caec" stopOpacity="0.7" />
                <stop offset="0.07" stopColor="#c4b0de" stopOpacity="0.5" />
                <stop offset="0.2" stopColor="#9577b8" stopOpacity="0.3" />
                <stop offset="0.45" stopColor="#9577b8" stopOpacity="0.12" />
                <stop offset="1" stopColor="#9577b8" stopOpacity="0" />
              </linearGradient>
              <linearGradient id="hero-band" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0" stopColor="#9577b8" />
                <stop offset="0.5" stopColor="#d8caec" />
                <stop offset="1" stopColor="#9577b8" />
              </linearGradient>
              <filter id="hero-blur-wide" x="-100%" y="-100%" width="300%" height="300%">
                <feGaussianBlur stdDeviation="26" />
              </filter>
              <filter id="hero-blur-far" x="-100%" y="-100%" width="300%" height="300%">
                <feGaussianBlur stdDeviation="70" />
              </filter>
              <filter id="hero-blur" x="-50%" y="-150%" width="200%" height="400%">
                <feGaussianBlur stdDeviation="16" />
              </filter>
            </defs>
            {/* The light the band throws down the page, behind the circle's lower half. */}
            <g className={`light-enter ${fade}`}>
              <polygon points="20,310 548,170 1180,960 -690,960" fill="url(#hero-beam)" filter="url(#hero-blur-far)" opacity="0.55" />
              <polygon points="86.77,292.71 481.72,186.89 820,960 -330,960" fill="url(#hero-beam)" filter="url(#hero-blur-wide)" />
            </g>
            <path d={HALVES} fill="#2f203a" fillRule="evenodd" />
            <g
              className="band-enter transition-transform duration-700 ease-out-expo"
              style={{ transform: lit ? 'none' : 'translate(-62px, 16.6px)' }}
            >
              <path d={BAND} fill="#9577b8" filter="url(#hero-blur)" className={`light-enter ${fade}`} />
              <path d={BAND} fill="#9577b8" />
              <path d={BAND} fill="url(#hero-band)" className={`light-enter ${fade}`} />
            </g>
          </svg>
          <Segmented
            label="State of the band"
            value={state}
            onChange={setState}
            options={(Object.keys(STATES) as State[]).map((value) => ({ value, label: STATES[value] }))}
            className="relative mt-5 sm:mt-7 [&>button]:flex-none [&>button]:px-4"
          />

          <h1 className="display relative mt-6 sm:mt-8 text-[clamp(2.25rem,4.3vw,3.875rem)] lg:mt-9">
            <span className="block text-iris-2">Options from idle liquidity.</span>
            <span className="block">One fixed premium, fully collateralized.</span>
          </h1>
          <p className="relative mt-5 max-w-[60ch] text-[1.0625rem] leading-7 text-balance text-oat-2">
            Vise turns out-of-range liquidity on Uniswap&nbsp;v4 into collateral for fixed-premium options.
          </p>
          <div className="relative mt-6 mb-7 flex flex-wrap sm:mt-8 sm:mb-12 items-center justify-center gap-x-7 gap-y-4">
            <Link
              href="/terminal"
              className="inline-flex h-12 items-center rounded-full bg-oat px-7 text-base font-medium whitespace-nowrap text-aubergine transition-colors duration-200 hover:bg-white active:translate-y-px"
            >
              Open the terminal
            </Link>
            <a
              href="#lifecycle"
              className="text-[0.9375rem] text-oat underline decoration-oat-3 transition-colors duration-200 hover:decoration-oat"
            >
              Follow one range through its life
            </a>
          </div>
        </div>

        <div className="relative mt-auto w-full border-t border-line py-3.5 text-left">
          <LiveLine />
        </div>
      </div>
    </section>
  );
}
