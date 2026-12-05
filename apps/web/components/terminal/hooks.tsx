'use client';

import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { describeRevert, revertAbi, viseHookAbi, type AccountState } from '@vise-protocol/sdk';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  BaseError,
  UserRejectedRequestError,
  decodeErrorResult,
  type Address,
  type Hex,
  type TransactionReceipt,
} from 'viem';
import { useConnection, usePublicClient, useSendTransaction } from 'wagmi';
import type { Snapshot } from '@/lib/server';

export class ApiError extends Error {
  code: string;
  status: number;
  constructor(code: string, message: string, status: number) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, init);
  } catch {
    throw new ApiError('NETWORK', 'Could not reach the server. Check your connection.', 0);
  }
  const payload = (await response.json().catch(() => null)) as { error?: { code: string; message: string } } | null;
  if (!response.ok || !payload) {
    throw new ApiError(
      payload?.error?.code ?? 'HTTP_ERROR',
      payload?.error?.message ?? `The server answered ${response.status}.`,
      response.status,
    );
  }
  return payload as T;
}

export const post = <T,>(path: string, data: unknown) =>
  api<T>(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });

/**
 * Re-reads the chain after something changed it. Quotes are left alone: the quote panel asks again
 * once its slot is known to be still open, so it never quotes a slot the change just locked.
 */
/** The server agent's run, as a mutation key: while it is in flight the quote panel stops polling. */
export const AGENT_RUN = ['agent-hedge'];

export const refreshChain = (queryClient: QueryClient) =>
  queryClient.invalidateQueries({ predicate: (query) => query.queryKey[0] !== 'quote' });

// The newest block one of this tab's transactions was mined in. Snapshots are requested "after"
// it, so the server's 3 second cache never answers with the state from before the transaction.
let minBlock = 0n;

/** The chain snapshot, polled every 3 seconds (the server caches it for the same time). */
export function useSnapshot() {
  return useQuery<Snapshot, ApiError>({
    queryKey: ['snapshot'],
    queryFn: () => api<Snapshot>(`/api/v1/snapshot${minBlock > 0n ? `?after=${minBlock}` : ''}`),
    refetchInterval: 3_000,
  });
}

export function useAccountState(address: Address | undefined) {
  return useQuery<AccountState, ApiError>({
    queryKey: ['account', address],
    queryFn: () => api<AccountState>(`/api/v1/accounts/${address}`),
    enabled: Boolean(address),
    refetchInterval: 6_000,
  });
}

/** Chain time in seconds, ticking between snapshots, for countdowns. */
export function useChainNow(blockTime: number, blockNumber: string): number {
  const [anchor, setAnchor] = useState(() => ({ blockTime, at: Date.now() }));
  const [now, setNow] = useState(blockTime);
  useEffect(() => {
    setAnchor({ blockTime, at: Date.now() });
  }, [blockTime, blockNumber]);
  useEffect(() => {
    const tick = () => setNow(anchor.blockTime + Math.floor((Date.now() - anchor.at) / 1000));
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [anchor]);
  return now;
}

// --- Transactions --------------------------------------------------------------------------------

export type TxStep = { label: string; to: Address; data: Hex; value?: string };

export type TxState =
  | { phase: 'idle' }
  | { phase: 'checking' | 'wallet' | 'pending'; label: string; step: number; of: number; hash?: Hex }
  | { phase: 'done'; label: string; hash: Hex }
  | { phase: 'error'; label: string; message: string };

/** Turns a failed call into a sentence: a decoded contract error, a wallet rejection, or the RPC's own words. */
export function explain(error: unknown): string {
  if (error instanceof BaseError) {
    if (error.walk((cause) => cause instanceof UserRejectedRequestError)) {
      return 'You rejected the request in your wallet. Nothing was sent.';
    }
    const carrier = error.walk((cause) => typeof (cause as { data?: unknown }).data === 'string') as {
      data?: Hex;
    } | null;
    if (carrier?.data && carrier.data.length >= 10) {
      try {
        const decoded = decodeErrorResult({ abi: [...viseHookAbi, ...revertAbi], data: carrier.data });
        return describeRevert(decoded.errorName) ?? `The contract reverted with ${decoded.errorName}.`;
      } catch {
        // Not one of ours: fall through to the RPC's message.
      }
    }
    return error.shortMessage;
  }
  return error instanceof Error ? error.message : String(error);
}

type TxContextValue = {
  state: TxState;
  busy: boolean;
  /** Runs the steps in order: dry-run, wallet signature, wait for the receipt. Resolves with the last receipt, or null when a step failed. */
  run: (steps: TxStep[]) => Promise<TransactionReceipt | null>;
  dismiss: () => void;
};

const TxContext = createContext<TxContextValue | null>(null);

export function TxProvider({ children }: { children: React.ReactNode }) {
  const { address } = useConnection();
  const publicClient = usePublicClient();
  const { mutateAsync: send } = useSendTransaction();
  const queryClient = useQueryClient();
  const [state, setState] = useState<TxState>({ phase: 'idle' });

  const run = useCallback(
    async (steps: TxStep[]) => {
      if (!address || !publicClient || steps.length === 0) return null;
      let label = steps[0]!.label;
      let outcome: TxState = { phase: 'idle' };
      try {
        let receipt: TransactionReceipt | null = null;
        for (const [index, step] of steps.entries()) {
          label = step.label;
          const progress = { label, step: index + 1, of: steps.length };
          setState({ phase: 'checking', ...progress });
          // Dry-run first, so a revert is explained before the wallet asks for a signature.
          await publicClient.call({ account: address, to: step.to, data: step.data });
          setState({ phase: 'wallet', ...progress });
          const hash = await send({ to: step.to, data: step.data, value: BigInt(step.value ?? 0) });
          setState({ phase: 'pending', ...progress, hash });
          receipt = await publicClient.waitForTransactionReceipt({ hash });
          if (receipt.blockNumber > minBlock) minBlock = receipt.blockNumber;
          if (receipt.status !== 'success') throw new Error('The transaction was mined but reverted.');
        }
        outcome = { phase: 'done', label, hash: receipt!.transactionHash };
        return receipt;
      } catch (error) {
        outcome = { phase: 'error', label, message: explain(error) };
        return null;
      } finally {
        // Still busy while the chain is re-read, so nothing waiting on `busy` acts on the old state.
        await refreshChain(queryClient);
        setState(outcome);
      }
    },
    [address, publicClient, send, queryClient],
  );

  const value = useMemo<TxContextValue>(
    () => ({
      state,
      busy: state.phase === 'checking' || state.phase === 'wallet' || state.phase === 'pending',
      run,
      dismiss: () => setState({ phase: 'idle' }),
    }),
    [state, run],
  );
  return <TxContext.Provider value={value}>{children}</TxContext.Provider>;
}

export function useTx(): TxContextValue {
  const value = useContext(TxContext);
  if (!value) throw new Error('useTx must be used inside TxProvider');
  return value;
}
