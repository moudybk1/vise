'use client';

import { frameOf, quoteValueOfBase, slotRangeForStrike, tickToPrice, viseHookAbi, type AccountState, type OptionKind } from '@vise-protocol/sdk';
import { useId, useState } from 'react';
import { encodeFunctionData, erc20Abi, formatUnits, parseEventLogs } from 'viem';
import { amount, parseAmount, percent, price } from '@/lib/format';
import type { Snapshot } from '@/lib/server';
import { useTx, type TxStep } from './hooks';
import type { Wallet } from './QuotePanel';
import { Amount, Button, Notice, Row, Segmented } from './ui';

type Props = {
  snapshot: Snapshot;
  account: AccountState | undefined;
  wallet: Wallet;
  /** Called with the new slot's id once the deposit is mined */
  onCreated: (slotId: number) => void;
};

/** Deposit single-sided liquidity out of range. Above spot it underwrites Calls, below spot Puts. */
export function DepositPanel({ snapshot, account, wallet, onCreated }: Props) {
  const { pool } = snapshot;
  const { run, busy } = useTx();
  const strikeId = useId();
  const amountId = useId();
  const [kind, setKind] = useState<OptionKind>('CALL');
  const [strikeText, setStrikeText] = useState(() => (pool.spotPrice * 1.01).toFixed(2));
  const [amountText, setAmountText] = useState('');

  const frame = frameOf(pool);
  const token = kind === 'CALL' ? pool.base : pool.quote;
  const held = account ? (kind === 'CALL' ? account.base : account.quote) : null;
  const spot = `${price(pool.spotPrice)} ${pool.quote.symbol}`;

  const strike = Number(strikeText.replace(/,/g, ''));
  const range = strike > 0 && Number.isFinite(strike) ? slotRangeForStrike(strike, pool.spotTick, pool.key.tickSpacing, frame) : null;
  const strikeError =
    strikeText.trim() === ''
      ? null
      : !range
        ? `Enter the strike as a price in ${pool.quote.symbol}.`
        : range.kind === null
          ? `This range touches the current price (${spot}). Move the strike further from spot.`
          : range.kind !== kind
            ? kind === 'CALL'
              ? `A Call slot sits above spot. Enter a strike above ${spot}.`
              : `A Put slot sits below spot. Enter a strike below ${spot}.`
            : null;

  const raw = parseAmount(amountText, token.decimals);
  const notional = raw === null ? null : kind === 'PUT' ? raw : quoteValueOfBase(raw, BigInt(pool.sqrtPriceX96), pool.quoteIsCurrency1);
  const amountError =
    amountText.trim() === ''
      ? null
      : raw === null
        ? `Enter an amount of ${token.symbol}.`
        : notional! < BigInt(pool.minSlotNotional)
          ? `The smallest slot this pool accepts is worth ${amount(pool.minSlotNotional, pool.quote.decimals)} ${pool.quote.symbol}.`
          : held && BigInt(held.balance) < raw
            ? `Your wallet holds ${amount(held.balance, token.decimals, 4)} ${token.symbol}. Mint test tokens under Testnet controls.`
            : null;

  const blocked = pool.paused ? 'New deposits are paused by the guardian.' : wallet.problem;
  const valid = range !== null && strikeError === null && raw !== null && amountError === null;

  const pickKind = (next: OptionKind) => {
    setKind(next);
    setAmountText('');
    setStrikeText((pool.spotPrice * (next === 'CALL' ? 1.01 : 0.99)).toFixed(2));
  };

  const deposit = async () => {
    if (!valid || !account || !held) return;
    const steps: TxStep[] = [];
    if (BigInt(held.hookAllowance) < raw) {
      steps.push({
        label: `Approve ${formatUnits(raw, token.decimals)} ${token.symbol} for the hook`,
        to: token.address,
        data: encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [pool.hook, raw] }),
      });
    }
    steps.push({
      label: `Deposit ${formatUnits(raw, token.decimals)} ${token.symbol} as a ${kind === 'CALL' ? 'Call' : 'Put'} slot`,
      to: pool.hook,
      data: encodeFunctionData({
        abi: viseHookAbi,
        functionName: 'depositOORLiquidity',
        args: [pool.key, range.tickLower, range.tickUpper, raw],
      }),
    });
    const receipt = await run(steps);
    if (!receipt) return;
    const created = parseEventLogs({ abi: viseHookAbi, logs: receipt.logs, eventName: 'SlotCreated' })[0];
    setAmountText('');
    if (created) onCreated(Number(created.args.slotId));
  };

  const edges = range ? [tickToPrice(range.tickLower, frame), tickToPrice(range.tickUpper, frame)] : [0, 0];
  const low = Math.min(...edges);
  const high = Math.max(...edges);
  const field = 'num h-11 w-full border border-line bg-canvas px-3 pr-20 text-sm text-oat placeholder:text-oat-3 focus:border-oat-3';

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void deposit();
      }}
    >
      <h2 className="label text-oat-2">Deposit out-of-range liquidity</h2>
      <p className="mt-4 text-[0.8125rem] leading-5 text-oat-2">
        One token, outside the current price. It sits in the pool as a normal position until someone buys an option on it.
      </p>

      <Segmented
        className="mt-4"
        label="Slot side"
        value={kind}
        onChange={pickKind}
        options={[
          { value: 'CALL', label: `Call / ${pool.base.symbol} above spot` },
          { value: 'PUT', label: `Put / ${pool.quote.symbol} below spot` },
        ]}
      />

      <label htmlFor={strikeId} className="mt-5 block text-[0.8125rem] text-oat-2">
        Strike price
      </label>
      <div className="relative mt-1.5">
        <input
          id={strikeId}
          className={field}
          inputMode="decimal"
          autoComplete="off"
          value={strikeText}
          onChange={(event) => setStrikeText(event.target.value)}
          aria-invalid={strikeError !== null}
          aria-describedby={`${strikeId}-help`}
        />
        <span className="num pointer-events-none absolute inset-y-0 right-3 flex items-center text-[0.8125rem] text-oat-3">{pool.quote.symbol}</span>
      </div>
      <p id={`${strikeId}-help`} className={`mt-1.5 text-xs leading-5 ${strikeError ? 'text-danger' : 'text-oat-3'}`}>
        {strikeError ?? `Spot is ${spot}. The strike snaps to the nearest tick spacing.`}
      </p>

      <div className="mt-4 flex items-baseline justify-between">
        <label htmlFor={amountId} className="text-[0.8125rem] text-oat-2">
          Amount
        </label>
        {held ? (
          <Button variant="quiet" className="text-xs" onClick={() => setAmountText(formatUnits(BigInt(held.balance), token.decimals))}>
            Use {amount(held.balance, token.decimals, 4)} {token.symbol}
          </Button>
        ) : null}
      </div>
      <div className="relative mt-1.5">
        <input
          id={amountId}
          className={field}
          inputMode="decimal"
          autoComplete="off"
          placeholder="0.00"
          value={amountText}
          onChange={(event) => setAmountText(event.target.value)}
          aria-invalid={amountError !== null}
          aria-describedby={amountError ? `${amountId}-error` : undefined}
        />
        <span className="num pointer-events-none absolute inset-y-0 right-3 flex items-center text-[0.8125rem] text-oat-3">{token.symbol}</span>
      </div>
      {amountError ? (
        <p id={`${amountId}-error`} className="mt-1.5 text-xs leading-5 text-danger">
          {amountError}
        </p>
      ) : null}

      {range && strikeError === null ? (
        <dl className="mt-4">
          <Row label="Range">
            <Amount value={`${price(low)} to ${price(high)}`} unit={pool.quote.symbol} />
          </Row>
          <Row label="Strike, the range's midpoint" note={`${percent(Math.abs((range.strikePrice / pool.spotPrice - 1) * 100))} ${kind === 'CALL' ? 'above' : 'below'} spot`}>
            <Amount value={price(range.strikePrice)} unit={pool.quote.symbol} />
          </Row>
          <Row label="You earn">94% of each premium</Row>
        </dl>
      ) : null}

      {blocked ? (
        <div className="mt-3">
          <Notice>{blocked}</Notice>
        </div>
      ) : null}
      <Button type="submit" variant="primary" className="mt-3" disabled={!valid || !account || blocked !== null || busy}>
        {raw !== null && amountError === null ? `Deposit ${formatUnits(raw, token.decimals)} ${token.symbol}` : 'Deposit liquidity'}
      </Button>
    </form>
  );
}
