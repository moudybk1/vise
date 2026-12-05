'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { buildMintTx, viseHookAbi, type AccountState, type HedgeResult, type OptionKind, type Shock, type Token } from '@vise-protocol/sdk';
import { useState } from 'react';
import { encodeFunctionData, parseUnits } from 'viem';
import { amount, shortAddress, tenor } from '@/lib/format';
import type { Snapshot } from '@/lib/server';
import { AGENT_RUN, post, refreshChain, useTx, type ApiError } from './hooks';
import type { Wallet } from './QuotePanel';
import { Amount, Button, Notice, TxLink } from './ui';

type Props = { snapshot: Snapshot; account: AccountState | undefined; wallet: Wallet };

export function AccountBlock({ snapshot, account, wallet }: Props) {
  const { pool } = snapshot;
  const { run, busy } = useTx();

  if (!wallet.address) return null;

  const claim = (functionName: 'claimPremiums' | 'claimUnlocked', token: Token, label: string) =>
    run([{ label, to: pool.hook, data: encodeFunctionData({ abi: viseHookAbi, functionName, args: [token.address] }) }]);

  const owed: { key: string; label: string; raw: string; token: Token; functionName: 'claimPremiums' | 'claimUnlocked' }[] = account
    ? [
        { key: 'premiums', label: 'Premiums earned', raw: account.claimablePremiums, token: pool.quote, functionName: 'claimPremiums' as const },
        { key: 'base', label: 'Released collateral', raw: account.claimableUnlocked.base, token: pool.base, functionName: 'claimUnlocked' as const },
        { key: 'quote', label: 'Released collateral', raw: account.claimableUnlocked.quote, token: pool.quote, functionName: 'claimUnlocked' as const },
      ].filter((item) => BigInt(item.raw) > 0n)
    : [];

  // A few wei left over from re-adding a range would truncate to "0.0000".
  const owedText = (raw: string, token: Token) => {
    const text = amount(raw, token.decimals, 4);
    return BigInt(raw) > 0n && Number(text.replace(/,/g, '')) === 0 ? '< 0.0001' : text;
  };

  const balances: [string, string][] = [
    [pool.base.symbol, account ? amount(account.base.balance, pool.base.decimals, 2) : '…'],
    [pool.quote.symbol, account ? amount(account.quote.balance, pool.quote.decimals, 0) : '…'],
    ['ETH', account ? amount(account.nativeBalance, 18, 2) : '…'],
  ];

  return (
    <section aria-labelledby="wallet-title">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="wallet-title" className="text-[0.9375rem] font-medium text-oat">
          Your wallet
        </h2>
        <span className="num text-xs text-oat-3">{shortAddress(wallet.address)}</span>
      </div>

      <dl className="mt-3 border-b border-line">
        {balances.map(([symbol, value]) => (
          <div key={symbol} className="flex items-baseline justify-between gap-4 border-t border-line py-2.5">
            <dt className="text-[0.8125rem] text-oat-2">{symbol}</dt>
            <dd className="num text-[0.875rem] text-oat">{value}</dd>
          </div>
        ))}
        {owed.map((item) => (
          <div key={item.key} className="flex items-center justify-between gap-4 border-t border-line py-2.5">
            <dt className="text-[0.8125rem] text-itm">{item.label}</dt>
            <dd className="num flex items-center gap-3 text-[0.875rem] text-oat">
              <span>
                <Amount value={owedText(item.raw, item.token)} unit={item.token.symbol} />
              </span>
              <Button
                className="h-8 px-3.5"
                disabled={wallet.problem !== null || busy}
                onClick={() => claim(item.functionName, item.token, `Claim ${owedText(item.raw, item.token)} ${item.token.symbol}`)}
              >
                Claim
              </Button>
            </dd>
          </div>
        ))}
      </dl>

      {account && BigInt(account.nativeBalance) === 0n ? (
        <div className="mt-3">
          <Notice tone="warn">No ETH for gas. Fund this wallet from a network faucet before signing.</Notice>
        </div>
      ) : null}
    </section>
  );
}

const SHOCKS = [-5, -2, 2, 5];

export function DemoControls({ snapshot, wallet }: Props) {
  const { pool, agentAddress, swapRouter } = snapshot;
  const { run, busy } = useTx();
  const queryClient = useQueryClient();
  const [shockError, setShockError] = useState<string | null>(null);
  // A mutation, so the quote panel can see a run in flight and hold off quoting the slot it buys.
  const agentRun = useMutation<HedgeResult, ApiError, OptionKind>({
    mutationKey: AGENT_RUN,
    mutationFn: async (direction) => {
      try {
        return await post<HedgeResult>('/api/v1/demo/agent-hedge', { direction, durationSeconds: pool.minDuration });
      } finally {
        await refreshChain(queryClient);
      }
    },
  });
  const agent = {
    pending: agentRun.isPending ? (agentRun.variables ?? null) : null,
    result: agentRun.data ?? null,
    error: agentRun.error?.message ?? null,
  };
  const blocked = wallet.problem !== null || busy;

  const mint = () => {
    if (!wallet.address) return;
    void run([
      buildMintTx(pool.base, wallet.address, parseUnits('10', pool.base.decimals)),
      buildMintTx(pool.quote, wallet.address, parseUnits('30000', pool.quote.decimals)),
    ]);
  };

  const shock = async (percent: number) => {
    if (!wallet.address) return;
    setShockError(null);
    try {
      const plan = await post<Shock>('/api/v1/demo/simulate-shock', { percent, account: wallet.address });
      await run(plan.txs);
    } catch (error) {
      setShockError((error as ApiError).message);
    }
  };

  const hedge = (direction: OptionKind) => agentRun.mutate(direction);

  return (
    <div className="divide-y divide-line">
      <section className="pb-6">
        <h2 className="display text-[1.5rem] tracking-[-0.015em]">Mint test tokens</h2>
        <p className="mt-2 text-[0.8125rem] leading-5 text-oat-2">
          Free mock {pool.base.symbol} and {pool.quote.symbol}, minted straight to your connected wallet.
        </p>
        <Button variant="primary" className="mt-4" disabled={blocked} onClick={mint}>
          Mint 10 {pool.base.symbol} and 30,000 {pool.quote.symbol}
        </Button>
      </section>

      <section className="py-6">
        <h3 className="text-[0.9375rem] font-medium text-oat">Move the spot price</h3>
        <p className="mt-1.5 text-[0.8125rem] leading-5 text-oat-2">
          {swapRouter
            ? `A real swap through the pool. The settlement TWAP follows over ${pool.twapWindow}s.`
            : 'SWAP_ROUTER_ADDRESS is not set on the server.'}
        </p>
        <div className="mt-3.5 grid grid-cols-4 gap-2">
          {SHOCKS.map((percent) => (
            <Button key={percent} className="num px-0" disabled={blocked || !swapRouter} onClick={() => shock(percent)}>
              {percent > 0 ? `+${percent}%` : `−${Math.abs(percent)}%`}
            </Button>
          ))}
        </div>
        {shockError ? (
          <div className="mt-3">
            <Notice tone="error">{shockError}</Notice>
          </div>
        ) : null}
      </section>

      <section className="pt-6">
        <div className="flex items-baseline justify-between gap-3">
          <h3 className="text-[0.9375rem] font-medium text-oat">Run the hedging agent</h3>
          {agentAddress ? <span className="num text-xs text-oat-3">{shortAddress(agentAddress)}</span> : null}
        </div>
        {agentAddress ? (
          <>
            <p className="mt-1.5 text-[0.8125rem] leading-5 text-oat-2">
              Runs the server&apos;s agent once over MCP: it finds the nearest slot, checks its spending cap and buys {tenor(pool.minDuration)} of cover.
            </p>
            <div className="mt-3.5 grid grid-cols-2 gap-2">
              {(['CALL', 'PUT'] as const).map((direction) => (
                <Button key={direction} disabled={agent.pending !== null} onClick={() => hedge(direction)}>
                  {agent.pending === direction ? 'Running…' : `Agent buys a ${direction === 'CALL' ? 'Call' : 'Put'}`}
                </Button>
              ))}
            </div>
            <Button
              variant="quiet"
              className="mt-3.5 underline decoration-oat-3"
              disabled={blocked}
              onClick={() => run([buildMintTx(pool.quote, agentAddress, parseUnits('1000', pool.quote.decimals))])}
            >
              Fund the agent with 1,000 {pool.quote.symbol}
            </Button>
          </>
        ) : (
          <p className="mt-1.5 text-[0.8125rem] leading-5 text-oat-2">
            Set <code className="num text-oat">AGENT_PRIVATE_KEY</code> in <code className="num text-oat">.env</code> to enable it.
          </p>
        )}
        {agent.error ? (
          <div className="mt-3">
            <Notice tone="error">{agent.error}</Notice>
          </div>
        ) : null}
        {agent.result ? (
          <ol className="mt-4 border-b border-line" aria-label="Agent run">
            {agent.result.steps.map((step, index) => (
              <li key={index} className="border-t border-line py-2.5 text-[0.8125rem] leading-5">
                <span className="label text-oat-3">{step.step}</span>
                <span className="mt-0.5 block text-oat-2">{step.detail}</span>
                {step.txHash ? <TxLink hash={step.txHash} explorerUrl={snapshot.explorerUrl} /> : null}
              </li>
            ))}
          </ol>
        ) : null}
      </section>
    </div>
  );
}
