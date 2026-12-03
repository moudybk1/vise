import type { ButtonHTMLAttributes, ReactNode } from 'react';

// The terminal's few primitives. Square corners, 1px rules, one filled button (Oat).

export const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' ');

const BUTTON = {
  primary:
    'h-11 w-full bg-oat px-4 text-sm font-medium text-aubergine hover:bg-white active:translate-y-px disabled:bg-line disabled:text-oat-3 disabled:active:translate-y-0',
  secondary:
    'h-9 border border-line px-3 text-[0.8125rem] text-oat hover:border-oat-3 hover:bg-raised disabled:text-oat-3 disabled:hover:border-line disabled:hover:bg-transparent',
  quiet:
    'text-[0.8125rem] text-oat-2 underline decoration-oat-3 underline-offset-4 hover:text-oat hover:decoration-oat disabled:text-oat-3 disabled:no-underline',
};

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof BUTTON };

export function Button({ variant = 'secondary', className, type = 'button', ...props }: ButtonProps) {
  return (
    <button
      type={type}
      className={cx(
        'inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap transition-colors duration-150 disabled:cursor-not-allowed',
        BUTTON[variant],
        className,
      )}
      {...props}
    />
  );
}

/** One ruled line of a ledger: what it is on the left, the amount with its unit on the right. */
export function Row({ label, children, note }: { label: ReactNode; children: ReactNode; note?: ReactNode }) {
  return (
    <div className="border-t border-line py-2.5">
      <div className="flex items-baseline justify-between gap-4">
        <dt className="text-[0.8125rem] text-oat-2">{label}</dt>
        <dd className="num text-right text-[0.9375rem] text-oat">{children}</dd>
      </div>
      {note ? <p className="mt-1 text-right text-xs text-oat-3">{note}</p> : null}
    </div>
  );
}

type Choice<T> = { value: T; label: string; disabled?: boolean };

/** A row of mutually exclusive choices. */
export function Segmented<T extends string | number>({
  label,
  value,
  options,
  onChange,
  className,
}: {
  label: string;
  value: T;
  options: Choice<T>[];
  onChange: (value: T) => void;
  className?: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className={cx('flex border border-line', className)}>
      {options.map((option, index) => {
        const checked = option.value === value;
        return (
          <button
            key={String(option.value)}
            type="button"
            role="radio"
            aria-checked={checked}
            disabled={option.disabled}
            onClick={() => onChange(option.value)}
            className={cx(
              'h-9 min-w-0 flex-1 px-2 text-[0.8125rem] transition-colors duration-150 disabled:cursor-not-allowed disabled:text-line',
              index > 0 && 'border-l border-line',
              checked ? 'bg-line text-oat' : 'text-oat-3 hover:bg-raised hover:text-oat',
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

/** An amount with its unit beside it, as the brand voice asks. */
export function Amount({ value, unit }: { value: string; unit: string }) {
  return (
    <>
      {value} <span className="text-oat-3">{unit}</span>
    </>
  );
}

/** A message that explains a blocked or failed state: what is wrong and what to do. */
export function Notice({ tone = 'info', children }: { tone?: 'info' | 'warn' | 'error'; children: ReactNode }) {
  const color = tone === 'error' ? 'border-danger/50 text-danger' : tone === 'warn' ? 'border-clamped/50 text-clamped' : 'border-line text-oat-2';
  return (
    <p role={tone === 'error' ? 'alert' : undefined} className={cx('border px-3 py-2 text-[0.8125rem] leading-5', color)}>
      {children}
    </p>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <span aria-hidden className={cx('block animate-pulse bg-raised', className)} />;
}

/** A transaction hash linked to the chain's explorer, when the chain has one. */
export function TxLink({ hash, explorerUrl, children }: { hash: string; explorerUrl: string | null; children?: ReactNode }) {
  const text = children ?? `${hash.slice(0, 10)}…`;
  if (!explorerUrl) return <span className="num text-oat-3">{text}</span>;
  return (
    <a
      className="num text-oat-2 underline decoration-oat-3 hover:text-oat"
      href={`${explorerUrl}/tx/${hash}`}
      target="_blank"
      rel="noreferrer"
    >
      {text}
    </a>
  );
}
