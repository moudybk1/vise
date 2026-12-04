'use client';

import { frameOf, quoteValueOfBase, slotRangeForStrike, tickToPrice, viseHookAbi, type AccountState, type OptionKind } from '@vise-protocol/sdk';
import { useId, useState } from 'react';
import { encodeFunctionData, erc20Abi, formatUnits, parseEventLogs } from 'viem';
import { amount, parseAmount, percent, price } from '@/lib/format';
import type { Snapshot } from '@/lib/server';
import { useTx, type TxStep } from './hooks';
import type { Wallet } from './QuotePanel';
import { Amount, Button, Label, Notice, Row, Segmented } from './ui';

type Props = {
  snapshot: Snapshot;
  account: AccountState | undefined;
  wallet: Wallet;
  onCreated: (slotId: number) => void;
};

const CALL_OFFSETS = [1, 3, 5];
const PUT_OFFSETS = [-1, -3, -5];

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
          ? `Minimum slot size is ${amount(pool.minSlotNotional, pool.quote.decimals)} ${pool.quote.symbol} notional.`
          : held && BigInt(held.balance) < raw
            ? `Your wallet holds ${amount(held.balance, token.decimals, 4)} ${token.symbol}. Mint more in the Testnet tab.`
            : null;

  const blocked = pool.paused ? 'New deposits are paused by the guardian.' : wallet.problem;
  const valid = range !== null && strikeError === null && raw !== null && amountError === null;

  const pickKind = (next: OptionKind) => {
    setKind(next);
    setAmountText('');
    setStrikeText((pool.spotPrice * (next === 'CALL' ? 1.01 : 0.99)).toFixed(2));
  };

  const applyOffset = (pct: number) => {
    setStrikeText((pool.spotPrice * (1 + pct / 100)).toFixed(2));
  };

  const applyFraction = (fraction: number) => {
    if (!held) return;
    const bal = BigInt(held.balance);
    const chosen = fraction === 1 ? bal : (bal * BigInt(Math.round(fraction * 100))) / 100n;
    setAmountText(formatUnits(chosen, token.decimals));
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
  const field =
    'num h-11 w-full border border-line bg-canvas px-3.5 pr-20 text-[0.9375rem] text-oat transition-colors duration-200 placeholder:text-oat-3 hover:border-oat-3 focus:border-iris-2 focus:outline-none aria-invalid:border-danger';
  const chip = 'num text-xs text-oat-3 underline decoration-line transition-colors duration-150 hover:text-oat hover:decoration-oat-3';
  const offsets = kind === 'CALL' ? CALL_OFFSETS : PUT_OFFSETS;

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void deposit();
      }}
    >
      <h2 className="display text-[1.5rem] tracking-[-0.015em]">Deposit a range as a slot</h2>
      <p className="mt-2 text-[0.8125rem] leading-5 text-oat-2">
        One token, out of range. When someone buys an option against it, 94% of the premium is yours.
      </p>

      <div className="mt-6">
        <Label className="mb-2">Backs a</Label>
        <Segmented
          label="Slot side"
          value={kind}
          onChange={pickKind}
          options={[
            { value: 'CALL', label: `Call, in ${pool.base.symbol}` },
            { value: 'PUT', label: `Put, in ${pool.quote.symbol}` },
          ]}
        />
      </div>

      {/* Strike input + quick offset pills */}
      <div className="mt-6 flex items-baseline justify-between gap-2">
        <label htmlFor={strikeId} className="label text-oat-3">
          Strike price
        </label>
        <div className="flex items-center gap-3">
          {offsets.map((pct) => (
            <button
              key={pct}
              type="button"
              onClick={() => applyOffset(pct)}
              className={chip}
            >
              {pct > 0 ? `+${pct}%` : `${pct}%`}
            </button>
          ))}
        </div>
      </div>
      <div className="relative mt-2">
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
        <span className="num pointer-events-none absolute inset-y-0 right-3.5 flex items-center text-xs text-oat-3">{pool.quote.symbol}</span>
      </div>
      <p id={`${strikeId}-help`} className={`mt-1.5 text-xs leading-5 ${strikeError ? 'text-danger' : 'text-oat-3'}`}>
        {strikeError ?? `Spot is ${spot}. The strike snaps to the pool's tick spacing.`}
      </p>

      {/* Amount input + quick percentage pills */}
      <div className="mt-6 flex items-baseline justify-between gap-2">
        <label htmlFor={amountId} className="label text-oat-3">
          Amount
        </label>
        {held ? (
          <div className="flex items-center gap-3">
            {[
              { label: '25%', frac: 0.25 },
              { label: '50%', frac: 0.5 },
              { label: 'Max', frac: 1 },
            ].map((btn) => (
              <button
                key={btn.label}
                type="button"
                onClick={() => applyFraction(btn.frac)}
                className={chip}
              >
                {btn.label}
              </button>
            ))}
          </div>
        ) : null}
      </div>
      <div className="relative mt-2">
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
        <span className="num pointer-events-none absolute inset-y-0 right-3.5 flex items-center text-xs text-oat-3">{token.symbol}</span>
      </div>
      {amountError ? (
        <p id={`${amountId}-error`} className="mt-1.5 text-xs leading-5 text-danger">
          {amountError}
        </p>
      ) : held ? (
        <p className="mt-1.5 text-xs leading-5 text-oat-3">
          In your wallet: <span className="num text-oat-2">{amount(held.balance, token.decimals, 4)} {token.symbol}</span>
        </p>
      ) : null}

      {range && strikeError === null ? (
        <dl className="mt-5 border-b border-line">
          <Row label="Range">
            <Amount value={`${price(low)} to ${price(high)}`} unit={pool.quote.symbol} />
          </Row>
          <Row
            label="Strike, the midpoint"
            note={`${percent(Math.abs((range.strikePrice / pool.spotPrice - 1) * 100))} ${kind === 'CALL' ? 'above' : 'below'} spot`}
          >
            <Amount value={price(range.strikePrice)} unit={pool.quote.symbol} />
          </Row>
        </dl>
      ) : null}

      {blocked && !wallet.connect ? (
        <div className="mt-5">
          <Notice>{blocked}</Notice>
        </div>
      ) : null}
      <Button
        type={wallet.connect ? 'button' : 'submit'}
        variant="primary"
        className="mt-5"
        disabled={!wallet.connect && (!valid || !account || blocked !== null || busy)}
        onClick={wallet.connect}
      >
        {wallet.connect ? 'Connect a wallet to deposit' : busy ? 'Confirming the deposit…' : raw !== null && amountError === null ? `Deposit ${formatUnits(raw, token.decimals)} ${token.symbol}` : 'Enter an amount to deposit'}
      </Button>
    </form>
  );
}
