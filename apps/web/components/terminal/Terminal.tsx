'use client';

import { chainFor, type AccountState } from '@vise-protocol/sdk';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { useConnect, useConnection, useConnectors, useDisconnect, useSwitchChain } from 'wagmi';
import { Logo } from '@/components/Logo';
import { percent, price, shortAddress } from '@/lib/format';
import type { Snapshot } from '@/lib/server';
import { AccountBlock, DemoControls } from './Account';
import { DepositPanel } from './DepositPanel';
import { Histogram } from './Histogram';
import { TxProvider, useAccountState, useChainNow, useSnapshot, useTx, type ApiError } from './hooks';
import { QuotePanel, durationsFor, type Wallet } from './QuotePanel';
import { ActivityList, EnsTab, OptionsTable, SlotsTable, YieldTab } from './Tables';
import { Amount, Badge, Button, Notice, Skeleton, Tabs, TxLink, cx } from './ui';

export function Terminal({ chainId }: { chainId: number }) {
  return (
    <TxProvider>
      <Screen chainId={chainId} />
    </TxProvider>
  );
}

function Screen({ chainId }: { chainId: number }) {
  const snapshot = useSnapshot();
  const chain = chainFor(chainId);
  const { address, chainId: walletChainId, status } = useConnection();
  const connected = status === 'connected' && address !== undefined;
  const [menuOpen, setMenuOpen] = useState(false);
  const wallet: Wallet = {
    connect: connected ? undefined : () => setMenuOpen(true),
    address: connected ? address : undefined,
    problem: !connected
      ? 'Connect a wallet to sign this.'
      : walletChainId !== chainId
        ? `Your wallet is on another network. Switch it to ${chain.name} to sign this.`
        : null,
  };
  const account = useAccountState(wallet.address).data;

  return (
    <div className="min-h-dvh text-sm">
      <header className="sticky top-0 z-30 border-b border-line bg-canvas">
        <div className={cx(SHELL, 'flex h-14 items-center justify-between gap-4')}>
          <Link href="/" aria-label="Vise, back to the overview" className="shrink-0">
            <Logo tone="dark" width={92} />
          </Link>
          <WalletControl chainId={chainId} blockNumber={snapshot.data?.pool.blockNumber} open={menuOpen} setOpen={setMenuOpen} />
        </div>
      </header>

      {snapshot.data ? (
        <Workspace snapshot={snapshot.data} account={account} wallet={wallet} stale={snapshot.isError ? snapshot.error : null} />
      ) : snapshot.isError ? (
        <ReadFailure error={snapshot.error} />
      ) : (
        <Loading />
      )}
      <TxStatus explorerUrl={snapshot.data?.explorerUrl ?? null} />
    </div>
  );
}

const SHELL = 'mx-auto max-w-[1460px] px-4 sm:px-6 lg:px-8';
type Tab = 'slots' | 'options' | 'activity' | 'yield' | 'ens';
type PanelMode = 'quote' | 'deposit' | 'testnet';

function Workspace({
  snapshot,
  account,
  wallet,
  stale,
}: {
  snapshot: Snapshot;
  account: AccountState | undefined;
  wallet: Wallet;
  stale: ApiError | null;
}) {
  const { pool, slots, options } = snapshot;
  const now = useChainNow(pool.blockTime, pool.blockNumber);

  const [selectedId, setSelectedId] = useState<number | null>(() => {
    const nearest = [...slots]
      .filter((candidate) => candidate.status === 'AVAILABLE')
      .sort((a, b) => Math.abs(a.otmPercent ?? 0) - Math.abs(b.otmPercent ?? 0))[0];
    return (nearest ?? slots.find((candidate) => candidate.status !== 'CLOSED') ?? slots[0])?.id ?? null;
  });
  const [tab, setTab] = useState<Tab>('slots');
  const [mode, setMode] = useState<PanelMode>('quote');
  const [duration, setDuration] = useState(() => {
    const allowed = durationsFor(pool);
    return allowed.includes(3600) ? 3600 : allowed[0]!;
  });

  const slot = slots.find((candidate) => candidate.id === selectedId) ?? slots[0] ?? null;
  const select = (slotId: number) => {
    setSelectedId(slotId);
    setMode('quote');
  };
  const tableProps = { snapshot, selectedId: slot?.id ?? null, onSelect: select, address: wallet.address, now };

  // Where the visitor is in the lifecycle. The first step that is not done is the lit one. Steps
  // three and four count this wallet's own options, not everyone's.
  const mine = options.filter((option) => option.buyer.toLowerCase() === wallet.address?.toLowerCase());
  const steps: Step[] = [
    {
      title: 'Connect a wallet',
      hint: wallet.connect ? 'Press here to choose a wallet.' : 'Switch your wallet to this network from the top bar.',
      done: wallet.address !== undefined && wallet.problem === null,
      open: wallet.connect,
    },
    ...(snapshot.demo
      ? [
          {
            title: 'Mint test tokens',
            hint: `The Testnet tab mints 10 ${pool.base.symbol} and 30,000 ${pool.quote.symbol} to your wallet.`,
            done: account !== undefined && BigInt(account.quote.balance) > 0n,
            open: () => setMode('testnet'),
          },
        ]
      : []),
    {
      title: 'Buy an option',
      hint: 'Pick a strike on the chart or in the table, then pay one fixed premium.',
      done: mine.length > 0,
      open: () => setMode('quote'),
    },
    {
      title: snapshot.demo ? 'Move the price, then settle' : 'Settle at expiry',
      hint: snapshot.demo
        ? 'Shock the spot price from the Testnet tab. After expiry, settling pays the 2% keeper bounty.'
        : 'After expiry anyone can settle. Settling pays the 2% keeper bounty.',
      done: mine.some((option) => option.status === 'SETTLED_ITM' || option.status === 'SETTLED_OTM'),
      open: snapshot.demo ? () => setMode('testnet') : () => setTab('options'),
    },
  ];

  return (
    <main className={cx(SHELL, 'pb-24')}>
      {stale ? (
        <div className="mt-4">
          <Notice tone="warn">
            Last read failed, showing block {pool.blockNumber}. {stale.message} Retrying every 3s.
          </Notice>
        </div>
      ) : null}
      {pool.paused ? (
        <div className="mt-4">
          <Notice tone="warn">The guardian has paused new deposits and purchases. Settlement, claims and withdrawals remain open.</Notice>
        </div>
      ) : null}

      <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-5 pt-7 pb-6">
        <h1 className="display text-[2.25rem]">
          {pool.base.symbol} <span className="text-oat-3">/</span> {pool.quote.symbol}
        </h1>
        <dl className="flex flex-wrap gap-x-9 gap-y-3">
          <Stat term="Spot">
            <Amount value={price(pool.spotPrice)} unit={pool.quote.symbol} />
          </Stat>
          <Stat term={`TWAP / ${pool.twapWindow}s`}>
            <Amount value={price(pool.twapPrice)} unit={pool.quote.symbol} />
          </Stat>
          <Stat term="Implied volatility">{percent(pool.sigma * 100, 1)}</Stat>
          <Stat term="Pool fee">{percent(pool.key.fee / 10_000)}</Stat>
        </dl>
      </div>

      <Steps steps={steps} />

      <div className="mt-8 grid grid-cols-1 items-start gap-x-10 gap-y-10 lg:grid-cols-[minmax(0,1fr)_25.5rem]">
        <div className="min-w-0 space-y-12">
          <Histogram pool={pool} bins={snapshot.histogram} slots={slots} selectedSlotId={slot?.id ?? null} onSelect={select} />

          <section>
            <Tabs
              label="Pool data"
              value={tab}
              onChange={setTab}
              options={[
                { value: 'slots', label: 'Option chain', badge: slots.filter((candidate) => candidate.status !== 'CLOSED').length },
                { value: 'options', label: 'Positions', badge: options.length },
                { value: 'activity', label: 'Activity' },
                { value: 'yield', label: 'LP yield' },
                { value: 'ens', label: 'ENS and MCP' },
              ]}
            />
            {tab === 'slots' ? <SlotsTable {...tableProps} /> : null}
            {tab === 'options' ? <OptionsTable {...tableProps} /> : null}
            {tab === 'activity' ? <ActivityList snapshot={snapshot} now={now} /> : null}
            {tab === 'yield' ? <YieldTab snapshot={snapshot} /> : null}
            {tab === 'ens' ? <EnsTab snapshot={snapshot} /> : null}
          </section>
        </div>

        <aside className="space-y-8 max-lg:order-first lg:sticky lg:top-20" aria-label="Trade">
          <div className="ticks border border-line px-5 pt-1 pb-5 [--tick-fill:var(--color-surface)] [--tick:var(--color-oat-2)]">
            <Tabs
              label="Action"
              value={mode}
              onChange={setMode}
              options={[
                { value: 'quote', label: 'Buy an option' },
                { value: 'deposit', label: 'Provide liquidity' },
                ...(snapshot.demo ? [{ value: 'testnet' as const, label: 'Testnet' }] : []),
              ]}
            />
            <div className="mt-5">
              {mode === 'quote' ? (
                <QuotePanel
                  snapshot={snapshot}
                  slot={slot}
                  onSelectSlot={select}
                  account={account}
                  wallet={wallet}
                  now={now}
                  duration={duration}
                  onDuration={setDuration}
                  onDeposit={() => setMode('deposit')}
                  onOpenTestnet={snapshot.demo ? () => setMode('testnet') : undefined}
                />
              ) : mode === 'deposit' ? (
                <DepositPanel snapshot={snapshot} account={account} wallet={wallet} onCreated={select} />
              ) : (
                <DemoControls snapshot={snapshot} account={account} wallet={wallet} />
              )}
            </div>
          </div>

          <AccountBlock snapshot={snapshot} account={account} wallet={wallet} />
        </aside>
      </div>
    </main>
  );
}

function Stat({ term, children }: { term: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="label text-oat-3">{term}</dt>
      <dd className="num mt-1 text-[0.9375rem] text-oat">{children}</dd>
    </div>
  );
}

type Step = { title: string; hint: string; done: boolean; open?: () => void };

/** The lifecycle as one numbered row: done steps tick off, the next one is lit and says what to do. */
function Steps({ steps }: { steps: Step[] }) {
  const current = steps.findIndex((step) => !step.done);
  return (
    <ol aria-label="Walk the option lifecycle" className="grid gap-x-6 lg:grid-flow-col lg:auto-cols-fr">
      {steps.map((step, index) => {
        const lit = index === current;
        const body = (
          <>
            <span className="flex items-baseline gap-3">
              <span className={cx('num text-[0.8125rem]', lit ? 'text-iris-2' : 'text-oat-3')}>
                {String(index + 1).padStart(2, '0')}
                {lit ? <span className="text-oat-3 lg:hidden"> of {String(steps.length).padStart(2, '0')}</span> : null}
              </span>
              <span className={cx('text-[0.9375rem] font-medium', lit ? 'text-oat' : 'text-oat-2')}>{step.title}</span>
              {step.done ? <Badge tone="itm">Done</Badge> : null}
            </span>
            {lit ? <span className="mt-1.5 block max-w-[44ch] text-[0.8125rem] leading-5 text-oat-2">{step.hint}</span> : null}
          </>
        );
        const frame = cx('flex h-full w-full flex-col border-t pt-3 pb-4 text-left transition-colors duration-200', lit ? 'border-iris-2' : 'border-line');
        return (
          <li key={step.title} aria-current={lit ? 'step' : undefined} className={lit || current === -1 ? undefined : 'max-lg:hidden'}>
            {step.open ? (
              <button type="button" onClick={step.open} className={cx(frame, !lit && 'hover:border-oat-3')}>
                {body}
              </button>
            ) : (
              <div className={frame}>{body}</div>
            )}
          </li>
        );
      })}
    </ol>
  );
}

function WalletControl({
  chainId,
  blockNumber,
  open,
  setOpen,
}: {
  chainId: number;
  blockNumber?: string;
  open: boolean;
  setOpen: (open: boolean | ((open: boolean) => boolean)) => void;
}) {
  const { address, chainId: walletChainId, status } = useConnection();
  const connectors = useConnectors();
  const connect = useConnect();
  const { mutate: disconnect } = useDisconnect();
  const { mutate: switchChain } = useSwitchChain();
  const menu = useRef<HTMLDivElement>(null);
  const chain = chainFor(chainId);
  // Opened from a step or the trade panel: take focus, so leaving the menu closes it.
  useEffect(() => {
    if (open && !menu.current?.contains(document.activeElement)) menu.current?.querySelector('button')?.focus();
  }, [open]);

  if (status === 'connected' && address) {
    const wrongChain = walletChainId !== chainId;
    return (
      <div
        ref={menu}
        className="relative flex items-center gap-2"
        onKeyDown={(event) => event.key === 'Escape' && setOpen(false)}
        onBlur={(event) => !menu.current?.contains(event.relatedTarget) && setOpen(false)}
      >
        {wrongChain ? (
          <Button
            className="h-9 border-clamped/60 text-clamped hover:border-clamped"
            onClick={() => switchChain({ chainId })}
          >
            Switch to {chain.name}
          </Button>
        ) : null}

        <button
          type="button"
          aria-expanded={open}
          aria-haspopup="menu"
          onClick={() => setOpen((value) => !value)}
          className="flex h-9 items-center gap-2 rounded-full border border-line px-4 text-[0.8125rem] text-oat transition-colors duration-200 hover:border-oat-3 hover:bg-raised"
        >
          <span aria-hidden className={cx('size-1.5 rounded-full', wrongChain ? 'bg-clamped' : 'bg-itm')} />
          <span className="num">{shortAddress(address)}</span>
        </button>

        {open ? (
          <div
            role="menu"
            className="absolute top-full right-0 z-30 mt-2 w-60 border border-line bg-raised p-1.5"
          >
            <div className="border-b border-line px-3 py-2.5 text-[0.8125rem]">
              <div className="label text-oat-3">Network</div>
              <div className="mt-1 flex items-center justify-between text-oat">
                <span>{chain.name}</span>
                {blockNumber ? <span className="num text-oat-3">#{Number(blockNumber).toLocaleString('en-US')}</span> : null}
              </div>
            </div>
            {wrongChain ? (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  switchChain({ chainId });
                  setOpen(false);
                }}
                className="mt-1 block h-10 w-full px-3 text-left text-[0.8125rem] text-clamped transition-colors duration-150 hover:bg-surface"
              >
                Switch wallet to {chain.name}
              </button>
            ) : null}
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                disconnect();
                setOpen(false);
              }}
              className="mt-1 block h-10 w-full px-3 text-left text-[0.8125rem] text-oat-2 transition-colors duration-150 hover:bg-surface hover:text-oat"
            >
              Disconnect wallet
            </button>
          </div>
        ) : null}
      </div>
    );
  }

  const announced = connectors.filter((connector) => connector.type === 'injected' && connector.id !== 'injected');
  const offered = connectors.filter((connector) => announced.length === 0 || connector.id !== 'injected');
  const nameOf = (connector: (typeof connectors)[number]) =>
    connector.type === 'mock' ? 'Anvil test account' : connector.id === 'injected' ? 'Browser wallet' : connector.name;
  const failure = connect.error
    ? (connect.error.name as string) === 'ProviderNotFoundError'
      ? 'No browser wallet found. Install a wallet extension, then reload.'
      : connect.error.message.split('\n')[0]
    : null;

  return (
    <div
      ref={menu}
      className="relative"
      onKeyDown={(event) => event.key === 'Escape' && setOpen(false)}
      onBlur={(event) => !menu.current?.contains(event.relatedTarget) && setOpen(false)}
    >
      <Button
        className="h-9 w-auto border-oat-3 px-5 text-[0.8125rem] hover:border-oat"
        aria-expanded={open}
        aria-haspopup="menu"
        disabled={connect.isPending}
        onClick={() => setOpen((value) => !value)}
      >
        {connect.isPending ? 'Connecting…' : 'Connect wallet'}
      </Button>
      {open ? (
        <div
          role="menu"
          className="absolute top-full right-0 z-30 mt-2 w-64 border border-line bg-raised p-1.5"
        >
          {offered.map((connector) => (
            <button
              key={connector.uid}
              type="button"
              role="menuitem"
              className="block h-10 w-full px-3 text-left text-[0.8125rem] text-oat transition-colors duration-150 hover:bg-surface"
              onClick={() => connect.mutate({ connector }, { onSuccess: () => setOpen(false) })}
            >
              {nameOf(connector)}
            </button>
          ))}
          {failure ? <p className="mt-1 border-t border-line px-3 py-2 text-xs leading-5 text-danger">{failure}</p> : null}
        </div>
      ) : null}
    </div>
  );
}

function TxStatus({ explorerUrl }: { explorerUrl: string | null }) {
  const { state, dismiss } = useTx();
  useEffect(() => {
    if (state.phase !== 'done') return;
    const timer = setTimeout(dismiss, 8_000);
    return () => clearTimeout(timer);
  }, [state, dismiss]);
  if (state.phase === 'idle') return null;

  const working = state.phase === 'checking' || state.phase === 'wallet' || state.phase === 'pending';
  const waiting = { checking: 'Simulating the transaction…', wallet: 'Confirm it in your wallet…', pending: 'Waiting for the block…' };
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed right-4 bottom-4 left-4 z-40 mx-auto flex max-w-2xl flex-wrap items-center gap-x-3 gap-y-1 border border-oat-3 bg-raised px-4 py-3 text-[0.8125rem] sm:right-6 sm:left-6"
    >
      <span
        aria-hidden
        className={cx(
          'size-2 shrink-0 rounded-full',
          working ? 'animate-pulse bg-clamped' : state.phase === 'done' ? 'bg-itm' : 'bg-danger',
        )}
      />
      {working ? (
        <>
          <span className="num text-xs text-oat-3">
            {state.step}/{state.of}
          </span>
          <span className="font-medium text-oat">{state.label}</span>
          <span className="text-oat-2">{waiting[state.phase]}</span>
          {state.hash ? <TxLink hash={state.hash} explorerUrl={explorerUrl} /> : null}
        </>
      ) : state.phase === 'done' ? (
        <>
          <span className="font-medium text-oat">{state.label}</span>
          <Badge tone="itm">Confirmed</Badge>
          <TxLink hash={state.hash} explorerUrl={explorerUrl} />
        </>
      ) : state.phase === 'error' ? (
        <>
          <span className="font-medium text-danger">{state.label} failed</span>
          <span className="min-w-0 text-oat-2">{state.message}</span>
        </>
      ) : null}
      {working ? null : (
        <Button variant="quiet" className="ml-auto text-xs" onClick={dismiss}>
          Dismiss
        </Button>
      )}
    </div>
  );
}

function ReadFailure({ error }: { error: ApiError }) {
  return (
    <main className="mx-auto max-w-xl px-4 py-20 sm:px-6">
      <h1 className="display text-[2rem]">Could not read the pool</h1>
      <p className="mt-4 leading-6 text-oat-2">{error.message}</p>
      <p className="mt-3 text-[0.8125rem] leading-6 text-oat-3">
        Check <code className="num text-oat">RPC_URL</code>, <code className="num text-oat">CHAIN_ID</code>,{' '}
        <code className="num text-oat">VISE_HOOK_ADDRESS</code> and <code className="num text-oat">VISE_POOL_ID</code> in <code className="num text-oat">.env</code>.
      </p>
      <p className="label mt-6 border-t border-line pt-3 text-oat-3">{error.code} / Retrying every 3 seconds</p>
    </main>
  );
}

function Loading() {
  return (
    <main className={cx(SHELL, 'pt-8')} aria-busy="true" aria-label="Reading the pool">
      <Skeleton className="h-10 w-64" />
      <div className="mt-10 grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1fr)_25.5rem]">
        <div className="space-y-10">
          <Skeleton className="h-72 w-full" />
          <Skeleton className="h-56 w-full" />
        </div>
        <Skeleton className="h-[32rem] w-full" />
      </div>
    </main>
  );
}
