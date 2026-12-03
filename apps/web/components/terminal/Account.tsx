'use client';

import { useQueryClient } from '@tanstack/react-query';
import { buildMintTx, viseHookAbi, type AccountState, type HedgeResult, type OptionKind, type Shock, type Token } from '@vise-protocol/sdk';
import { useState } from 'react';
import { encodeFunctionData, parseUnits } from 'viem';
import { amount, shortAddress, tenor } from '@/lib/format';
import type { Snapshot } from '@/lib/server';
import { post, useTx, type ApiError } from './hooks';
import type { Wallet } from './QuotePanel';
import { Amount, Button, Notice, Row, TxLink } from './ui';

type Props = { snapshot: Snapshot; account: AccountState | undefined; wallet: Wallet };

/** Balances and whatever the hook owes this wallet: earned premiums and released collateral. */
export function AccountBlock({ snapshot, account, wallet }: Props) {
  const { pool } = snapshot;
  const { run, busy } = useTx();

  if (!wallet.address) {
    return (
      <section>
        <h2 className="label text-oat-2">Wallet</h2>
        <p className="mt-3 text-[0.8125rem] leading-5 text-oat-2">
          Not connected. Everything on this page reads without a wallet; buying, depositing and settling need one.
        </p>
      </section>
    );
  }

  const claim = (functionName: 'claimPremiums' | 'claimUnlocked', token: Token, label: string) =>
    run([{ label, to: pool.hook, data: encodeFunctionData({ abi: viseHookAbi, functionName, args: [token.address] }) }]);

  const owed: { key: string; label: string; raw: string; token: Token; functionName: 'claimPremiums' | 'claimUnlocked' }[] = account
    ? [
        { key: 'premiums', label: 'Premiums earned', raw: account.claimablePremiums, token: pool.quote, functionName: 'claimPremiums' as const },
        { key: 'base', label: 'Released collateral', raw: account.claimableUnlocked.base, token: pool.base, functionName: 'claimUnlocked' as const },
        { key: 'quote', label: 'Released collateral', raw: account.claimableUnlocked.quote, token: pool.quote, functionName: 'claimUnlocked' as const },
      ].filter((item) => BigInt(item.raw) > 0n)
    : [];

  return (
    <section>
      <h2 className="label text-oat-2">
        Wallet / <span className="normal-case">{shortAddress(wallet.address)}</span>
      </h2>
      <dl className="mt-3">
        <Row label={pool.base.symbol}>{account ? amount(account.base.balance, pool.base.decimals, 4) : 'reading'}</Row>
        <Row label={pool.quote.symbol}>{account ? amount(account.quote.balance, pool.quote.decimals) : 'reading'}</Row>
        <Row label="ETH for gas">{account ? amount(account.nativeBalance, 18, 4) : 'reading'}</Row>
      </dl>
      {account && BigInt(account.nativeBalance) === 0n ? (
        <div className="mt-2">
          <Notice tone="warn">This wallet has no ETH for gas. Fund it from a faucet for this network before signing.</Notice>
        </div>
      ) : null}

      {owed.length > 0 ? (
        <ul className="mt-4">
          {owed.map((item) => (
            <li key={item.key} className="flex items-center justify-between gap-3 border-t border-line py-2.5 text-[0.8125rem]">
              <span>
                <span className="text-oat-2">{item.label}</span>
                <span className="num mt-0.5 block text-oat">
                  <Amount value={amount(item.raw, item.token.decimals, 4)} unit={item.token.symbol} />
                </span>
              </span>
              <Button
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

/** Testnet only: an open faucet, a swap that moves the price, and one run of the hedging agent. */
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
    <section>
      <h2 className="label text-oat-2">Testnet controls</h2>
      <p className="mt-3 text-[0.8125rem] leading-5 text-oat-2">
        {pool.base.symbol} and {pool.quote.symbol} are mock tokens with an open faucet. Your wallet signs each of these.
      </p>

      <Button className="mt-3 w-full" disabled={blocked} onClick={mint}>
        Mint 10 {pool.base.symbol} and 30,000 {pool.quote.symbol}
      </Button>

      <h3 className="mt-5 text-[0.8125rem] text-oat">Move the spot price</h3>
      <div className="mt-2 grid grid-cols-4 gap-2">
        {SHOCKS.map((percent) => (
          <Button key={percent} className="num px-0" disabled={blocked || !swapRouter} onClick={() => shock(percent)}>
            {percent > 0 ? `+${percent}%` : `−${Math.abs(percent)}%`}
          </Button>
        ))}
      </div>
      <p className="mt-2 text-xs leading-5 text-oat-3">
        {swapRouter
          ? `One swap through the pool's test router. The TWAP follows over the next ${pool.twapWindow} seconds.`
          : 'SWAP_ROUTER_ADDRESS is not set on the server, so no swap can be built.'}
      </p>
      {shockError ? (
        <div className="mt-2">
          <Notice tone="error">{shockError}</Notice>
        </div>
      ) : null}

      <h3 className="mt-5 text-[0.8125rem] text-oat">Run the hedging agent once</h3>
      {agentAddress ? (
        <>
          <div className="mt-2 grid grid-cols-2 gap-2">
            {(['CALL', 'PUT'] as const).map((direction) => (
              <Button key={direction} disabled={agent.pending !== null} onClick={() => hedge(direction)}>
                {agent.pending === direction ? 'Agent is working' : `Agent buys a ${direction === 'CALL' ? 'Call' : 'Put'}`}
              </Button>
            ))}
          </div>
          <p className="mt-2 text-xs leading-5 text-oat-3">
            The server&apos;s agent wallet <span className="num text-oat-2">{shortAddress(agentAddress)}</span> reads its ENS policy, finds the nearest slot, and buys{' '}
            {tenor(pool.minDuration)} of cover. It pays the premium itself.
          </p>
          <Button
            variant="quiet"
            className="mt-2 text-xs"
            disabled={blocked}
            onClick={() => run([buildMintTx(pool.quote, agentAddress, parseUnits('1000', pool.quote.decimals))])}
          >
            Mint 1,000 {pool.quote.symbol} to the agent
          </Button>
        </>
      ) : (
        <p className="mt-2 text-xs leading-5 text-oat-3">
          Off. Set <code className="num text-oat-2">AGENT_PRIVATE_KEY</code> on the server to a funded testnet key and restart.
        </p>
      )}
      {agent.error ? (
        <div className="mt-3">
          <Notice tone="error">{agent.error}</Notice>
        </div>
      ) : null}
      {agent.result ? (
        <ol className="mt-3" aria-label="Agent run">
          {agent.result.steps.map((step, index) => (
            <li key={index} className="border-t border-line py-2 text-xs leading-5">
              <span className="label text-oat-3">{step.step}</span>
              <span className="mt-0.5 block text-oat-2">{step.detail}</span>
              {step.txHash ? <TxLink hash={step.txHash} explorerUrl={snapshot.explorerUrl} /> : null}
            </li>
          ))}
        </ol>
      ) : null}
    </section>
  );
}
