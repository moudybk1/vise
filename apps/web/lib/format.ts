import { formatUnits } from 'viem';

// Display formatting. Amounts always travel as raw integer strings; these only make them readable.

const grouped = (fraction: number) =>
  new Intl.NumberFormat('en-US', { minimumFractionDigits: fraction, maximumFractionDigits: fraction });

/** A raw token amount as a grouped decimal, truncated (never rounded up) to `fraction` places. */
export function amount(raw: string | bigint, decimals: number, fraction = 2): string {
  const value = BigInt(raw);
  const scale = 10n ** BigInt(Math.max(decimals - fraction, 0));
  const truncated = (value / scale) * scale;
  return grouped(fraction).format(Number(formatUnits(truncated, decimals)));
}

/** A raw token amount rounded to the nearest `fraction` places: for sizes on display, never for balances. */
export function rounded(raw: string | bigint, decimals: number, fraction = 2): string {
  return grouped(fraction).format(Number(formatUnits(BigInt(raw), decimals)));
}

/** A raw token amount in full: every digit the chain holds, at least two decimals, grouped. */
export function precise(raw: string | bigint, decimals: number): string {
  const [whole = '0', fraction = ''] = formatUnits(BigInt(raw), decimals).split('.');
  return `${BigInt(whole).toLocaleString('en-US')}.${fraction.padEnd(2, '0')}`;
}

export function price(value: number, fraction = 2): string {
  return grouped(fraction).format(value);
}

export function percent(value: number, fraction = 2): string {
  return `${value.toFixed(fraction)}%`;
}

export function shortAddress(address: string): string {
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

/** 120 -> "2 minutes", 3600 -> "1 hour", 86400 -> "24 hours" */
export function tenor(seconds: number): string {
  const unit = (count: number, name: string) => `${count} ${name}${count === 1 ? '' : 's'}`;
  if (seconds % 3600 === 0) return unit(seconds / 3600, 'hour');
  if (seconds % 60 === 0) return unit(seconds / 60, 'minute');
  return unit(seconds, 'second');
}

/** Time left as 01:59, or 3h 12m beyond an hour. */
export function countdown(seconds: number): string {
  const left = Math.max(0, Math.floor(seconds));
  if (left >= 3600) return `${Math.floor(left / 3600)}h ${String(Math.floor((left % 3600) / 60)).padStart(2, '0')}m`;
  return `${String(Math.floor(left / 60)).padStart(2, '0')}:${String(left % 60).padStart(2, '0')}`;
}

export function ago(seconds: number): string {
  const elapsed = Math.max(0, Math.floor(seconds));
  if (elapsed < 60) return `${elapsed}s ago`;
  if (elapsed < 3600) return `${Math.floor(elapsed / 60)}m ago`;
  if (elapsed < 86400) return `${Math.floor(elapsed / 3600)}h ago`;
  return `${Math.floor(elapsed / 86400)}d ago`;
}

/** Parses what a person typed into a raw token amount. Null when it is not a positive number. */
export function parseAmount(text: string, decimals: number): bigint | null {
  const cleaned = text.replace(/,/g, '').trim();
  if (!/^\d*\.?\d*$/.test(cleaned) || cleaned === '' || cleaned === '.') return null;
  const [whole = '', fraction = ''] = cleaned.split('.');
  const raw = BigInt((whole || '0') + fraction.slice(0, decimals).padEnd(decimals, '0'));
  return raw > 0n ? raw : null;
}
