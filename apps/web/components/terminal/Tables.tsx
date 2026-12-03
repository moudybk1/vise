'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AGENT_RECORD_KEYS, POOL_RECORD_KEYS, frameOf, tickToPrice, type Activity, type EnsRecords, type Option, type Slot } from '@vise-protocol/sdk';
import { useState } from 'react';
import { ago, amount, countdown, percent, precise, price, rounded, shortAddress, tenor } from '@/lib/format';
import type { Snapshot } from '@/lib/server';
import { lpYield } from '@/lib/yield';
import { api, type ApiError } from './hooks';
import { Button, Notice, Skeleton, TxLink, cx } from './ui';

const TH = 'label h-9 px-2 sm:px-3 text-left font-normal text-oat-3 first:pl-4 last:pr-4 sm:first:pl-6 sm:last:pr-6';
const TD = 'h-10 px-2 sm:px-3 first:pl-4 last:pr-4 sm:first:pl-6 sm:last:pr-6';
const kindName = (kind: Slot['optionType']) => (kind === 'CALL' ? 'Call' : kind === 'PUT' ? 'Put' : 'n/a');

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="px-4 py-10 text-[0.8125rem] leading-5 text-oat-2 sm:px-6">{children}</p>;
}

/** A square of the chart's colour, so a row and its bars read as the same thing. */
function Swatch({ className }: { className: string }) {
  return <span aria-hidden className={cx('mr-2 inline-block size-2', className)} />;
}

type SlotsProps = {
  snapshot: Snapshot;
  selectedId: number | null;
  onSelect: (slotId: number) => void;
  address: string | undefined;
  now: number;
};

export function SlotsTable({ snapshot, selectedId, onSelect, address, now }: SlotsProps) {
  const { pool, slots, options } = snapshot;
  if (slots.length === 0) {
    return <Empty>No slots yet. Deposit out-of-range liquidity from the panel to create the first one.</Empty>;
  }
  const rank = { AVAILABLE: 0, LOCKED: 1, IN_RANGE: 2, CLOSED: 3 };
  const ordered = [...slots].sort((a, b) => rank[a.status] - rank[b.status] || a.strikePrice - b.strikePrice);

  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-[0.8125rem] sm:min-w-[40rem]">
        <thead>
          <tr>
            <th className={TH}>Slot</th>
            <th className={TH}>Side</th>
            <th className={cx(TH, 'text-right')}>Strike / <span className="normal-case">{pool.quote.symbol}</span></th>
            <th className={cx(TH, 'hidden sm:table-cell text-right')}>From spot</th>
            <th className={cx(TH, 'text-right')}>Collateral</th>
            <th className={TH}>Status</th>
            <th className={cx(TH, 'hidden sm:table-cell text-right')}>Earned / <span className="normal-case">{pool.quote.symbol}</span></th>
          </tr>
        </thead>
        <tbody>
          {ordered.map((slot) => {
            const selected = slot.id === selectedId;
            const option = options.find((candidate) => candidate.id === slot.activeOptionId);
            const itm = option?.live ? BigInt(option.live.buyerPayoff) > 0n : false;
            const mine = address !== undefined && slot.lpOwner.toLowerCase() === address.toLowerCase();
            // A closed slot no longer underwrites anything: show the side of the last option it backed.
            const side = slot.optionType ?? options.findLast((candidate) => candidate.slotId === slot.id)?.optionType ?? null;
            return (
              <tr
                key={slot.id}
                aria-current={selected ? 'true' : undefined}
                onClick={() => onSelect(slot.id)}
                className={cx(
                  'cursor-pointer border-t border-line transition-colors duration-150',
                  selected ? 'bg-raised text-oat' : 'text-oat-2 hover:bg-surface hover:text-oat',
                  slot.status === 'CLOSED' && !selected && 'text-oat-3',
                )}
              >
                <td className={TD}>
                  <button type="button" className="num flex items-center" aria-pressed={selected} onClick={() => onSelect(slot.id)}>
                    <span aria-hidden className={cx('mr-2 size-1.5', selected ? 'bg-oat' : 'bg-transparent')} />
                    {slot.id}
                    {mine ? <span className="label ml-2 hidden text-oat-3 sm:inline">yours</span> : null}
                  </button>
                </td>
                <td className={TD}>{kindName(side)}</td>
                <td className={cx(TD, 'num text-right')}>{price(slot.strikePrice)}</td>
                <td className={cx(TD, 'hidden sm:table-cell num text-right')}>{slot.otmPercent === null ? '' : percent(slot.otmPercent)}</td>
                <td className={cx(TD, 'num text-right')}>
                  {slot.collateral ? `${rounded(slot.collateral.amount, slot.collateral.token.decimals)} ${slot.collateral.token.symbol}` : ''}
                </td>
                <td className={cx(TD, 'whitespace-nowrap')}>
                  {slot.status === 'AVAILABLE' ? (
                    <>
                      <Swatch className="border-t-2 border-oat bg-tick" />
                      Available
                    </>
                  ) : slot.status === 'LOCKED' ? (
                    <>
                      <Swatch className={itm ? 'bg-itm' : 'bg-clamped'} />
                      Reserved{' '}
                      <span className="num hidden text-oat-3 sm:inline">/ {option && option.expiry > now ? countdown(option.expiry - now) : 'expired'}</span>
                    </>
                  ) : slot.status === 'IN_RANGE' ? (
                    <>
                      <Swatch className="bg-tick" />
                      In range
                    </>
                  ) : (
                    'Closed'
                  )}
                </td>
                <td className={cx(TD, 'hidden sm:table-cell num text-right')}>{amount(slot.totalPremiumEarned, pool.quote.decimals)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function optionStatus(option: Option, now: number): React.ReactNode {
  if (option.status === 'SETTLED_ITM') return <span className="text-itm">Settled in the money</span>;
  if (option.status === 'SETTLED_OTM') return 'Settled out of the money';
  if (option.expiry > now) return <span className="num">{countdown(option.expiry - now)} left</span>;
  return <span className="text-clamped">Expired, not settled</span>;
}

export function OptionsTable({ snapshot, selectedId, onSelect, address, now }: SlotsProps) {
  const { pool, options } = snapshot;
  if (options.length === 0) {
    return <Empty>No options yet. Pick an available slot, read its premium, and buy the first one.</Empty>;
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-[0.8125rem] sm:min-w-[40rem]">
        <thead>
          <tr>
            <th className={TH}>Option</th>
            <th className={TH}>Side</th>
            <th className={cx(TH, 'text-right')}>Strike / <span className="normal-case">{pool.quote.symbol}</span></th>
            <th className={cx(TH, 'hidden sm:table-cell text-right')}>Collateral</th>
            <th className={cx(TH, 'text-right')}>Premium / <span className="normal-case">{pool.quote.symbol}</span></th>
            <th className={cx(TH, 'hidden sm:table-cell')}>Buyer</th>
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
                  'cursor-pointer border-t border-line transition-colors duration-150',
                  selected ? 'bg-raised text-oat' : 'text-oat-2 hover:bg-surface hover:text-oat',
                )}
              >
                <td className={TD}>
                  <button type="button" className="num" onClick={() => onSelect(option.slotId)} aria-label={`Option ${option.id}, show slot ${option.slotId}`}>
                    {option.id}
                  </button>
                </td>
                <td className={TD}>{kindName(option.optionType)}</td>
                <td className={cx(TD, 'num text-right')}>{price(option.strikePrice)}</td>
                <td className={cx(TD, 'hidden sm:table-cell num text-right')}>
                  {rounded(option.collateral.amount, option.collateral.token.decimals)} {option.collateral.token.symbol}
                </td>
                <td className={cx(TD, 'num text-right')}>{precise(option.premiumPaid, pool.quote.decimals)}</td>
                <td className={cx(TD, 'hidden sm:table-cell num')}>
                  {shortAddress(option.buyer)}
                  {mine ? <span className="label ml-2 text-oat-3">you</span> : null}
                </td>
                <td className={cx(TD, 'sm:whitespace-nowrap')}>{optionStatus(option, now)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** One sentence per hook event, naming what moved and how much. */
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
        <div className="px-4 pt-4 sm:px-6">
          <Notice tone="warn">The event scan failed: {activityError} Slots and options above are read directly and are still live.</Notice>
        </div>
      ) : null}
      {activity.length === 0 ? (
        <Empty>{activityError ? 'No events could be read.' : 'No events yet. Deposits, purchases, swaps and settlements appear here as they are mined.'}</Empty>
      ) : (
        <ol>
          {activity.map((entry) => (
            <li key={entry.id} className="grid grid-cols-[4.5rem_minmax(0,1fr)_auto] items-baseline gap-3 border-t border-line px-4 py-2.5 text-[0.8125rem] first:border-t-0 sm:px-6">
              <time className="num text-oat-3" dateTime={new Date(entry.time * 1000).toISOString()}>
                {ago(now - entry.time)}
              </time>
              <span className="text-oat">{describe(entry, snapshot)}</span>
              <TxLink hash={entry.txHash} explorerUrl={explorerUrl} />
            </li>
          ))}
        </ol>
      )}
      {activityFromBlock ? <p className="num border-t border-line px-4 py-2.5 text-xs text-oat-3 sm:px-6">Events since block {activityFromBlock}</p> : null}
    </div>
  );
}

type EnsPayload = { pool: EnsRecords | null; agent: EnsRecords | null };

function RecordLedger({ title, envName, name, records, keys }: { title: string; envName: string; name: string | null; records: EnsRecords | null | undefined; keys: readonly string[] }) {
  return (
    <div className="min-w-0">
      <h3 className="text-[0.8125rem] text-oat-2">{title}</h3>
      <p className="num mt-1 text-sm break-all text-oat">{name ?? 'Not set'}</p>
      {!name ? (
        <p className="mt-3 text-[0.8125rem] leading-5 text-oat-2">
          <code className="num text-oat">{envName}</code> is not set. Register the name, set the variable, and publish the records with{' '}
          <code className="num text-oat">npm run ens:records</code>.
        </p>
      ) : (
        <dl className="mt-3">
          {keys.map((key) => {
            const value = records?.records[key] ?? null;
            return (
              <div key={key} className="grid grid-cols-[10.5rem_minmax(0,1fr)] gap-3 border-t border-line py-2 text-[0.8125rem]">
                <dt className="num text-oat-2">{key}</dt>
                <dd className={cx('num break-all', value ? 'text-oat' : 'text-oat-3')}>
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
    <div className="px-4 py-5 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-[60ch] text-[0.8125rem] leading-5 text-oat-2">
          {deployment.source === 'ens'
            ? 'The hook and pool on this page were resolved from the pool name’s text records.'
            : 'The hook and pool on this page come from VISE_HOOK_ADDRESS and VISE_POOL_ID. Once the pool name carries the records below, they take over.'}
        </p>
        <Button onClick={refresh} disabled={refreshing || ens.isLoading}>
          {refreshing ? 'Reading records' : 'Read records again'}
        </Button>
      </div>
      {ens.isError ? (
        <div className="mt-4">
          <Notice tone="error">{ens.error.message}</Notice>
        </div>
      ) : null}

      <div className="mt-6 grid gap-x-10 gap-y-8 xl:grid-cols-2">
        <RecordLedger title="Pool name" envName="ENS_POOL_NAME" name={deployment.poolEnsName} records={ens.data?.pool} keys={POOL_RECORD_KEYS} />
        <RecordLedger title="Agent name" envName="ENS_AGENT_NAME" name={deployment.agentEnsName} records={ens.data?.agent} keys={AGENT_RECORD_KEYS} />
      </div>

      <h3 className="mt-8 text-[0.8125rem] text-oat-2">For agents</h3>
      <dl className="mt-3">
        {[
          ['MCP, Streamable HTTP', `${origin}/api/mcp`],
          ['Quote, POST', `${origin}/api/v1/quote`],
          ['Hook', pool.hook],
          ['Pool id', pool.poolId],
          ['Server agent wallet', agentAddress ?? 'AGENT_PRIVATE_KEY is not set'],
        ].map(([label, value]) => (
          <div key={label} className="grid grid-cols-[10.5rem_minmax(0,1fr)] gap-3 border-t border-line py-2 text-[0.8125rem]">
            <dt className="text-oat-2">{label}</dt>
            <dd className="num break-all text-oat">{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export function YieldTab({ snapshot }: { snapshot: Snapshot }) {
  const { pool, slots, options } = snapshot;
  const report = lpYield(pool, slots, options);
  if (report.optionsSold === 0) {
    return <Empty>No premiums paid yet. When an option is bought, 94% of its premium is credited to the slot’s LP and listed here.</Empty>;
  }
  const fmt = (raw: string) => precise(raw, pool.quote.decimals);
  return (
    <div>
      <p className="px-4 py-4 text-sm text-oat sm:px-6">
        LPs have earned <span className="num">{fmt(report.premiumsEarned)} {pool.quote.symbol}</span> from {report.optionsSold}{' '}
        {report.optionsSold === 1 ? 'option' : 'options'} in this pool.
      </p>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-[0.8125rem] sm:min-w-[36rem]">
          <thead>
            <tr>
              <th className={TH}>Option</th>
              <th className={cx(TH, 'hidden sm:table-cell')}>Side</th>
              <th className={TH}>Duration</th>
              <th className={cx(TH, 'text-right')}>Premium / <span className="normal-case">{pool.quote.symbol}</span></th>
              <th className={cx(TH, 'text-right')}>LP share / <span className="normal-case">{pool.quote.symbol}</span></th>
              <th className={cx(TH, 'hidden sm:table-cell text-right')}>Premium over collateral</th>
            </tr>
          </thead>
          <tbody>
            {[...report.options].reverse().map((row) => (
              <tr key={row.optionId} className="border-t border-line text-oat-2">
                <td className={cx(TD, 'num')}>{row.optionId}</td>
                <td className={cx(TD, 'hidden sm:table-cell')}>{kindName(row.optionType)}</td>
                <td className={TD}>{tenor(row.durationSeconds)}</td>
                <td className={cx(TD, 'num text-right')}>{fmt(row.premiumPaid)}</td>
                <td className={cx(TD, 'num text-right text-oat')}>{fmt(row.lpShare)}</td>
                <td className={cx(TD, 'hidden sm:table-cell num text-right')}>{percent(row.premiumOverNotionalPercent, 4)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="border-t border-line px-4 py-3 text-xs leading-5 text-oat-3 sm:px-6">
        These are premiums actually paid in this pool, each for its own duration. No annualized rate is shown: there is no backtest behind one.
      </p>
    </div>
  );
}
