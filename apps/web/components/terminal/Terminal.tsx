'use client';

import { chainFor } from '@vise-protocol/sdk';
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
import { Button, Notice, Segmented, Skeleton, TxLink, cx } from './ui';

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
  const wallet: Wallet = {
    address: connected ? address : undefined,
    problem: !connected
      ? 'Connect a wallet to sign this.'
      : walletChainId !== chainId
        ? `Your wallet is on another network. Switch it to ${chain.name} to sign this.`
        : null,
  };

  return (
    <div data-surface="terminal" className="on-dark min-h-dvh bg-canvas text-sm">
      <header className="flex h-12 items-center justify-between gap-4 border-b border-line px-4 sm:px-6">
        <div className="flex items-center gap-5">
          <Link href="/" aria-label="Vise, back to the overview">
            <Logo tone="dark" width={96} />
          </Link>
          <span className="label hidden text-oat-3 sm:block">Terminal</span>
        </div>
        <div className="flex items-center gap-4">
          <p className="label hidden items-center gap-2 text-oat-2 md:flex" role="status">
            <span aria-hidden className={cx('size-1.5', snapshot.isError ? 'bg-clamped' : snapshot.data ? 'bg-itm' : 'bg-line')} />
            {chain.name}
            {snapshot.data ? <span className="text-oat-3">/ block {Number(snapshot.data.pool.blockNumber).toLocaleString('en-US')}</span> : null}
            {snapshot.isError && snapshot.data ? <span className="text-clamped">/ not updating</span> : null}
          </p>
          <WalletControl chainId={chainId} />
        </div>
      </header>

      {snapshot.data ? (
        <Workspace snapshot={snapshot.data} wallet={wallet} stale={snapshot.isError ? snapshot.error : null} />
      ) : snapshot.isError ? (
        <ReadFailure error={snapshot.error} />
      ) : (
        <Loading />
      )}
      <TxStatus explorerUrl={snapshot.data?.explorerUrl ?? null} />
    </div>
  );
}

const TABS = ['slots', 'options', 'activity', 'ens', 'yield'] as const;
type Tab = (typeof TABS)[number];

function Workspace({ snapshot, wallet, stale }: { snapshot: Snapshot; wallet: Wallet; stale: ApiError | null }) {
  const { pool, slots, options, deployment } = snapshot;
  const now = useChainNow(pool.blockTime, pool.blockNumber);
  const account = useAccountState(wallet.address).data;
  // Starts on the available slot closest to the money, else any live slot, and stays where it is
  // put: buying a slot must not move the panel off the option that was just bought.
  const [selectedId, setSelectedId] = useState<number | null>(() => {
    const nearest = [...slots]
      .filter((candidate) => candidate.status === 'AVAILABLE')
      .sort((a, b) => Math.abs(a.otmPercent ?? 0) - Math.abs(b.otmPercent ?? 0))[0];
    return (nearest ?? slots.find((candidate) => candidate.status !== 'CLOSED') ?? slots[0])?.id ?? null;
  });
  const [mode, setMode] = useState<'quote' | 'deposit'>('quote');
  const [tab, setTab] = useState<Tab>('slots');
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
  const tabLabels: Record<Tab, [string, number | null]> = {
    slots: ['Slots', slots.filter((candidate) => candidate.status !== 'CLOSED').length],
    options: ['Options', options.length],
    activity: ['Activity', null],
    ens: ['ENS and agents', null],
    yield: ['LP yield', null],
  };

  return (
    // One column on a phone, in reading order: pool, quote, chart, tables, wallet. From lg the
    // quote, wallet and demo blocks stack in a right-hand column beside the other three.
    <main className="grid min-h-[calc(100dvh-3rem)] grid-cols-1 content-start lg:grid-cols-[minmax(0,1fr)_24rem] lg:grid-rows-[auto_auto_1fr]">
      <div className="order-1 min-w-0 lg:col-start-1 lg:row-start-1 lg:border-r lg:border-line">
        {stale ? (
          <div className="px-4 pt-4 sm:px-6">
            <Notice tone="warn">
              The last read failed, so this is the state at block {pool.blockNumber}. {stale.message} Retrying every 3 seconds.
            </Notice>
          </div>
        ) : null}
        {pool.paused ? (
          <div className="px-4 pt-4 sm:px-6">
            <Notice tone="warn">The guardian has paused new deposits and purchases. Settlement, claims and withdrawals still work.</Notice>
          </div>
        ) : null}

        <header className="px-4 pt-6 sm:px-6">
          <h1 className="text-[1.75rem] leading-tight font-medium tracking-[-0.015em]">
            {pool.base.symbol} <span className="text-oat-3">/</span> {pool.quote.symbol}
          </h1>
          <p className="num mt-1 text-[0.8125rem] text-oat-2">
            {deployment.poolEnsName ?? `hook ${shortAddress(pool.hook)}`}
            <span className="text-oat-3"> / {deployment.source === 'ens' ? 'resolved from ENS' : 'from the environment'}</span>
          </p>
          <dl className="mt-5 flex flex-wrap gap-x-8 gap-y-2 border-y border-line py-2.5 text-[0.8125rem]">
            <Reading label="Spot">
              {price(pool.spotPrice)} <span className="text-oat-3">{pool.quote.symbol}</span>
            </Reading>
            <Reading label={`TWAP / ${pool.twapWindow} s`}>
              {price(pool.twapPrice)} <span className="text-oat-3">{pool.quote.symbol}</span>
            </Reading>
            <Reading label="Volatility">
              {percent(pool.sigma * 100, 1)}
              {pool.sigma <= pool.minSigma ? <span className="text-oat-3"> floor</span> : null}
            </Reading>
            <Reading label="Pool fee">{percent(pool.key.fee / 10_000)}</Reading>
          </dl>
        </header>
      </div>

      <div className="order-3 min-w-0 lg:col-start-1 lg:row-start-2 lg:border-r lg:border-line">
        <Histogram pool={pool} bins={snapshot.histogram} slots={slots} selectedSlotId={slot?.id ?? null} onSelect={select} />
      </div>

      <aside className="max-lg:contents lg:col-start-2 lg:row-span-3 lg:row-start-1 lg:bg-surface lg:pb-14" aria-label="Trade">
        <div className="order-2 p-4 max-lg:mt-5 max-lg:border-y max-lg:border-line max-lg:bg-surface sm:p-6">
          <Segmented
            label="Panel"
            value={mode}
            onChange={setMode}
            options={[
              { value: 'quote', label: 'Quote' },
              { value: 'deposit', label: 'Deposit' },
            ]}
          />
          <div className="mt-6">
            {mode === 'quote' ? (
              <QuotePanel
                snapshot={snapshot}
                slot={slot}
                account={account}
                wallet={wallet}
                now={now}
                duration={duration}
                onDuration={setDuration}
                onDeposit={() => setMode('deposit')}
              />
            ) : (
              <DepositPanel snapshot={snapshot} account={account} wallet={wallet} onCreated={select} />
            )}
          </div>
        </div>
        <div className="order-5 border-t border-line p-4 max-lg:bg-surface sm:p-6">
          <AccountBlock snapshot={snapshot} account={account} wallet={wallet} />
        </div>
        {snapshot.demo ? (
          <div className="order-6 border-t border-line p-4 max-lg:bg-surface sm:p-6">
            <DemoControls snapshot={snapshot} account={account} wallet={wallet} />
          </div>
        ) : null}
      </aside>

      {/* Room for the transaction bar pinned to the bottom edge. */}
      <div aria-hidden className="order-last h-14 bg-surface lg:hidden" />

      <div className="order-4 min-w-0 border-t border-line lg:col-start-1 lg:row-start-3 lg:border-r lg:pb-14">
        <nav aria-label="Pool data" className="flex overflow-x-auto border-b border-line px-1 sm:px-3">
          {TABS.map((name) => {
            const [label, count] = tabLabels[name];
            return (
              <button
                key={name}
                type="button"
                aria-pressed={tab === name}
                onClick={() => setTab(name)}
                className={cx(
                  'h-11 shrink-0 border-b-2 px-2 text-[0.8125rem] whitespace-nowrap sm:px-3 transition-colors duration-150',
                  tab === name ? 'border-oat text-oat' : 'border-transparent text-oat-3 hover:text-oat',
                )}
              >
                {label}
                {count !== null ? <span className="num ml-1.5 text-oat-3">{count}</span> : null}
              </button>
            );
          })}
        </nav>
        {tab === 'slots' ? <SlotsTable {...tableProps} /> : null}
        {tab === 'options' ? <OptionsTable {...tableProps} /> : null}
        {tab === 'activity' ? <ActivityList snapshot={snapshot} now={now} /> : null}
        {tab === 'ens' ? <EnsTab snapshot={snapshot} /> : null}
        {tab === 'yield' ? <YieldTab snapshot={snapshot} /> : null}
      </div>
    </main>
  );
}

function Reading({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline gap-2.5">
      <dt className="label text-oat-3">{label}</dt>
      <dd className="num text-oat">{children}</dd>
    </div>
  );
}

function WalletControl({ chainId }: { chainId: number }) {
  const { address, chainId: walletChainId, status } = useConnection();
  const connectors = useConnectors();
  const connect = useConnect();
  const { mutate: disconnect } = useDisconnect();
  const { mutate: switchChain } = useSwitchChain();
  const [open, setOpen] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  const chain = chainFor(chainId);

  if (status === 'connected' && address) {
    return (
      <div className="flex items-center gap-3">
        {walletChainId !== chainId ? (
          <Button className="border-clamped/60 text-clamped hover:border-clamped" onClick={() => switchChain({ chainId })}>
            Switch to {chain.name}
          </Button>
        ) : null}
        <span className="num hidden text-[0.8125rem] text-oat sm:block">{shortAddress(address)}</span>
        <Button variant="quiet" onClick={() => disconnect()}>
          Disconnect
        </Button>
      </div>
    );
  }

  // Wallets announce themselves (EIP-6963); the generic entry is only useful when none did.
  const announced = connectors.filter((connector) => connector.type === 'injected' && connector.id !== 'injected');
  const offered = connectors.filter((connector) => announced.length === 0 || connector.id !== 'injected');
  const nameOf = (connector: (typeof connectors)[number]) =>
    connector.type === 'mock' ? 'anvil test account' : connector.id === 'injected' ? 'Browser wallet' : connector.name;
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
      <Button aria-expanded={open} aria-haspopup="menu" disabled={connect.isPending} onClick={() => setOpen((value) => !value)}>
        {connect.isPending ? 'Connecting' : 'Connect wallet'}
      </Button>
      {open ? (
        <div role="menu" className="absolute top-full right-0 z-30 mt-1 w-64 border border-line bg-raised">
          {offered.map((connector) => (
            <button
              key={connector.uid}
              type="button"
              role="menuitem"
              className="block h-10 w-full px-3 text-left text-[0.8125rem] text-oat transition-colors duration-150 hover:bg-line"
              onClick={() => connect.mutate({ connector }, { onSuccess: () => setOpen(false) })}
            >
              {nameOf(connector)}
            </button>
          ))}
          {failure ? <p className="border-t border-line px-3 py-2 text-xs leading-5 text-danger">{failure}</p> : null}
        </div>
      ) : null}
    </div>
  );
}

/** The transaction in flight, pinned to the bottom edge: which step, what it waits for, and why it failed. */
function TxStatus({ explorerUrl }: { explorerUrl: string | null }) {
  const { state, dismiss } = useTx();
  useEffect(() => {
    if (state.phase !== 'done') return;
    const timer = setTimeout(dismiss, 8_000);
    return () => clearTimeout(timer);
  }, [state, dismiss]);
  if (state.phase === 'idle') return null;

  const working = state.phase === 'checking' || state.phase === 'wallet' || state.phase === 'pending';
  const waiting = { checking: 'Checking that it will succeed', wallet: 'Confirm it in your wallet', pending: 'Waiting for the block' };
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-x-0 bottom-0 z-40 flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 border-t border-line bg-raised px-4 py-2 text-[0.8125rem] sm:px-6"
    >
      <span
        aria-hidden
        className={cx('size-2 shrink-0', working ? 'animate-pulse bg-clamped' : state.phase === 'done' ? 'bg-itm' : 'bg-danger')}
      />
      {working ? (
        <>
          <span className="num text-oat-3">
            {state.step} of {state.of}
          </span>
          <span className="text-oat">{state.label}</span>
          <span className="text-oat-2">{waiting[state.phase]}</span>
          {state.hash ? <TxLink hash={state.hash} explorerUrl={explorerUrl} /> : null}
        </>
      ) : state.phase === 'done' ? (
        <>
          <span className="text-oat">{state.label}</span>
          <span className="text-oat-2">Confirmed</span>
          <TxLink hash={state.hash} explorerUrl={explorerUrl} />
        </>
      ) : state.phase === 'error' ? (
        <>
          <span className="text-oat">{state.label} did not go through.</span>
          <span className="min-w-0 text-oat-2">{state.message}</span>
        </>
      ) : null}
      {working ? null : (
        <Button variant="quiet" className="ml-auto" onClick={dismiss}>
          Dismiss
        </Button>
      )}
    </div>
  );
}

function ReadFailure({ error }: { error: ApiError }) {
  return (
    <main className="mx-auto max-w-2xl px-4 py-16 sm:px-6">
      <h1 className="text-2xl font-medium tracking-[-0.01em]">The pool could not be read.</h1>
      <p className="mt-4 text-sm leading-6 text-oat-2">{error.message}</p>
      <p className="mt-4 text-sm leading-6 text-oat-2">
        Check <code className="num text-oat">RPC_URL</code>, <code className="num text-oat">CHAIN_ID</code>,{' '}
        <code className="num text-oat">VISE_HOOK_ADDRESS</code> and <code className="num text-oat">VISE_POOL_ID</code> in the server&apos;s environment, then
        restart it.
      </p>
      <p className="num mt-6 border-t border-line pt-3 text-xs text-oat-3">{error.code} / retrying every 3 seconds</p>
    </main>
  );
}

function Loading() {
  return (
    <main className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_24rem]" aria-busy="true" aria-label="Reading the pool">
      <div className="px-4 pt-6 sm:px-6 lg:border-r lg:border-line">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="mt-2 h-4 w-40" />
        <Skeleton className="mt-5 h-10 w-full" />
        <Skeleton className="mt-6 h-56 w-full" />
        <Skeleton className="mt-8 h-40 w-full" />
      </div>
      <div className="border-t border-line bg-surface p-4 sm:p-6 lg:min-h-[calc(100dvh-3rem)] lg:border-t-0">
        <Skeleton className="h-9 w-full" />
        <Skeleton className="mt-8 h-14 w-48" />
        <Skeleton className="mt-6 h-32 w-full" />
        <Skeleton className="mt-4 h-11 w-full" />
      </div>
    </main>
  );
}
