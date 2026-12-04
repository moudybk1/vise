'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AGENT_RECORD_KEYS, POOL_RECORD_KEYS, frameOf, tickToPrice, type Activity, type EnsRecords, type Option, type Slot } from '@vise-protocol/sdk';
import { useState } from 'react';
import { ago, amount, countdown, percent, precise, price, rounded, shortAddress, tenor } from '@/lib/format';
import type { Snapshot } from '@/lib/server';
import { lpYield } from '@/lib/yield';
import { api, type ApiError } from './hooks';
import { Badge, Button, Notice, Skeleton, TxLink, cx } from './ui';

const TH = 'label h-10 px-3 text-left font-normal whitespace-nowrap text-oat-3 first:pl-0 last:pr-0';
const TD = 'h-12 px-3 whitespace-nowrap first:pl-0 last:pr-0';
const CODE = 'num whitespace-nowrap text-[0.8125rem] text-oat';
const SIDE = 'label text-oat';
const kindName = (kind: Slot['optionType']) => (kind === 'CALL' ? 'Call' : kind === 'PUT' ? 'Put' : 'n/a');

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="border-b border-line py-12 text-center text-oat-2">{children}</p>;
}

function Swatch({ className }: { className: string }) {
  return <span aria-hidden className={cx('mr-2 inline-block size-1.5 shrink-0 rounded-full', className)} />;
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
    return <Empty>No slots yet. Open Provide liquidity on the right to create the first option slot.</Empty>;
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
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 py-3 text-[0.8125rem]" role="group" aria-label="Filter slots">
        {filters.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={filter === item.id}
            onClick={() => setFilter(item.id)}
            className={cx('transition-colors duration-150', filter === item.id ? 'text-oat' : 'text-oat-3 hover:text-oat')}
          >
            {item.label} <span className="num text-xs text-oat-3">{item.count}</span>
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <Empty>No slots match this filter. Try switching back to All.</Empty>
      ) : (
        <div className="fade-x overflow-x-auto">
          <table className="w-full border-collapse text-[0.8125rem]">
            <thead>
              <tr className="border-y border-line">
                <th className={cx(TH, 'first:pl-7')}>Slot</th>
                <th className={TH}>Side</th>
                <th className={cx(TH, 'text-right')}>Strike</th>
                <th className={cx(TH, 'hidden text-right sm:table-cell lg:hidden xl:table-cell')}>Distance</th>
                <th className={cx(TH, 'hidden text-right sm:table-cell')}>Collateral</th>
                <th className={TH}>Status</th>
                <th className={cx(TH, 'hidden text-right 2xl:table-cell')}>Earned</th>
                <th className={cx(TH, 'hidden text-right sm:table-cell lg:hidden xl:table-cell')} />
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
                      'group cursor-pointer border-b border-line transition-colors duration-150',
                      selected ? 'bg-surface text-oat' : 'text-oat-2 hover:bg-surface/60 hover:text-oat',
                    )}
                  >
                    <td className={TD}>
                      <button type="button" className="num flex items-center gap-2.5 pl-3" aria-pressed={selected} onClick={() => onSelect(slot.id)}>
                        <span aria-hidden className={cx('size-1.5 rounded-full', selected ? 'bg-iris-2' : 'bg-transparent')} />
                        <span className="text-oat">{slot.id}</span>
                        {mine ? <span className="label text-iris-2">Yours</span> : null}
                      </button>
                    </td>
                    <td className={TD}>
                      {side ? (
                        <span className={SIDE}>{kindName(side)}</span>
                      ) : (
                        <span className="text-oat-3">n/a</span>
                      )}
                    </td>
                    <td className={cx(TD, 'num text-right text-oat')}>
                      {price(slot.strikePrice)}
                    </td>
                    <td className={cx(TD, 'num hidden text-right text-oat-2 sm:table-cell lg:hidden xl:table-cell')}>
                      {slot.otmPercent === null
                        ? '—'
                        : // Strike relative to spot: a locked Call in the money sits below spot.
                          `${(slot.optionType === 'CALL' ? slot.otmPercent : -slot.otmPercent) >= 0 ? '+' : '−'}${percent(Math.abs(slot.otmPercent))}`}
                    </td>
                    <td className={cx(TD, 'num hidden text-right sm:table-cell')}>
                      {slot.collateral ? (
                        <>
                          {rounded(slot.collateral.amount, slot.collateral.token.decimals)}{' '}
                          <span className="text-xs text-oat-3">{slot.collateral.token.symbol}</span>
                        </>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className={TD}>
                      {slot.status === 'AVAILABLE' ? (
                        <span className="inline-flex items-center text-oat">
                          <Swatch className="bg-oat" />
                          Open
                        </span>
                      ) : slot.status === 'LOCKED' ? (
                        option && option.expiry <= now ? (
                          <span className="inline-flex items-center text-clamped">
                            <Swatch className="bg-clamped" />
                            Expired, settle it
                          </span>
                        ) : (
                          <span className="inline-flex items-center">
                            <Swatch className={itm ? 'bg-itm' : 'bg-clamped'} />
                            <span className={itm ? 'text-itm' : 'text-clamped'}>{itm ? 'In the money' : 'Option live'}</span>
                            {option ? <span className="num ml-1.5 hidden text-oat-3 sm:inline">{countdown(option.expiry - now)}</span> : null}
                          </span>
                        )
                      ) : slot.status === 'IN_RANGE' ? (
                        <span className="inline-flex items-center">
                          <Swatch className="bg-tick" />
                          In range
                        </span>
                      ) : (
                        <span className="text-oat-3">Closed</span>
                      )}
                    </td>
                    <td className={cx(TD, 'num hidden text-right 2xl:table-cell')}>
                      {amount(slot.totalPremiumEarned, pool.quote.decimals)}
                    </td>
                    <td className={cx(TD, 'label hidden pr-3 text-right last:pr-3 sm:table-cell lg:hidden xl:table-cell', selected ? 'text-iris-2' : 'text-oat-3 opacity-0 transition-opacity duration-150 group-hover:opacity-100')}>
                      {selected ? 'Selected' : slot.status === 'AVAILABLE' ? 'Quote it' : 'View'}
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
  if (option.status === 'SETTLED_ITM') return <Badge tone="itm">Settled in the money</Badge>;
  if (option.status === 'SETTLED_OTM') return <Badge tone="neutral">Settled out of the money</Badge>;
  if (option.expiry > now) {
    const itm = option.live ? BigInt(option.live.buyerPayoff) > 0n : false;
    return (
      <span className="inline-flex items-center gap-2">
        <Badge tone={itm ? 'itm' : 'clamped'}>{itm ? 'In the money' : 'Live'}</Badge>
        <span className="num text-oat-2">{countdown(option.expiry - now)}</span>
      </span>
    );
  }
  return <Badge tone="clamped">Expired, settle it</Badge>;
}

export function OptionsTable({ snapshot, selectedId, onSelect, address, now }: SlotsProps) {
  const { pool, options } = snapshot;
  if (options.length === 0) {
    return <Empty>No options yet. Pick an open strike and buy the first fixed-premium option.</Empty>;
  }
  return (
    <div className="fade-x overflow-x-auto">
      <table className="w-full border-collapse text-[0.8125rem]">
        <thead>
          <tr className="border-y border-line">
            <th className={cx(TH, 'first:pl-3')}>Option</th>
            <th className={TH}>Side</th>
            <th className={cx(TH, 'text-right')}>Strike</th>
            <th className={cx(TH, 'hidden text-right 2xl:table-cell')}>Collateral</th>
            <th className={cx(TH, 'text-right')}>Premium</th>
            <th className={cx(TH, 'hidden md:table-cell')}>Buyer</th>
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
                  'cursor-pointer border-b border-line transition-colors duration-150',
                  selected ? 'bg-surface text-oat' : 'text-oat-2 hover:bg-surface/60 hover:text-oat',
                )}
              >
                <td className={TD}>
                  <button
                    type="button"
                    className="num pl-3 text-oat"
                    onClick={() => onSelect(option.slotId)}
                    aria-label={`Option ${option.id}, show slot ${option.slotId}`}
                  >
                    {option.id}
                  </button>
                </td>
                <td className={TD}>
                  <span className={SIDE}>{kindName(option.optionType)}</span>
                </td>
                <td className={cx(TD, 'num text-right text-oat')}>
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
                <td className={cx(TD, 'num hidden md:table-cell')}>
                  <span className="inline-flex items-center gap-1.5">
                    <span>{shortAddress(option.buyer)}</span>
                    {mine ? <span className="label text-iris-2">You</span> : null}
                  </span>
                </td>
                <td className={cx(TD, 'last:pr-3')}>{optionStatus(option, now)}</td>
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
        <div className="pt-4">
          <Notice tone="warn">The event scan failed: {activityError} Slots and options above are read directly and are still live.</Notice>
        </div>
      ) : null}
      {activity.length === 0 ? (
        <Empty>{activityError ? 'No events could be read.' : 'No events yet. Deposits, purchases, swaps and settlements appear here as they are mined.'}</Empty>
      ) : (
        <ol>
          {activity.map((entry) => (
            <li key={entry.id} className="grid grid-cols-[5rem_minmax(0,1fr)_auto] items-baseline gap-3 border-b border-line py-3 text-[0.8125rem]">
              <time className="num text-xs whitespace-nowrap text-oat-3" dateTime={new Date(entry.time * 1000).toISOString()}>
                {ago(now - entry.time)}
              </time>
              <span className="text-oat">{describe(entry, snapshot)}</span>
              <TxLink hash={entry.txHash} explorerUrl={explorerUrl} />
            </li>
          ))}
        </ol>
      )}
      {activityFromBlock ? <p className="label py-3 text-oat-3">Events since block {activityFromBlock}</p> : null}
    </div>
  );
}

type EnsPayload = { pool: EnsRecords | null; agent: EnsRecords | null };

function RecordLedger({ title, envName, name, records, keys }: { title: string; envName: string; name: string | null; records: EnsRecords | null | undefined; keys: readonly string[] }) {
  return (
    <div className="min-w-0">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-[0.9375rem] font-medium text-oat">{title}</h3>
        <span className="num text-xs text-oat-2">{name ?? 'Not configured'}</span>
      </div>
      {!name ? (
        <p className="mt-3 border-y border-line py-3 text-[0.8125rem] leading-6 text-oat-2">
          <code className={CODE}>{envName}</code> is not set. Register an ENS name, set the variable, and publish records via{' '}
          <code className={CODE}>npm run ens:records</code>.
        </p>
      ) : (
        <dl className="mt-3 border-b border-line">
          {keys.map((key) => {
            const value = records?.records[key] ?? null;
            return (
              <div key={key} className="grid grid-cols-[10rem_minmax(0,1fr)] gap-3 border-t border-line py-2.5 text-xs">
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
    <div className="pt-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-[62ch] text-[0.8125rem] leading-6 text-oat-2">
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

      <div className="mt-7 grid gap-x-10 gap-y-8 xl:grid-cols-2">
        <RecordLedger title="Pool name" envName="ENS_POOL_NAME" name={deployment.poolEnsName} records={ens.data?.pool} keys={POOL_RECORD_KEYS} />
        <RecordLedger title="Agent name" envName="ENS_AGENT_NAME" name={deployment.agentEnsName} records={ens.data?.agent} keys={AGENT_RECORD_KEYS} />
      </div>

      <h3 className="mt-9 text-[0.9375rem] font-medium text-oat">Endpoints and contracts</h3>
      <dl className="mt-3 divide-y divide-line border-y border-line">
        {(
          [
            ['MCP, Streamable HTTP', `${origin}/api/mcp`],
            ['Quote API, POST', `${origin}/api/v1/quote`],
            ['ViseHook contract', pool.hook],
            ['Uniswap v4 pool id', pool.poolId],
            ['Server agent wallet', agentAddress ?? 'Not configured'],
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
      className="label shrink-0 text-oat-3 transition-colors duration-150 hover:text-oat"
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
      <p className="py-4 text-oat-2">
        LPs have earned <span className="num text-oat">{fmt(report.premiumsEarned)} {pool.quote.symbol}</span> across {report.optionsSold}{' '}
        {report.optionsSold === 1 ? 'option' : 'options'} in this pool.
      </p>
      <div className="fade-x overflow-x-auto">
        <table className="w-full border-collapse text-[0.8125rem]">
          <thead>
            <tr className="border-y border-line">
              <th className={TH}>Option</th>
              <th className={cx(TH, 'hidden sm:table-cell')}>Side</th>
              <th className={TH}>Duration</th>
              <th className={cx(TH, 'text-right')}>Premium</th>
              <th className={cx(TH, 'text-right')}>To the LP, 94%</th>
              <th className={cx(TH, 'hidden text-right sm:table-cell')}>Premium / collateral</th>
            </tr>
          </thead>
          <tbody>
            {[...report.options].reverse().map((row) => (
              <tr key={row.optionId} className="border-b border-line text-oat-2">
                <td className={cx(TD, 'num text-oat')}>{row.optionId}</td>
                <td className={cx(TD, 'hidden sm:table-cell')}>
                  <span className={SIDE}>{kindName(row.optionType)}</span>
                </td>
                <td className={TD}>{tenor(row.durationSeconds)}</td>
                <td className={cx(TD, 'num text-right')}>
                  {fmt(row.premiumPaid)} <span className="text-xs text-oat-3">{pool.quote.symbol}</span>
                </td>
                <td className={cx(TD, 'num text-right text-oat')}>
                  {fmt(row.lpShare)} <span className="text-xs text-oat-3">{pool.quote.symbol}</span>
                </td>
                <td className={cx(TD, 'num hidden text-right sm:table-cell')}>{percent(row.premiumOverNotionalPercent, 4)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="py-3 text-[0.8125rem] leading-5 text-oat-3">Premiums actually paid in this pool, each for its option&apos;s duration.</p>
    </div>
  );
}
