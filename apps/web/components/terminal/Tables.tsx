'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AGENT_RECORD_KEYS, POOL_RECORD_KEYS, frameOf, tickToPrice, type Activity, type EnsRecords, type Option, type Slot } from '@vise-protocol/sdk';
import { useState } from 'react';
import { ago, amount, countdown, percent, precise, price, rounded, shortAddress, tenor } from '@/lib/format';
import type { Snapshot } from '@/lib/server';
import { lpYield } from '@/lib/yield';
import { api, type ApiError } from './hooks';
import { Badge, Button, Notice, Skeleton, TxLink, cx } from './ui';

const TH =
  'h-10 px-2.5 text-left text-[0.6875rem] font-semibold uppercase tracking-wider whitespace-nowrap text-oat-3 first:pl-4 last:pr-4 sm:first:pl-5 sm:last:pr-5';
const TD = 'h-12 px-2.5 whitespace-nowrap first:pl-4 last:pr-4 sm:first:pl-5 sm:last:pr-5';
const CODE = 'num whitespace-nowrap rounded bg-white/[0.06] px-1.5 py-0.5 text-[0.75rem] text-oat';
const kindName = (kind: Slot['optionType']) => (kind === 'CALL' ? 'Call' : kind === 'PUT' ? 'Put' : 'n/a');

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="px-5 py-12 text-center text-sm text-oat-2">{children}</p>;
}

function Swatch({ className }: { className: string }) {
  return <span aria-hidden className={cx('mr-2 inline-block size-2 shrink-0 rounded-full', className)} />;
}

type SlotsProps = {
  snapshot: Snapshot;
  selectedId: number | null;
  onSelect: (slotId: number) => void;
  address: string | undefined;
  now: number;
};

type SlotFilter = 'all' | 'available' | 'CALL' | 'PUT';

export function SlotsTable({ snapshot, selectedId, onSelect, address, now }: SlotsProps) {
  const { pool, slots, options } = snapshot;
  const [filter, setFilter] = useState<SlotFilter>('all');

  if (slots.length === 0) {
    return <Empty>No slots yet. Switch to Provide LP on the right to create the first option slot.</Empty>;
  }

  const rank = { AVAILABLE: 0, LOCKED: 1, IN_RANGE: 2, CLOSED: 3 };
  const ordered = [...slots].sort((a, b) => rank[a.status] - rank[b.status] || a.strikePrice - b.strikePrice);
  const filtered = ordered.filter((slot) => {
    if (filter === 'available') return slot.status === 'AVAILABLE';
    if (filter === 'CALL') return slot.optionType === 'CALL';
    if (filter === 'PUT') return slot.optionType === 'PUT';
    return true;
  });

  const filters: { id: SlotFilter; label: string; count: number }[] = [
    { id: 'all', label: 'All', count: slots.length },
    { id: 'available', label: 'Available', count: slots.filter((s) => s.status === 'AVAILABLE').length },
    { id: 'CALL', label: 'Calls', count: slots.filter((s) => s.optionType === 'CALL').length },
    { id: 'PUT', label: 'Puts', count: slots.filter((s) => s.optionType === 'PUT').length },
  ];

  return (
    <div>
      {/* Quick filter pills */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] px-5 py-2.5">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter slots">
          {filters.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={filter === item.id}
              onClick={() => setFilter(item.id)}
              className={cx(
                'flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-all duration-150',
                filter === item.id
                  ? 'border-white/25 bg-raised text-oat'
                  : 'border-white/[0.08] bg-transparent text-oat-3 hover:border-white/[0.18] hover:text-oat',
              )}
            >
              <span>{item.label}</span>
              <span className="num text-[0.6875rem] opacity-75">{item.count}</span>
            </button>
          ))}
        </div>
        <span className="hidden text-xs text-oat-3 sm:inline">Select a strike to load quote</span>
      </div>

      {filtered.length === 0 ? (
        <Empty>No slots match this filter. Try switching back to All.</Empty>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-[0.8125rem]">
            <thead>
              <tr className="border-b border-white/[0.06] bg-white/[0.015]">
                <th className={TH}>Slot</th>
                <th className={TH}>Side</th>
                <th className={cx(TH, 'text-right')}>Strike</th>
                <th className={cx(TH, 'hidden text-right sm:table-cell')}>Distance</th>
                <th className={cx(TH, 'text-right')}>Collateral</th>
                <th className={cx(TH, 'pl-4')}>Status</th>
                <th className={cx(TH, 'hidden text-right 2xl:table-cell')}>Earned</th>
                <th className={cx(TH, 'text-right')} />
              </tr>
            </thead>
            <tbody>
              {filtered.map((slot) => {
                const selected = slot.id === selectedId;
                const option = options.find((candidate) => candidate.id === slot.activeOptionId);
                const itm = option?.live ? BigInt(option.live.buyerPayoff) > 0n : false;
                const mine = address !== undefined && slot.lpOwner.toLowerCase() === address.toLowerCase();
                const side = slot.optionType ?? options.findLast((candidate) => candidate.slotId === slot.id)?.optionType ?? null;
                return (
                  <tr
                    key={slot.id}
                    aria-current={selected ? 'true' : undefined}
                    onClick={() => onSelect(slot.id)}
                    className={cx(
                      'group cursor-pointer border-t border-white/[0.05] transition-colors duration-150',
                      selected ? 'bg-white/[0.045] text-oat' : 'text-oat-2 hover:bg-white/[0.025] hover:text-oat',
                      slot.status === 'CLOSED' && !selected && 'opacity-60',
                    )}
                  >
                    <td className={TD}>
                      <button type="button" className="num flex items-center gap-1.5" aria-pressed={selected} onClick={() => onSelect(slot.id)}>
                        <span className="font-semibold text-oat">#{slot.id}</span>
                        {mine ? <span className="rounded bg-white/[0.06] px-1.5 py-0.5 text-[0.625rem] font-medium text-oat-3">LP</span> : null}
                      </button>
                    </td>
                    <td className={TD}>
                      {side ? (
                        <Badge tone={side === 'CALL' ? 'call' : 'put'}>
                          {side === 'CALL' ? '↑ CALL' : '↓ PUT'}
                        </Badge>
                      ) : (
                        <span className="text-oat-3">n/a</span>
                      )}
                    </td>
                    <td className={cx(TD, 'num text-right font-semibold text-oat')}>
                      {price(slot.strikePrice)}
                    </td>
                    <td className={cx(TD, 'num hidden text-right text-oat-2 sm:table-cell')}>
                      {slot.otmPercent === null
                        ? '—'
                        : `${side === 'CALL' ? '+' : '−'}${percent(Math.abs(slot.otmPercent))}`}
                    </td>
                    <td className={cx(TD, 'num text-right')}>
                      {slot.collateral ? (
                        <>
                          {rounded(slot.collateral.amount, slot.collateral.token.decimals)}{' '}
                          <span className="text-xs text-oat-3">{slot.collateral.token.symbol}</span>
                        </>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className={cx(TD, 'pl-4')}>
                      {slot.status === 'AVAILABLE' ? (
                        <span className="inline-flex items-center font-medium text-oat">
                          <Swatch className="bg-[#b695db]" />
                          Available
                        </span>
                      ) : slot.status === 'LOCKED' ? (
                        option && option.expiry <= now ? (
                          <span className="inline-flex items-center font-medium text-clamped">
                            <Swatch className="bg-clamped" />
                            Expired · Settle
                          </span>
                        ) : (
                          <span className="inline-flex items-center">
                            <Swatch className={itm ? 'bg-itm' : 'bg-clamped'} />
                            <span className={cx('font-medium', itm ? 'text-itm' : 'text-clamped')}>{itm ? 'ITM' : 'Active'}</span>
                            {option ? <span className="num ml-1.5 hidden text-oat-3 sm:inline">{countdown(option.expiry - now)}</span> : null}
                          </span>
                        )
                      ) : slot.status === 'IN_RANGE' ? (
                        <span className="inline-flex items-center">
                          <Swatch className="bg-slate-400" />
                          In range
                        </span>
                      ) : (
                        <span className="text-oat-3">Closed</span>
                      )}
                    </td>
                    <td className={cx(TD, 'num hidden text-right 2xl:table-cell')}>
                      {amount(slot.totalPremiumEarned, pool.quote.decimals)}
                    </td>
                    <td className={cx(TD, 'text-right')}>
                      {selected ? (
                        <span className="inline-flex items-center rounded-lg border border-white/20 bg-white/[0.08] px-2.5 py-1 text-[0.6875rem] font-semibold text-oat">
                          Selected
                        </span>
                      ) : (
                        <span className="inline-flex items-center rounded-lg border border-white/[0.08] px-2.5 py-1 text-[0.6875rem] font-medium text-oat-2 transition-colors group-hover:border-white/[0.22] group-hover:bg-white/[0.05] group-hover:text-oat">
                          {slot.status === 'AVAILABLE' ? 'Trade' : 'View'}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function optionStatus(option: Option, now: number): React.ReactNode {
  if (option.status === 'SETTLED_ITM') return <Badge tone="itm">Settled ITM</Badge>;
  if (option.status === 'SETTLED_OTM') return <Badge tone="neutral">Settled OTM</Badge>;
  if (option.expiry > now) {
    const itm = option.live ? BigInt(option.live.buyerPayoff) > 0n : false;
    return (
      <span className="inline-flex items-center gap-2">
        <Badge tone={itm ? 'itm' : 'clamped'}>{itm ? 'ITM' : 'Live'}</Badge>
        <span className="num text-oat-2">{countdown(option.expiry - now)}</span>
      </span>
    );
  }
  return <Badge tone="clamped">Expired · Settle</Badge>;
}

export function OptionsTable({ snapshot, selectedId, onSelect, address, now }: SlotsProps) {
  const { pool, options } = snapshot;
  if (options.length === 0) {
    return <Empty>No options yet. Pick an open strike above and buy your first fixed-premium option.</Empty>;
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-[0.8125rem]">
        <thead>
          <tr className="border-b border-white/[0.06] bg-white/[0.015]">
            <th className={TH}>Option</th>
            <th className={TH}>Side</th>
            <th className={cx(TH, 'text-right')}>Strike</th>
            <th className={cx(TH, 'hidden text-right 2xl:table-cell')}>Collateral</th>
            <th className={cx(TH, 'text-right')}>Premium</th>
            <th className={cx(TH, 'hidden pl-4 md:table-cell')}>Buyer</th>
            <th className={TH}>Status</th>
          </tr>
        </thead>
        <tbody>
          {[...options].reverse().map((option) => {
            const selected = option.slotId === selectedId;
            const mine = address !== undefined && option.buyer.toLowerCase() === address.toLowerCase();
            return (
              <tr
                key={option.id}
                onClick={() => onSelect(option.slotId)}
                className={cx(
                  'cursor-pointer border-t border-white/[0.05] transition-colors duration-150',
                  selected ? 'bg-white/[0.045] text-oat' : 'text-oat-2 hover:bg-white/[0.025] hover:text-oat',
                )}
              >
                <td className={TD}>
                  <button
                    type="button"
                    className="num font-semibold text-oat"
                    onClick={() => onSelect(option.slotId)}
                    aria-label={`Option ${option.id}, show slot ${option.slotId}`}
                  >
                    #{option.id}
                  </button>
                </td>
                <td className={TD}>
                  <Badge tone={option.optionType === 'CALL' ? 'call' : 'put'}>
                    {option.optionType === 'CALL' ? '↑ CALL' : '↓ PUT'}
                  </Badge>
                </td>
                <td className={cx(TD, 'num text-right font-semibold text-oat')}>
                  {price(option.strikePrice)}
                </td>
                <td className={cx(TD, 'num hidden text-right 2xl:table-cell')}>
                  {rounded(option.collateral.amount, option.collateral.token.decimals)}{' '}
                  <span className="text-xs text-oat-3">{option.collateral.token.symbol}</span>
                </td>
                <td className={cx(TD, 'num text-right')}>
                  {precise(option.premiumPaid, pool.quote.decimals)}{' '}
                  <span className="text-xs text-oat-3">{pool.quote.symbol}</span>
                </td>
                <td className={cx(TD, 'num hidden pl-4 md:table-cell')}>
                  <span className="inline-flex items-center gap-1.5">
                    <span>{shortAddress(option.buyer)}</span>
                    {mine ? <span className="rounded bg-white/[0.07] px-1.5 py-0.5 font-sans text-[0.625rem] font-medium text-oat">You</span> : null}
                  </span>
                </td>
                <td className={TD}>{optionStatus(option, now)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function describe(entry: Activity, snapshot: Snapshot): string {
  const { pool, options } = snapshot;
  const a = entry.args;
  const frame = frameOf(pool);
  const quote = (raw: unknown) => `${precise(String(raw), pool.quote.decimals)} ${pool.quote.symbol}`;
  const who = (value: unknown) => shortAddress(String(value));
  const tokenAt = (address: unknown) =>
    String(address).toLowerCase() === pool.base.address.toLowerCase() ? pool.base : pool.quote;
  const collateralOf = (optionId: unknown) => options.find((option) => String(option.id) === String(optionId))?.collateral.token;

  switch (entry.event) {
    case 'SlotCreated': {
      const edges = [tickToPrice(Number(a.tickLower), frame), tickToPrice(Number(a.tickUpper), frame)];
      return `Slot ${a.slotId} deposited by ${who(a.lpOwner)}, ${price(Math.min(...edges))} to ${price(Math.max(...edges))} ${pool.quote.symbol}`;
    }
    case 'OptionPurchased':
      return `Option ${a.optionId} bought on slot ${a.slotId} by ${who(a.buyer)} for ${quote(a.premiumQuote)}`;
    case 'OptionSettled': {
      const token = collateralOf(a.optionId);
      const units = (raw: unknown) => (token ? `${amount(String(raw), token.decimals, 4)} ${token.symbol}` : String(raw));
      return `Option ${a.optionId} settled ${Number(a.status) === 2 ? 'in the money' : 'out of the money'} at TWAP ${price(tickToPrice(Number(a.settlementTwapTick), frame))}: buyer ${units(a.buyerPayoff)}, LP ${units(a.lpReturn)}`;
    }
    case 'SettlementSwapped':
      return `Option ${a.optionId} payoff sold through the pool: ${amount(String(a.baseSold), pool.base.decimals, 4)} ${pool.base.symbol} for ${quote(a.quoteOut)}`;
    case 'OracleUpdated':
      return `A swap moved spot to ${price(tickToPrice(Number(a.spotTick), frame))} ${pool.quote.symbol}`;
    case 'SlotWithdrawn':
      return `Slot ${a.slotId} withdrawn by ${who(a.lpOwner)}`;
    case 'PremiumsClaimed':
      return `${who(a.account)} claimed ${quote(a.amount)} of premiums`;
    case 'UnlockedClaimed': {
      const token = tokenAt(a.currency);
      return `${who(a.account)} claimed ${amount(String(a.amount), token.decimals, 4)} ${token.symbol} of released collateral`;
    }
    case 'PoolConfigured':
      return 'Pool allowlisted on the hook';
    case 'PauseSet':
      return a.paused ? 'The guardian paused new deposits and purchases' : 'The guardian resumed deposits and purchases';
    default:
      return entry.event;
  }
}

export function ActivityList({ snapshot, now }: { snapshot: Snapshot; now: number }) {
  const { activity, activityError, activityFromBlock, explorerUrl } = snapshot;
  return (
    <div>
      {activityError ? (
        <div className="px-5 pt-4">
          <Notice tone="warn">The event scan failed: {activityError} Slots and options above are read directly and are still live.</Notice>
        </div>
      ) : null}
      {activity.length === 0 ? (
        <Empty>{activityError ? 'No events could be read.' : 'No events yet. Deposits, purchases, swaps and settlements appear here as they are mined.'}</Empty>
      ) : (
        <ol>
          {activity.map((entry) => (
            <li key={entry.id} className="grid grid-cols-[5rem_minmax(0,1fr)_auto] items-baseline gap-3 border-t border-white/[0.05] px-5 py-3 text-[0.8125rem] first:border-t-0">
              <time className="num text-xs whitespace-nowrap text-oat-3" dateTime={new Date(entry.time * 1000).toISOString()}>
                {ago(now - entry.time)}
              </time>
              <span className="text-oat">{describe(entry, snapshot)}</span>
              <TxLink hash={entry.txHash} explorerUrl={explorerUrl} />
            </li>
          ))}
        </ol>
      )}
      {activityFromBlock ? <p className="num border-t border-white/[0.06] px-5 py-2.5 text-xs text-oat-3">Events since block {activityFromBlock}</p> : null}
    </div>
  );
}

type EnsPayload = { pool: EnsRecords | null; agent: EnsRecords | null };

function RecordLedger({ title, envName, name, records, keys }: { title: string; envName: string; name: string | null; records: EnsRecords | null | undefined; keys: readonly string[] }) {
  return (
    <div className="min-w-0 rounded-xl border border-white/[0.06] bg-canvas/55 p-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-oat-3">{title}</h3>
        <span className="num text-xs text-oat-2">{name ?? 'Not configured'}</span>
      </div>
      {!name ? (
        <p className="mt-2.5 text-xs leading-6 text-oat-2">
          <code className={CODE}>{envName}</code> is not set. Register an ENS name, set the variable, and publish records via{' '}
          <code className={CODE}>npm run ens:records</code>.
        </p>
      ) : (
        <dl className="mt-3">
          {keys.map((key) => {
            const value = records?.records[key] ?? null;
            return (
              <div key={key} className="grid grid-cols-[10rem_minmax(0,1fr)] gap-3 border-t border-white/[0.06] py-2 text-xs">
                <dt className="num text-oat-2">{key}</dt>
                <dd className={cx('num min-w-0 truncate', value ? 'text-oat' : 'text-oat-3')} title={value ?? undefined}>
                  {records === undefined ? <Skeleton className="h-4 w-32" /> : (value ?? 'no record')}
                </dd>
              </div>
            );
          })}
          {records?.error ? (
            <div className="mt-2">
              <Notice tone="warn">{records.error}</Notice>
            </div>
          ) : null}
        </dl>
      )}
    </div>
  );
}

export function EnsTab({ snapshot }: { snapshot: Snapshot }) {
  const queryClient = useQueryClient();
  const [refreshing, setRefreshing] = useState(false);
  const ens = useQuery<EnsPayload, ApiError>({ queryKey: ['ens'], queryFn: () => api<EnsPayload>('/api/v1/ens'), staleTime: 30_000 });
  const { deployment, agentAddress, pool } = snapshot;
  const origin = typeof window === 'undefined' ? '' : window.location.origin;

  const refresh = async () => {
    setRefreshing(true);
    try {
      queryClient.setQueryData(['ens'], await api<EnsPayload>('/api/v1/ens?refresh=1'));
    } catch {
      await ens.refetch();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className="p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-[62ch] text-xs leading-6 text-oat-2">
          {deployment.source === 'ens' ? (
            'The hook and pool on this page were resolved from the pool name’s ENS text records.'
          ) : (
            <>
              Resolved from <code className={CODE}>VISE_HOOK_ADDRESS</code> and <code className={CODE}>VISE_POOL_ID</code>. Once ENS text records are published, they take precedence automatically.
            </>
          )}
        </p>
        <Button onClick={refresh} disabled={refreshing || ens.isLoading}>
          {refreshing ? 'Refreshing…' : 'Refresh ENS records'}
        </Button>
      </div>
      {ens.isError ? (
        <div className="mt-4">
          <Notice tone="error">{ens.error.message}</Notice>
        </div>
      ) : null}

      <div className="mt-5 grid gap-4 xl:grid-cols-2">
        <RecordLedger title="Pool ENS" envName="ENS_POOL_NAME" name={deployment.poolEnsName} records={ens.data?.pool} keys={POOL_RECORD_KEYS} />
        <RecordLedger title="Agent ENS" envName="ENS_AGENT_NAME" name={deployment.agentEnsName} records={ens.data?.agent} keys={AGENT_RECORD_KEYS} />
      </div>

      <h3 className="mt-6 text-xs font-semibold uppercase tracking-wider text-oat-3">MCP &amp; Contract Endpoints</h3>
      <dl className="mt-2.5 divide-y divide-white/[0.06] rounded-xl border border-white/[0.06] bg-canvas/55 px-4">
        {(
          [
            ['MCP (Streamable HTTP)', `${origin}/api/mcp`],
            ['Quote API (POST)', `${origin}/api/v1/quote`],
            ['ViseHook Contract', pool.hook],
            ['Uniswap v4 Pool ID', pool.poolId],
            ['Server Agent Wallet', agentAddress ?? 'Not configured'],
          ] as const
        ).map(([label, value]) => (
          <div key={label} className="grid grid-cols-[10.5rem_minmax(0,1fr)_auto] items-center gap-3 py-2.5 text-xs">
            <dt className="whitespace-nowrap text-oat-2">{label}</dt>
            <dd className="num min-w-0 truncate text-oat" title={value}>
              {value}
            </dd>
            <CopyButton text={value} />
          </div>
        ))}
      </dl>
    </div>
  );
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard?.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
      className="shrink-0 rounded-md border border-white/[0.08] bg-white/[0.03] px-2.5 py-1 text-[0.6875rem] font-medium text-oat-2 transition-colors hover:border-white/[0.2] hover:text-oat"
    >
      {copied ? 'Copied' : 'Copy'}
    </button>
  );
}

export function YieldTab({ snapshot }: { snapshot: Snapshot }) {
  const { pool, slots, options } = snapshot;
  const report = lpYield(pool, slots, options);
  if (report.optionsSold === 0) {
    return <Empty>No premiums paid yet. When an option is bought, 94% of its premium is credited to the slot&apos;s LP and listed here.</Empty>;
  }
  const fmt = (raw: string) => precise(raw, pool.quote.decimals);
  return (
    <div>
      <p className="px-5 py-3.5 text-sm text-oat">
        LPs have earned <span className="num font-semibold text-itm">{fmt(report.premiumsEarned)} {pool.quote.symbol}</span> across {report.optionsSold}{' '}
        {report.optionsSold === 1 ? 'option' : 'options'} in this pool.
      </p>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-[0.8125rem]">
          <thead>
            <tr className="border-y border-white/[0.06] bg-white/[0.015]">
              <th className={TH}>Option</th>
              <th className={cx(TH, 'hidden sm:table-cell')}>Side</th>
              <th className={TH}>Duration</th>
              <th className={cx(TH, 'text-right')}>Premium</th>
              <th className={cx(TH, 'text-right')}>LP Share (94%)</th>
              <th className={cx(TH, 'hidden text-right sm:table-cell')}>Yield / Collateral</th>
            </tr>
          </thead>
          <tbody>
            {[...report.options].reverse().map((row) => (
              <tr key={row.optionId} className="border-t border-white/[0.05] text-oat-2">
                <td className={cx(TD, 'num font-medium text-oat')}>#{row.optionId}</td>
                <td className={cx(TD, 'hidden sm:table-cell')}>
                  <Badge tone={row.optionType === 'CALL' ? 'call' : 'put'}>{kindName(row.optionType)}</Badge>
                </td>
                <td className={TD}>{tenor(row.durationSeconds)}</td>
                <td className={cx(TD, 'num text-right')}>
                  {fmt(row.premiumPaid)} <span className="text-xs text-oat-3">{pool.quote.symbol}</span>
                </td>
                <td className={cx(TD, 'num text-right font-semibold text-itm')}>
                  {fmt(row.lpShare)} <span className="text-xs font-normal text-oat-3">{pool.quote.symbol}</span>
                </td>
                <td className={cx(TD, 'num hidden text-right sm:table-cell')}>{percent(row.premiumOverNotionalPercent, 4)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="border-t border-white/[0.06] px-5 py-3 text-xs leading-5 text-oat-2/80">
        Realized upfront premiums paid in this pool for each option&apos;s duration.
      </p>
    </div>
  );
}
