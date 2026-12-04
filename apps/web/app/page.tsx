import Link from 'next/link';
import { Hero } from '@/components/landing/Hero';
import { Lifecycle } from '@/components/landing/Lifecycle';
import { Logo } from '@/components/Logo';

const SHELL = 'mx-auto max-w-[90rem] px-5 sm:px-8 lg:px-12';
const SECTION = `${SHELL} py-20 lg:py-28`;
const LEAD = 'mt-5 max-w-[48ch] text-[1.0625rem] leading-7 text-oat-2';
const PILL = 'inline-flex items-center rounded-full bg-oat font-medium whitespace-nowrap text-aubergine transition-colors duration-200 hover:bg-white active:translate-y-px';

/** Two lines, the first one lit. */
function Heading({ lit, plain, className = '' }: { lit: string; plain: string; className?: string }) {
  return (
    <h2 className={`display text-[clamp(2rem,3.5vw,3.125rem)] ${className}`}>
      <span className="block text-iris-2">{lit}</span>
      <span className="block">{plain}</span>
    </h2>
  );
}

const DRAW = { fill: 'none', stroke: '#c4b0de', strokeWidth: 1, vectorEffect: 'non-scaling-stroke' as const };
const Fill = ({ id }: { id: string }) => (
  <defs>
    <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stopColor="#f5efe5" />
      <stop offset="1" stopColor="#9577b8" />
    </linearGradient>
  </defs>
);

// Who meets the range, in the order they meet it. Each drawing is the role's own diagram.
const ROLES: { title: string; text: string[]; drawing: React.ReactNode }[] = [
  {
    title: 'Liquidity providers',
    text: [
      'Deposit a range above or below the price. Out of range it collects no swap fees; as a slot it can back one option at a time.',
      '94% of every premium is credited to you, and the range goes back to work when the option settles.',
    ],
    drawing: (
      <svg viewBox="0 0 200 140" className="h-36 w-auto" aria-hidden>
        <Fill id="role-lp" />
        {[38, 54, 70, 80, 70, 54, 42].map((height, bar) => (
          <rect key={bar} x={12 + bar * 20} y={120 - height} width={14} height={height} {...DRAW} />
        ))}
        <rect x={152} y={86} width={14} height={34} {...DRAW} strokeDasharray="3 3" />
        <rect x={152} y={40} width={14} height={34} fill="url(#role-lp)" />
        <rect x={172} y={92} width={14} height={28} {...DRAW} />
        <line x1={4} y1={120.5} x2={196} y2={120.5} {...DRAW} />
      </svg>
    ),
  },
  {
    title: 'Option buyers',
    text: [
      'Pick a slot and an expiry, from two minutes to 24 hours on the test pool, and pay one premium in the quote token.',
      'The most you can lose is known before you sign. The collateral is already locked, so nothing is liquidated.',
    ],
    drawing: (
      <svg viewBox="0 0 200 140" className="h-36 w-auto" aria-hidden>
        <Fill id="role-buyer" />
        <polygon points="128,84 190,28 190,84" fill="url(#role-buyer)" />
        <line x1={10} y1={84} x2={190} y2={84} {...DRAW} strokeDasharray="3 3" />
        <line x1={110} y1={16} x2={110} y2={124} {...DRAW} strokeDasharray="3 3" />
        <polyline points="10,100 110,100 190,28" {...DRAW} />
        <rect x={10} y={16} width={180} height={108} {...DRAW} />
      </svg>
    ),
  },
  {
    title: 'Keepers',
    text: [
      'After expiry anyone can settle an option. The price is the hook’s own time-weighted average, not the last trade.',
      'Whoever settles collects 2% of the premium. Settlement, claims and withdrawals cannot be paused.',
    ],
    drawing: (
      <svg viewBox="0 0 200 140" className="h-36 w-auto" aria-hidden>
        <Fill id="role-keeper" />
        <path d="M100 70 L100 14 A56 56 0 1 1 51.5 42 Z" fill="url(#role-keeper)" />
        <circle cx={100} cy={70} r={56} {...DRAW} />
        {Array.from({ length: 12 }, (_, hour) => {
          const angle = (hour * Math.PI) / 6;
          return (
            <line
              key={hour}
              x1={100 + Math.sin(angle) * 62}
              y1={70 - Math.cos(angle) * 62}
              x2={100 + Math.sin(angle) * 68}
              y2={70 - Math.cos(angle) * 68}
              {...DRAW}
            />
          );
        })}
        <line x1={100} y1={70} x2={100} y2={14} {...DRAW} />
        <line x1={100} y1={70} x2={51.5} y2={42} {...DRAW} />
      </svg>
    ),
  },
];

// Every line here is a property of the deployed contract or a number measured in its test suite.
const TERMS: [term: string, text: string][] = [
  ['Premium', 'One payment, upfront, in the pool’s quote token. The hook prices it from its own volatility estimate when you buy, and it never changes afterwards.'],
  ['Split', '94% to the LP whose range backs the option, 4% to the protocol, 2% to whoever settles it.'],
  ['Collateral', 'The whole range, taken off the curve and held by the hook as ERC-6909 claims until settlement. The payoff cannot exceed it.'],
  ['Expiry', 'One fixed expiry per option. The pool sets the bounds; the test pool allows two minutes to 24 hours.'],
  ['Settlement', 'Anyone can settle after expiry. The price is the hook’s own time-weighted average: not the last trade, and not an outside oracle.'],
  ['Exits', 'Settlement, claims and withdrawals cannot be paused. The guardian can only stop new deposits and new purchases.'],
  ['Footprint', 'Two Uniswap v4 callbacks, afterInitialize and afterSwap. Measured cost: about 22,000 gas added to a swap.'],
  ['Status', 'A testnet build with mock tokens. The contracts have not been audited.'],
];

const RECORDS: [key: string, text: string][] = [
  ['vise.hookAddress', 'On the pool’s name: the hook contract.'],
  ['vise.poolId', 'On the pool’s name: the Uniswap v4 pool.'],
  ['agent.maxPremiumUsd', 'On the agent’s name: the most it may pay for one option.'],
  ['accounts.owned', 'On the agent’s name: the wallets allowed to sign for it.'],
  ['payment.preference', 'On the agent’s name: the token it wants to be paid in.'],
];

const TOOLS: [name: string, text: string][] = [
  ['vise_discover_hedges', 'Open slots for a Call or a Put, nearest strike first.'],
  ['vise_quote_option', 'The premium, its split, and the spending-cap check.'],
  ['vise_build_buy_tx', 'Unsigned approve and buy calldata, capped at a maximum premium.'],
  ['vise_check_settlement', 'Whether an option has expired, and what settling pays.'],
];

function Column({ title, rows, children }: { title: string; rows: [string, string][]; children?: React.ReactNode }) {
  return (
    <div className="border-t border-iris-2 pt-4">
      <h3 className="text-[1.0625rem] font-medium">{title}</h3>
      <dl className="mt-5 border-b border-line">
        {rows.map(([key, text]) => (
          <div key={key} className="border-t border-line py-3">
            <dt className="num text-[0.875rem] text-oat">{key}</dt>
            <dd className="mt-1 text-[0.9375rem] leading-6 text-oat-2">{text}</dd>
          </div>
        ))}
      </dl>
      {children}
    </div>
  );
}

export default function Home() {
  return (
    <div className="bg-canvas text-oat">
      <header className={`${SHELL} grid h-16 grid-cols-[1fr_auto_1fr] items-center gap-6`}>
        <nav aria-label="On this page" className="hidden items-center gap-7 text-sm text-oat-2 md:flex">
          <a className="transition-colors duration-200 hover:text-oat" href="#lifecycle">
            How it works
          </a>
          <a className="transition-colors duration-200 hover:text-oat" href="#agents">
            For agents
          </a>
          <a className="transition-colors duration-200 hover:text-oat" href="#terms">
            Terms
          </a>
        </nav>
        <Link href="/" aria-label="Vise" className="max-md:col-start-1 max-md:justify-self-start">
          <Logo tone="dark" width={104} />
        </Link>
        <Link
          href="/terminal"
          className="col-start-3 inline-flex h-10 items-center justify-self-end rounded-full border border-oat-3 px-5 text-sm font-medium whitespace-nowrap text-oat transition-colors duration-200 hover:border-oat hover:bg-raised active:translate-y-px"
        >
          Open the terminal
        </Link>
      </header>

      <main>
        <Hero />

        <section id="lifecycle" className="scroll-mt-8">
          <div className={SECTION}>
            <Heading lit="One range," plain="from idle to settled." />
            <p className={LEAD}>Follow 1.00 mWETH deposited above the price, and step through what the hook does with it.</p>
            <div className="mt-14 lg:mt-16">
              <Lifecycle />
            </div>
          </div>
        </section>

        <section className="border-y border-line bg-surface">
          <div className={SECTION}>
            <Heading lit="Three roles," plain="one range." />
            <p className={LEAD}>An LP writes the option, a buyer holds it, a keeper closes it.</p>
            <ul className="mt-14 grid gap-x-6 gap-y-14 lg:mt-16 lg:grid-cols-3">
              {ROLES.map((role) => (
                <li key={role.title} className="ticks px-7 pt-8 pb-8 sm:px-9 lg:pt-10 lg:pb-9">
                  <div className="flex h-44 items-center justify-center">{role.drawing}</div>
                  <h3 className="mt-8 text-[1.0625rem] font-medium">{role.title}</h3>
                  {role.text.map((paragraph) => (
                    <p key={paragraph} className="mt-3 text-[0.9375rem] leading-6 text-oat-2">
                      {paragraph}
                    </p>
                  ))}
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section id="agents" className="scroll-mt-8">
          <div className={`${SECTION} grid gap-x-16 gap-y-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]`}>
            <div>
              <Heading lit="Agents find" plain="the pool by name." />
              <p className={LEAD}>
                A pool publishes where it lives as ENS text records. An agent’s own name carries its spending cap, its wallets and the token
                it wants to be paid in. Every tool returns unsigned calldata, so keys stay with the agent.
              </p>
            </div>
            <div className="grid content-start gap-x-8 gap-y-12 sm:grid-cols-2">
              <Column title="ENS text records" rows={RECORDS} />
              <Column title="MCP tools" rows={TOOLS}>
                <p className="mt-4 text-[0.875rem] leading-6 text-oat-3">
                  Served over Streamable HTTP at <code className="num text-oat-2">/api/mcp</code>. The same quote is a plain{' '}
                  <code className="num text-oat-2">POST /api/v1/quote</code>.
                </p>
              </Column>
            </div>
          </div>
        </section>

        <section id="terms" className="on-paper relative scroll-mt-0 overflow-hidden bg-oat">
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_48rem_34rem_at_100%_62%,rgba(149,119,184,0.42),rgba(149,119,184,0)_70%)]"
          />
          <div className={`${SECTION} relative`}>
            <h2 className="display text-[clamp(2rem,3.5vw,3.125rem)]">
              <span className="block">Every term is fixed</span>
              <span className="block">before you sign.</span>
            </h2>
            <p className="mt-5 max-w-[40ch] text-[1.0625rem] leading-7 text-ink-2">
              There is no order book and no premium that streams. The cost is one number, and the collateral is already in the pool.
            </p>
            <div className="mt-14 grid gap-x-10 sm:grid-cols-2 lg:mt-16 lg:pl-[16.666%]">
              {[TERMS.slice(0, 4), TERMS.slice(4)].map((column, index) => (
                <dl key={index} className={`border-rule sm:border-b ${index === 1 ? 'border-b' : ''}`}>
                  {column.map(([term, text]) => (
                    <div key={term} className="border-t border-rule py-5">
                      <dt className="label text-ink-2">{term}</dt>
                      <dd className="mt-2 text-[1rem] leading-7">{text}</dd>
                    </div>
                  ))}
                </dl>
              ))}
            </div>
          </div>
        </section>
      </main>

      <footer className="relative overflow-hidden">
        <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[38rem]">
          <div className="absolute top-36 left-1/2 h-[20rem] w-[min(62rem,74%)] -translate-x-1/2 -skew-y-[15deg] bg-iris opacity-35 blur-[80px]" />
          {/* The wall: a lit top edge that falls off downwards and dissolves at both sides. */}
          <div className="absolute top-36 left-1/2 h-[26rem] w-[min(62rem,84%)] -translate-x-1/2 -skew-y-[15deg] bg-[linear-gradient(to_bottom,#e4daf3_0%,#9577b8_14%,rgba(149,119,184,0.3)_46%,rgba(149,119,184,0)_78%)] [mask-image:linear-gradient(to_right,transparent,#000_18%,#000_82%,transparent)]" />
        </div>
        <div aria-hidden className="ticks pointer-events-none absolute inset-4 sm:inset-6" />
        <div className={`${SHELL} relative flex min-h-[42rem] flex-col items-center pt-[21rem] sm:min-h-[44rem] sm:pt-[24rem] pb-8 text-center`}>
          <Heading lit="Walk one option" plain="from deposit to settlement." />
          <p className="mt-5 max-w-[46ch] text-[1.0625rem] leading-7 text-oat-2">
            Mint test tokens, deposit a range, buy against it, move the price and settle. It takes a few minutes and a testnet wallet.
          </p>
          <Link href="/terminal" className={`${PILL} mt-8 h-12 px-7 text-base`}>
            Open the terminal
          </Link>
          <div className="mt-auto flex w-full flex-col items-center gap-x-10 gap-y-4 pt-16 sm:flex-row sm:justify-between">
            <Logo tone="dark" width={96} />
            <p className="label text-oat-3">
              <span className="whitespace-nowrap">Testnet demo /</span> <span className="whitespace-nowrap">Mock tokens /</span>{' '}
              <span className="whitespace-nowrap">Unaudited contracts</span>
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}
