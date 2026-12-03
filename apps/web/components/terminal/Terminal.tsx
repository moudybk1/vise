'use client';

import { chainFor, type AccountState, type Shock } from '@vise-protocol/sdk';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { useConnect, useConnection, useConnectors, useDisconnect, useSwitchChain } from 'wagmi';
import { Logo } from '@/components/Logo';
import { shortAddress } from '@/lib/format';
import type { Snapshot } from '@/lib/server';
import { AccountBlock, DemoControls } from './Account';
import { DepositPanel } from './DepositPanel';
import { Histogram } from './Histogram';
import { post, TxProvider, useAccountState, useChainNow, useSnapshot, useTx, type ApiError } from './hooks';
import { QuotePanel, durationsFor, type Wallet } from './QuotePanel';
import { ActivityList, EnsTab, OptionsTable, SlotsTable, YieldTab } from './Tables';
import { Badge, Button, Notice, Segmented, Skeleton, TxLink, cx } from './ui';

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
  const account = useAccountState(wallet.address).data;
  const [showGuide, setShowGuide] = useState(false);
  const [mode, setMode] = useState<'quote' | 'deposit' | 'testnet'>('quote');

  return (
    <div data-surface="terminal" className="on-dark min-h-dvh text-sm">
      {/* Pure Minimal Top Navbar — Logo on left, Guide + Wallet on right */}
      <header className="sticky top-0 z-30 border-b border-white/[0.07] bg-canvas/90 backdrop-blur-xl">
        <div className="mx-auto flex h-14 max-w-[1460px] items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <Link href="/" aria-label="Vise, back to the overview" className="shrink-0">
            <Logo tone="dark" width={86} />
          </Link>

          <div className="flex shrink-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setShowGuide(true)}
              className="hidden items-center rounded-lg border border-white/[0.08] bg-white/[0.025] px-3 py-1.5 text-xs font-medium whitespace-nowrap text-oat-2 transition-colors hover:border-white/[0.18] hover:text-oat sm:inline-flex"
            >
              Guide
            </button>

            <WalletControl chainId={chainId} blockNumber={snapshot.data?.pool.blockNumber} />
          </div>
        </div>
      </header>

      {snapshot.data ? (
        <Workspace
          snapshot={snapshot.data}
          account={account}
          wallet={wallet}
          stale={snapshot.isError ? snapshot.error : null}
          mode={mode}
          onMode={setMode}
          showGuide={showGuide}
          onCloseGuide={() => setShowGuide(false)}
        />
      ) : snapshot.isError ? (
        <ReadFailure error={snapshot.error} />
      ) : (
        <Loading />
      )}
      <TxStatus explorerUrl={snapshot.data?.explorerUrl ?? null} />
    </div>
  );
}

const TABS = ['slots', 'options', 'activity', 'yield', 'ens'] as const;
type Tab = (typeof TABS)[number];
type PanelMode = 'quote' | 'deposit' | 'testnet';

function Workspace({
  snapshot,
  account,
  wallet,
  stale,
  mode,
  onMode,
  showGuide,
  onCloseGuide,
}: {
  snapshot: Snapshot;
  account: AccountState | undefined;
  wallet: Wallet;
  stale: ApiError | null;
  mode: PanelMode;
  onMode: (mode: PanelMode) => void;
  showGuide: boolean;
  onCloseGuide: () => void;
}) {
  const { pool, slots, options } = snapshot;
  const now = useChainNow(pool.blockTime, pool.blockNumber);
  const { run, busy } = useTx();

  const [selectedId, setSelectedId] = useState<number | null>(() => {
    const nearest = [...slots]
      .filter((candidate) => candidate.status === 'AVAILABLE')
      .sort((a, b) => Math.abs(a.otmPercent ?? 0) - Math.abs(b.otmPercent ?? 0))[0];
    return (nearest ?? slots.find((candidate) => candidate.status !== 'CLOSED') ?? slots[0])?.id ?? null;
  });
  const [tab, setTab] = useState<Tab>('slots');
  const [shockError, setShockError] = useState<string | null>(null);
  const [duration, setDuration] = useState(() => {
    const allowed = durationsFor(pool);
    return allowed.includes(3600) ? 3600 : allowed[0]!;
  });

  const slot = slots.find((candidate) => candidate.id === selectedId) ?? slots[0] ?? null;

  const select = (slotId: number) => {
    setSelectedId(slotId);
    onMode('quote');
  };

  const handleQuickShock = async (pct: number) => {
    if (!wallet.address) return;
    setShockError(null);
    try {
      const plan = await post<Shock>('/api/v1/demo/simulate-shock', { percent: pct, account: wallet.address });
      await run(plan.txs);
    } catch (error) {
      setShockError((error as ApiError).message);
    }
  };

  const tableProps = { snapshot, selectedId: slot?.id ?? null, onSelect: select, address: wallet.address, now };
  const tabLabels: Record<Tab, [string, number | null]> = {
    slots: ['Option Chain', slots.filter((candidate) => candidate.status !== 'CLOSED').length],
    options: ['Positions & History', options.length],
    activity: ['Live Activity', null],
    yield: ['LP Yield', null],
    ens: ['ENS & MCP', null],
  };

  const panelOptions: { value: PanelMode; label: string }[] = [
    { value: 'quote', label: 'Buy Option' },
    { value: 'deposit', label: 'Provide LP' },
    ...(snapshot.demo ? [{ value: 'testnet' as const, label: 'Testnet' }] : []),
  ];

  const hasWallet = wallet.address !== undefined && wallet.problem === null;
  const hasFunds = account !== undefined && BigInt(account.quote.balance) > 0n;
  const hasBought = options.length > 0;
  const hasSettled = options.some((o) => o.status === 'SETTLED_ITM' || o.status === 'SETTLED_OTM');

  return (
    <main className="mx-auto max-w-[1460px] px-4 py-5 pb-20 sm:px-6 lg:px-8">
      {stale ? (
        <div className="mb-4">
          <Notice tone="warn">
            Last read failed, showing block {pool.blockNumber}. {stale.message} Retrying every 3s.
          </Notice>
        </div>
      ) : null}
      {pool.paused ? (
        <div className="mb-4">
          <Notice tone="warn">The guardian has paused new deposits and purchases. Settlement, claims and withdrawals remain open.</Notice>
        </div>
      ) : null}

      {/* Main 2-Column Workspace */}
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_410px] xl:grid-cols-[minmax(0,1fr)_430px]">
        {/* Left Column: Strike Map + Option Chain */}
        <div className="min-w-0 space-y-5">
          <Histogram
            pool={pool}
            bins={snapshot.histogram}
            slots={slots}
            selectedSlotId={slot?.id ?? null}
            onSelect={select}
            quickShock={
              snapshot.demo && snapshot.swapRouter
                ? {
                    disabled: wallet.problem !== null || busy,
                    onShock: handleQuickShock,
                    error: shockError,
                  }
                : undefined
            }
          />

          <section className="t-card overflow-hidden">
            <nav
              aria-label="Pool data"
              className="flex items-center gap-1 overflow-x-auto border-b border-white/[0.07] bg-white/[0.015] px-3 py-2 sm:px-4"
            >
              {TABS.map((name) => {
                const [label, count] = tabLabels[name];
                const active = tab === name;
                return (
                  <button
                    key={name}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setTab(name)}
                    className={cx(
                      'flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-3 text-[0.8125rem] font-medium whitespace-nowrap transition-all duration-150',
                      active
                        ? 'bg-raised text-oat shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'
                        : 'text-oat-3 hover:bg-white/[0.03] hover:text-oat-2',
                    )}
                  >
                    <span>{label}</span>
                    {count !== null ? (
                      <span
                        className={cx(
                          'num rounded-full px-1.5 py-0.5 text-[0.6875rem] leading-none',
                          active ? 'bg-white/[0.08] text-oat' : 'bg-white/[0.04] text-oat-3',
                        )}
                      >
                        {count}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </nav>
            {tab === 'slots' ? <SlotsTable {...tableProps} /> : null}
            {tab === 'options' ? <OptionsTable {...tableProps} /> : null}
            {tab === 'activity' ? <ActivityList snapshot={snapshot} now={now} /> : null}
            {tab === 'yield' ? <YieldTab snapshot={snapshot} /> : null}
            {tab === 'ens' ? <EnsTab snapshot={snapshot} /> : null}
          </section>
        </div>

        {/* Right Sticky Double-Bezel Trade Studio */}
        <aside className="space-y-4 lg:sticky lg:top-20" aria-label="Trade">
          <div className="rounded-[1.25rem] border border-white/[0.08] bg-white/[0.02] p-1.5 shadow-[0_28px_60px_-20px_rgba(0,0,0,0.85)]">
            <div className="rounded-[calc(1.25rem-0.375rem)] bg-surface p-4.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] sm:p-5">
              <Segmented label="Action" value={mode} onChange={onMode} options={panelOptions} />

              <div className="mt-4">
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
                    onDeposit={() => onMode('deposit')}
                    onOpenTestnet={snapshot.demo ? () => onMode('testnet') : undefined}
                  />
                ) : mode === 'deposit' ? (
                  <DepositPanel snapshot={snapshot} account={account} wallet={wallet} onCreated={select} />
                ) : (
                  <DemoControls snapshot={snapshot} account={account} wallet={wallet} />
                )}
              </div>
            </div>
          </div>

          <AccountBlock snapshot={snapshot} account={account} wallet={wallet} />
        </aside>
      </div>

      {/* Visual "How Vise Works" Modal */}
      {showGuide ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="guide-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-md"
          onClick={onCloseGuide}
        >
          <div
            className="w-full max-w-2xl rounded-2xl border border-white/[0.12] bg-surface p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <Badge tone="oat">Protocol Guide</Badge>
                <h2 id="guide-modal-title" className="mt-2 text-xl font-bold text-oat">
                  How Vise 0DTE Options Work
                </h2>
                <p className="mt-1 text-xs leading-5 text-oat-2">
                  Vise turns idle out-of-range Uniswap v4 LP positions into fully collateralized, fixed-premium options with zero liquidation risk.
                </p>
              </div>
              <button
                type="button"
                onClick={onCloseGuide}
                className="shrink-0 whitespace-nowrap rounded-lg border border-white/[0.08] px-2.5 py-1 text-xs text-oat-2 hover:bg-white/[0.06] hover:text-oat"
              >
                Close ✕
              </button>
            </div>

            <ol className="mt-5 grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
              <StepItem
                step={1}
                done={hasWallet}
                title="Connect a wallet"
                hint="Select Anvil Test Account in the top-right bar for instant 1-click signing."
              />
              <StepItem
                step={2}
                done={hasFunds}
                title="Mint mock tokens"
                hint="Grab 10 mWETH + 30,000 mUSDC from the free Testnet Faucet."
                onClick={
                  snapshot.demo
                    ? () => {
                        onMode('testnet');
                        onCloseGuide();
                      }
                    : undefined
                }
              />
              <StepItem
                step={3}
                done={hasBought}
                title="Simulate P&L & buy option"
                hint="Pick a Call (bullish) or Put (bearish), test payouts on the P&L curve, and pay one fixed upfront premium."
                onClick={() => {
                  onMode('quote');
                  onCloseGuide();
                }}
              />
              <StepItem
                step={4}
                done={hasSettled}
                title="Shock spot & settle"
                hint="Use Shock spot (−5% / +5%) to push your option in the money, then settle after expiry to earn the 2% keeper bounty."
                onClick={
                  snapshot.demo
                    ? () => {
                        onMode('testnet');
                        onCloseGuide();
                      }
                    : undefined
                }
              />
            </ol>
          </div>
        </div>
      ) : null}
    </main>
  );
}

function StepItem({
  step,
  done,
  title,
  hint,
  onClick,
}: {
  step: number;
  done: boolean;
  title: string;
  hint: string;
  onClick?: () => void;
}) {
  const content = (
    <>
      <div className="flex items-center gap-2">
        <span
          className={cx(
            'num flex size-5 shrink-0 items-center justify-center rounded-full border text-[0.6875rem] font-semibold',
            done ? 'border-itm/50 bg-itm/15 text-itm' : 'border-white/[0.12] bg-canvas text-oat-3',
          )}
        >
          {done ? '✓' : step}
        </span>
        <span className={cx('font-semibold', done ? 'text-itm' : 'text-oat')}>{title}</span>
      </div>
      <span className="mt-1.5 block pl-7 leading-5 text-oat-3">{hint}</span>
    </>
  );

  if (onClick) {
    return (
      <li>
        <button
          type="button"
          onClick={onClick}
          className="h-full w-full rounded-xl border border-white/[0.08] bg-canvas/70 p-3.5 text-left transition-all hover:border-iris/50 hover:bg-white/[0.04]"
        >
          {content}
        </button>
      </li>
    );
  }
  return <li className="rounded-xl border border-white/[0.08] bg-canvas/70 p-3.5">{content}</li>;
}

function WalletControl({ chainId, blockNumber }: { chainId: number; blockNumber?: string }) {
  const { address, chainId: walletChainId, status } = useConnection();
  const connectors = useConnectors();
  const connect = useConnect();
  const { mutate: disconnect } = useDisconnect();
  const { mutate: switchChain } = useSwitchChain();
  const [open, setOpen] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  const chain = chainFor(chainId);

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
            className="h-8 rounded-lg border-clamped/50 bg-clamped/10 px-3 text-xs text-clamped hover:border-clamped hover:bg-clamped/20"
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
          className="flex h-8 items-center gap-2 rounded-lg border border-white/[0.1] bg-white/[0.03] px-3 text-xs font-medium text-oat transition-colors hover:border-white/[0.2] hover:bg-white/[0.06]"
        >
          <span aria-hidden className={cx('size-1.5 rounded-full', wrongChain ? 'bg-clamped' : 'bg-itm')} />
          <span className="num">{shortAddress(address)}</span>
          <span aria-hidden className="text-[0.625rem] text-oat-3">▾</span>
        </button>

        {open ? (
          <div
            role="menu"
            className="absolute top-full right-0 z-30 mt-2 w-56 overflow-hidden rounded-xl border border-white/[0.1] bg-raised p-1.5 shadow-2xl"
          >
            <div className="border-b border-white/[0.06] px-3 py-2 text-xs">
              <div className="text-[0.6875rem] text-oat-3">Network</div>
              <div className="mt-0.5 flex items-center justify-between font-medium text-oat">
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
                className="mt-1 block h-9 w-full rounded-lg px-3 text-left text-xs font-medium text-clamped transition-colors hover:bg-white/[0.06]"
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
              className="mt-1 block h-9 w-full rounded-lg px-3 text-left text-xs font-medium text-danger transition-colors hover:bg-danger/10"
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
    connector.type === 'mock' ? 'Anvil Test Account (Instant)' : connector.id === 'injected' ? 'Browser Wallet' : connector.name;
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
        variant="primary"
        className="h-8 w-auto rounded-lg px-3.5 text-xs"
        aria-expanded={open}
        aria-haspopup="menu"
        disabled={connect.isPending}
        onClick={() => setOpen((value) => !value)}
      >
        {connect.isPending ? 'Connecting…' : 'Connect Wallet'}
      </Button>
      {open ? (
        <div
          role="menu"
          className="absolute top-full right-0 z-30 mt-2 w-64 overflow-hidden rounded-xl border border-white/[0.1] bg-raised p-1.5 shadow-2xl"
        >
          {offered.map((connector) => (
            <button
              key={connector.uid}
              type="button"
              role="menuitem"
              className="block h-10 w-full rounded-lg px-3 text-left text-[0.8125rem] font-medium text-oat transition-colors duration-150 hover:bg-white/[0.08]"
              onClick={() => connect.mutate({ connector }, { onSuccess: () => setOpen(false) })}
            >
              {nameOf(connector)}
            </button>
          ))}
          {failure ? <p className="mt-1 border-t border-white/[0.08] px-3 py-2 text-xs leading-5 text-danger">{failure}</p> : null}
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
  const waiting = { checking: 'Simulating transaction…', wallet: 'Confirm in your wallet…', pending: 'Waiting for block…' };
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed right-4 bottom-4 left-4 z-40 mx-auto flex max-w-2xl flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl border border-white/[0.12] bg-raised/95 px-4 py-3 text-[0.8125rem] shadow-2xl backdrop-blur-xl sm:right-6 sm:left-6"
    >
      <span
        aria-hidden
        className={cx(
          'size-2.5 shrink-0 rounded-full',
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
      <div className="t-card p-6">
        <h1 className="text-xl font-semibold text-oat">Could not read the pool</h1>
        <p className="mt-3 text-sm leading-6 text-oat-2">{error.message}</p>
        <p className="mt-3 text-xs leading-5 text-oat-3">
          Check <code className="num text-oat">RPC_URL</code>, <code className="num text-oat">CHAIN_ID</code>,{' '}
          <code className="num text-oat">VISE_HOOK_ADDRESS</code> and <code className="num text-oat">VISE_POOL_ID</code> in <code className="num text-oat">.env</code>.
        </p>
        <p className="num mt-5 border-t border-white/[0.08] pt-3 text-xs text-oat-3">{error.code} · retrying every 3 seconds</p>
      </div>
    </main>
  );
}

function Loading() {
  return (
    <main className="mx-auto max-w-[1460px] px-4 py-5 sm:px-6 lg:px-8" aria-busy="true" aria-label="Reading the pool">
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_410px]">
        <div className="space-y-5">
          <Skeleton className="h-80 w-full rounded-2xl" />
          <Skeleton className="h-64 w-full rounded-2xl" />
        </div>
        <Skeleton className="h-[540px] w-full rounded-2xl" />
      </div>
    </main>
  );
}
