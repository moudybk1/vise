import Link from 'next/link';
import { Lifecycle } from '@/components/landing/Lifecycle';
import { LiveLine } from '@/components/landing/LiveLine';
import { Symbol } from '@/components/landing/Symbol';
import { Logo } from '@/components/Logo';

const SHELL = 'mx-auto max-w-[90rem] px-5 sm:px-8 lg:px-12';
const H2 = 'display text-[clamp(2.25rem,4.4vw,3.5rem)]';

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

function Ledger({ rows }: { rows: [string, string][] }) {
  return (
    <dl className="border-b border-rule">
      {rows.map(([key, text]) => (
        <div key={key} className="grid gap-x-8 gap-y-1 border-t border-rule py-3.5 sm:grid-cols-[13.5rem_minmax(0,1fr)]">
          <dt className="num text-[0.875rem] leading-6">{key}</dt>
          <dd className="text-[0.9375rem] leading-6 text-ink-2">{text}</dd>
        </div>
      ))}
    </dl>
  );
}

export default function Home() {
  return (
    <div className="bg-oat text-aubergine">
      <header className={`${SHELL} flex h-16 items-center justify-between`}>
        <Link href="/" aria-label="Vise">
          <Logo tone="light" width={112} />
        </Link>
        <nav aria-label="On this page" className="flex items-center gap-7">
          <a className="label hidden hover:underline md:block" href="#lifecycle">
            How it works
          </a>
          <a className="label hidden hover:underline md:block" href="#terms">
            Terms
          </a>
          <a className="label hidden hover:underline md:block" href="#agents">
            For agents
          </a>
          <Link className="label underline" href="/terminal">
            Terminal
          </Link>
        </nav>
      </header>

      <main>
        <section className={`${SHELL} grid items-center gap-x-16 gap-y-14 pt-10 pb-14 lg:min-h-[calc(100dvh-6.75rem)] lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:py-10`}>
          <div>
            <h1 className="display text-[clamp(3.25rem,7.4vw,6rem)]">Options from idle liquidity.</h1>
            <p className="mt-7 max-w-[42ch] text-[clamp(1.1875rem,1.6vw,1.375rem)] leading-[1.45] text-balance text-ink-2">
              Vise turns <span className="whitespace-nowrap">out-of-range</span> liquidity on Uniswap v4 into collateral for{' '}
              <span className="whitespace-nowrap">fixed-premium</span> options.
            </p>
            <div className="mt-10 flex flex-wrap items-center gap-x-8 gap-y-5">
              <Link
                href="/terminal"
                className="inline-flex h-13 items-center bg-aubergine px-7 text-base font-medium text-oat transition-colors duration-200 hover:bg-aubergine-2 active:translate-y-px"
              >
                Open the terminal
              </Link>
              <a href="#lifecycle" className="text-base underline decoration-rule decoration-1 underline-offset-[0.3em] transition-colors duration-200 hover:decoration-aubergine">
                Follow one range through its life
              </a>
            </div>
          </div>
          <Symbol />
        </section>
        <LiveLine />

        <section id="lifecycle" className="on-dark scroll-mt-0 bg-canvas">
          <div className={`${SHELL} py-20 lg:py-28`}>
            <h2 className={`${H2} max-w-[16ch]`}>One range, from idle to settled.</h2>
            <p className="mt-6 max-w-[54ch] text-[1.125rem] leading-7 text-oat-2">
              Follow 1.00 mWETH deposited above the price, and step through what the hook does with it.
            </p>
            <div className="mt-14">
              <Lifecycle />
            </div>
          </div>
        </section>

        <section id="terms" className={`${SHELL} scroll-mt-8 py-20 lg:py-28`}>
          <div className="grid gap-x-16 gap-y-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
            <div className="self-start lg:sticky lg:top-12">
              <h2 className={`${H2} max-w-[14ch]`}>Every term is fixed before you sign.</h2>
              <p className="mt-6 max-w-[40ch] text-[1.125rem] leading-7 text-ink-2">
                There is no order book and no premium that streams. The cost is one number, and the collateral is already in the pool.
              </p>
            </div>
            <dl className="border-b border-rule">
              {TERMS.map(([term, text]) => (
                <div key={term} className="grid gap-x-8 gap-y-1 border-t border-rule py-5 sm:grid-cols-[9rem_minmax(0,1fr)]">
                  <dt className="label pt-1.5 text-ink-2">{term}</dt>
                  <dd className="max-w-[62ch] text-[1.0625rem] leading-7">{text}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <section id="agents" className="scroll-mt-8 border-t border-rule">
          <div className={`${SHELL} py-20 lg:py-28`}>
            <h2 className={`${H2} max-w-[16ch]`}>Agents find the pool by name.</h2>
            <p className="mt-6 max-w-[58ch] text-[1.125rem] leading-7 text-ink-2">
              A pool publishes where it lives as ENS text records. An agent’s own name carries its spending cap, its wallets and the token it
              wants to be paid in. Every tool returns unsigned calldata, so keys stay with the agent.
            </p>
            <div className="mt-14 grid gap-x-16 gap-y-12 lg:grid-cols-2">
              <div>
                <h3 className="text-[1.0625rem] font-medium">ENS text records</h3>
                <div className="mt-4">
                  <Ledger rows={RECORDS} />
                </div>
              </div>
              <div>
                <h3 className="text-[1.0625rem] font-medium">MCP tools</h3>
                <div className="mt-4">
                  <Ledger rows={TOOLS} />
                </div>
                <p className="mt-5 text-[0.9375rem] leading-6 text-ink-2">
                  Served over Streamable HTTP at <code className="num text-aubergine">/api/mcp</code>. The same quote is a plain{' '}
                  <code className="num text-aubergine">POST /api/v1/quote</code>.
                </p>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="on-dark bg-aubergine">
        <div className={`${SHELL} pt-20 pb-10 lg:pt-28`}>
          <div className="grid items-center gap-x-16 gap-y-12 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
            <div>
              <h2 className={`${H2} max-w-[18ch]`}>Walk one option from deposit to settlement.</h2>
              <p className="mt-6 max-w-[50ch] text-[1.125rem] leading-7 text-aubergine-ink">
                Mint test tokens, deposit a range, buy against it, move the price and settle. It takes a few minutes and a testnet wallet.
              </p>
              <Link
                href="/terminal"
                className="mt-10 inline-flex h-13 items-center bg-oat px-7 text-base font-medium text-aubergine transition-colors duration-200 hover:bg-white active:translate-y-px"
              >
                Open the terminal
              </Link>
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/vise-mark-on-dark.svg" alt="" width={300} height={261} className="hidden justify-self-end lg:block" />
          </div>
          <div className="mt-20 flex flex-wrap items-center justify-between gap-x-10 gap-y-6 border-t border-aubergine-rule pt-6">
            <Logo tone="dark" width={96} />
            <p className="label text-aubergine-ink">Testnet demo / Mock tokens / Unaudited contracts</p>
          </div>
        </div>
      </footer>
    </div>
  );
}
