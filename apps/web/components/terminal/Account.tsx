'use client';

import { useQueryClient } from '@tanstack/react-query';
import { buildMintTx, viseHookAbi, type AccountState, type HedgeResult, type OptionKind, type Shock, type Token } from '@vise-protocol/sdk';
import { useState } from 'react';
import { encodeFunctionData, parseUnits } from 'viem';
import { amount, shortAddress, tenor } from '@/lib/format';
import type { Snapshot } from '@/lib/server';
import { post, useTx, type ApiError } from './hooks';
import type { Wallet } from './QuotePanel';
import { Amount, Badge, Button, Notice, TxLink } from './ui';

type Props = { snapshot: Snapshot; account: AccountState | undefined; wallet: Wallet };

export function AccountBlock({ snapshot, account, wallet }: Props) {
  const { pool } = snapshot;
  const { run, busy } = useTx();

  if (!wallet.address) {
    return (
      <section className="t-card p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-oat-2">Wallet</h2>
          <Badge tone="neutral">Disconnected</Badge>
        </div>
        <p className="mt-2 text-xs leading-5 text-oat-3">
          Connect a wallet in the top-right bar to mint mock tokens, buy options, provide liquidity, or settle.
        </p>
      </section>
    );
  }

  const claim = (functionName: 'claimPremiums' | 'claimUnlocked', token: Token, label: string) =>
    run([{ label, to: pool.hook, data: encodeFunctionData({ abi: viseHookAbi, functionName, args: [token.address] }) }]);

  const owed: { key: string; label: string; raw: string; token: Token; functionName: 'claimPremiums' | 'claimUnlocked' }[] = account
    ? [
        { key: 'premiums', label: 'LP Premiums Earned', raw: account.claimablePremiums, token: pool.quote, functionName: 'claimPremiums' as const },
        { key: 'base', label: 'Released Collateral', raw: account.claimableUnlocked.base, token: pool.base, functionName: 'claimUnlocked' as const },
        { key: 'quote', label: 'Released Collateral', raw: account.claimableUnlocked.quote, token: pool.quote, functionName: 'claimUnlocked' as const },
      ].filter((item) => BigInt(item.raw) > 0n)
    : [];

  return (
    <section className="t-card p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-oat-2">Wallet Balances</h2>
        <span className="num text-xs text-oat-3">{shortAddress(wallet.address)}</span>
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
        <div className="rounded-xl border border-white/[0.06] bg-canvas/70 px-3 py-2">
          <div className="text-[0.6875rem] text-oat-3">{pool.base.symbol}</div>
          <div className="num mt-0.5 truncate font-semibold text-oat">{account ? amount(account.base.balance, pool.base.decimals, 2) : '…'}</div>
        </div>
        <div className="rounded-xl border border-white/[0.06] bg-canvas/70 px-3 py-2">
          <div className="text-[0.6875rem] text-oat-3">{pool.quote.symbol}</div>
          <div className="num mt-0.5 truncate font-semibold text-oat">{account ? amount(account.quote.balance, pool.quote.decimals, 0) : '…'}</div>
        </div>
        <div className="rounded-xl border border-white/[0.06] bg-canvas/70 px-3 py-2">
          <div className="text-[0.6875rem] text-oat-3">ETH</div>
          <div className="num mt-0.5 truncate font-semibold text-oat">{account ? amount(account.nativeBalance, 18, 2) : '…'}</div>
        </div>
      </div>

      {account && BigInt(account.nativeBalance) === 0n ? (
        <div className="mt-3">
          <Notice tone="warn">No ETH for gas. Fund this wallet from a network faucet before signing.</Notice>
        </div>
      ) : null}

      {owed.length > 0 ? (
        <ul className="mt-3 space-y-2">
          {owed.map((item) => (
            <li key={item.key} className="flex items-center justify-between gap-3 rounded-xl border border-itm/30 bg-itm/10 px-3.5 py-2.5 text-xs">
              <span>
                <span className="block text-[0.6875rem] font-semibold uppercase tracking-wider text-itm">{item.label}</span>
                <span className="num mt-0.5 block text-sm font-semibold text-oat">
                  <Amount value={amount(item.raw, item.token.decimals, 4)} unit={item.token.symbol} />
                </span>
              </span>
              <Button
                className="h-8 rounded-lg border-itm/40 bg-itm/15 px-3 text-xs font-semibold text-itm hover:border-itm hover:bg-itm/25"
                disabled={wallet.problem !== null || busy}
                onClick={() => claim(item.functionName, item.token, `Claim ${amount(item.raw, item.token.decimals, 4)} ${item.token.symbol}`)}
              >
                Claim
              </Button>
            </li>
          ))}
        </ul>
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
  const [agent, setAgent] = useState<{ pending: OptionKind | null; result: HedgeResult | null; error: string | null }>({
    pending: null,
    result: null,
    error: null,
  });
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

  const hedge = async (direction: OptionKind) => {
    setAgent({ pending: direction, result: null, error: null });
    try {
      const result = await post<HedgeResult>('/api/v1/demo/agent-hedge', { direction, durationSeconds: pool.minDuration });
      setAgent({ pending: null, result, error: null });
    } catch (error) {
      setAgent({ pending: null, result: null, error: (error as ApiError).message });
    } finally {
      await queryClient.invalidateQueries();
    }
  };

  return (
    <div className="divide-y divide-white/[0.06]">
      {/* 1. Token Faucet */}
      <section className="pb-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-oat">1. Token Faucet</h2>
          <Badge tone="neutral">Free mock</Badge>
        </div>
        <p className="mt-1.5 text-xs leading-5 text-oat-3">
          Mint {pool.base.symbol} and {pool.quote.symbol} directly to your connected wallet.
        </p>
        <Button variant="primary" className="mt-3 h-10 text-xs" disabled={blocked} onClick={mint}>
          Mint 10 {pool.base.symbol} + 30,000 {pool.quote.symbol}
        </Button>
      </section>

      {/* 2. Spot Price Shock */}
      <section className="py-4">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-oat">2. Simulate Spot Price Move</h3>
        <p className="mt-1.5 text-xs leading-5 text-oat-3">
          {swapRouter
            ? `Executes a real swap through the pool router. TWAP updates over ${pool.twapWindow}s.`
            : 'SWAP_ROUTER_ADDRESS is not set on the server.'}
        </p>
        <div className="mt-3 grid grid-cols-4 gap-2">
          {SHOCKS.map((percent) => (
            <Button key={percent} className="num px-0 text-xs" disabled={blocked || !swapRouter} onClick={() => shock(percent)}>
              {percent > 0 ? `+${percent}%` : `−${Math.abs(percent)}%`}
            </Button>
          ))}
        </div>
        {shockError ? (
          <div className="mt-2.5">
            <Notice tone="error">{shockError}</Notice>
          </div>
        ) : null}
      </section>

      {/* 3. Autonomous Hedging Agent */}
      <section className="pt-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-oat">3. MCP Hedging Agent</h3>
          {agentAddress ? <span className="num text-[0.6875rem] text-oat-3">{shortAddress(agentAddress)}</span> : null}
        </div>
        {agentAddress ? (
          <>
            <p className="mt-1.5 text-xs leading-5 text-oat-3">
              Triggers the server&apos;s autonomous agent once: discovers nearest slot, checks spending cap, and buys {tenor(pool.minDuration)} of cover.
            </p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              {(['CALL', 'PUT'] as const).map((direction) => (
                <Button key={direction} className="text-xs" disabled={agent.pending !== null} onClick={() => hedge(direction)}>
                  {agent.pending === direction ? 'Running…' : `Agent buys ${direction === 'CALL' ? 'Call' : 'Put'}`}
                </Button>
              ))}
            </div>
            <Button
              variant="secondary"
              className="mt-2 w-full text-xs"
              disabled={blocked}
              onClick={() => run([buildMintTx(pool.quote, agentAddress, parseUnits('1000', pool.quote.decimals))])}
            >
              Fund agent with 1,000 {pool.quote.symbol}
            </Button>
          </>
        ) : (
          <p className="mt-1.5 text-xs leading-5 text-oat-3">
            Set <code className="num rounded bg-white/[0.06] px-1.5 py-0.5 text-oat-2">AGENT_PRIVATE_KEY</code> in{' '}
            <code className="num rounded bg-white/[0.06] px-1.5 py-0.5 text-oat-2">.env</code> to enable.
          </p>
        )}
        {agent.error ? (
          <div className="mt-3">
            <Notice tone="error">{agent.error}</Notice>
          </div>
        ) : null}
        {agent.result ? (
          <ol className="mt-3 rounded-xl border border-white/[0.06] bg-canvas/75 px-3 py-1" aria-label="Agent run">
            {agent.result.steps.map((step, index) => (
              <li key={index} className="border-t border-white/[0.06] py-2 text-xs leading-5 first:border-t-0">
                <span className="text-[0.6875rem] font-semibold uppercase tracking-wider text-oat-3">{step.step}</span>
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
