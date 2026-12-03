'use client';

import { useEffect, useState } from 'react';

type PoolSummary = {
  chainId: number;
  spotPrice: string;
  quoteCurrency: { symbol: string };
  baseCurrency: { symbol: string };
  slots: { available: number; locked: number };
  blockNumber: string;
};
type State = { kind: 'reading' } | { kind: 'live'; pool: PoolSummary } | { kind: 'unconfigured' } | { kind: 'silent' };

const CHAINS: Record<number, string> = { 1: 'Ethereum', 11155111: 'Sepolia', 31337: 'Foundry', 84532: 'Base Sepolia', 1301: 'Unichain Sepolia' };
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** One ruled line of live network state under the hero. It says so when there is none. */
export function LiveLine() {
  const [state, setState] = useState<State>({ kind: 'reading' });

  useEffect(() => {
    let cancelled = false;
    const read = async () => {
      try {
        const response = await fetch('/api/v1/pools');
        const payload = (await response.json()) as { pools?: PoolSummary[]; error?: { code: string } };
        if (cancelled) return;
        if (response.ok && payload.pools?.[0]) setState({ kind: 'live', pool: payload.pools[0] });
        else setState({ kind: payload.error?.code === 'NOT_CONFIGURED' ? 'unconfigured' : 'silent' });
      } catch {
        if (!cancelled) setState({ kind: 'silent' });
      }
    };
    void read();
    const timer = setInterval(read, 12_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  const pool = state.kind === 'live' ? state.pool : null;
  const parts: React.ReactNode[] = pool
    ? [
        CHAINS[pool.chainId] ?? `Chain ${pool.chainId}`,
        `Block ${Number(pool.blockNumber).toLocaleString('en-US')}`,
        // Token symbols keep their own case inside the uppercase line.
        <span key="spot" className="normal-case">
          {pool.baseCurrency.symbol} {Number(pool.spotPrice).toLocaleString('en-US', { minimumFractionDigits: 2 })} {pool.quoteCurrency.symbol}
        </span>,
        count(pool.slots.available, 'slot open', 'slots open'),
        count(pool.slots.locked, 'option live', 'options live'),
      ]
    : state.kind === 'unconfigured'
      ? ['No network configured yet', 'The terminal lists what to set']
      : state.kind === 'silent'
        ? ['The network did not answer', 'Trying again in a few seconds']
        : ['Reading the network'];

  return (
    <div className="border-y border-rule">
      <p className="label mx-auto flex max-w-[90rem] flex-wrap items-center gap-x-3 gap-y-1 px-5 py-3 text-ink-2 sm:px-8 lg:px-12" role="status">
        <span aria-hidden className={`size-1.5 ${pool ? 'bg-aubergine' : 'border border-ink-2'}`} />
        {parts.map((part, index) => (
          <span key={index} className="flex items-center gap-x-3">
            {index > 0 ? <span aria-hidden className="hidden text-rule sm:inline">/</span> : null}
            <span className={index === 0 ? 'text-aubergine' : undefined}>{part}</span>
          </span>
        ))}
      </p>
    </div>
  );
}
