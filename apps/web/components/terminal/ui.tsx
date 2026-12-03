import type { ButtonHTMLAttributes, ReactNode } from 'react';

export const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' ');

const BUTTON = {
  primary:
    'h-11 w-full rounded-xl bg-oat px-4 text-sm font-semibold text-[#181122] shadow-[0_0_24px_-6px_rgba(244,242,238,0.3)] hover:bg-white active:scale-[0.985] disabled:border disabled:border-white/[0.08] disabled:bg-white/[0.04] disabled:text-oat-2/75 disabled:shadow-none disabled:active:scale-100',
  secondary:
    'h-9 rounded-lg border border-white/[0.1] bg-white/[0.03] px-3 text-[0.8125rem] font-medium text-oat hover:border-white/[0.2] hover:bg-white/[0.07] active:scale-[0.985] disabled:border-white/[0.06] disabled:bg-transparent disabled:text-oat-3 disabled:active:scale-100',
  quiet:
    'text-[0.8125rem] font-medium text-oat-2 hover:text-oat transition-colors disabled:text-oat-3',
};

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof BUTTON };

export function Button({ variant = 'secondary', className, type = 'button', ...props }: ButtonProps) {
  return (
    <button
      type={type}
      className={cx(
        'inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap transition-all duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] disabled:cursor-not-allowed',
        BUTTON[variant],
        className,
      )}
      {...props}
    />
  );
}

const BADGE_TONES = {
  neutral: 'border-white/[0.1] bg-white/[0.04] text-oat-2',
  call: 'border-itm/30 bg-itm/12 text-itm',
  put: 'border-clamped/30 bg-clamped/12 text-clamped',
  itm: 'border-itm/40 bg-itm/15 text-itm',
  clamped: 'border-clamped/40 bg-clamped/15 text-clamped',
  danger: 'border-danger/40 bg-danger/12 text-danger',
  oat: 'border-iris/40 bg-iris/15 text-[#d7c6ec]',
};

/** Pill badge for option side, status, or ownership. */
export function Badge({
  tone = 'neutral',
  className,
  children,
}: {
  tone?: keyof typeof BADGE_TONES;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[0.6875rem] font-semibold tracking-wide whitespace-nowrap',
        BADGE_TONES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

/** Clean key-value row inside trade panels. */
export function Row({ label, children, note }: { label: ReactNode; children: ReactNode; note?: ReactNode }) {
  return (
    <div className="border-t border-white/[0.06] py-2.5">
      <div className="flex items-baseline justify-between gap-4">
        <dt className="text-[0.8125rem] text-oat-2">{label}</dt>
        <dd className="num text-right text-[0.875rem] font-medium text-oat">{children}</dd>
      </div>
      {note ? <p className="mt-0.5 text-right text-[0.75rem] text-oat-3">{note}</p> : null}
    </div>
  );
}

type Choice<T> = { value: T; label: string; badge?: string | number | null; disabled?: boolean };

/** Tactile pill segmented control. */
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
    <div
      role="radiogroup"
      aria-label={label}
      className={cx('flex gap-1 rounded-xl border border-white/[0.07] bg-canvas/80 p-1', className)}
    >
      {options.map((option) => {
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
              'flex h-8 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-lg px-2.5 text-[0.8125rem] font-medium transition-all duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] disabled:cursor-not-allowed disabled:opacity-40',
              checked
                ? 'bg-raised text-oat shadow-[0_1px_0_rgba(255,255,255,0.08)_inset,0_2px_8px_rgba(0,0,0,0.4)]'
                : 'text-oat-3 hover:bg-white/[0.03] hover:text-oat-2',
            )}
          >
            <span className="truncate">{option.label}</span>
            {option.badge !== undefined && option.badge !== null ? (
              <span className="num text-[0.6875rem] text-oat-3">{option.badge}</span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

export function Amount({ value, unit }: { value: string; unit: string }) {
  return (
    <>
      {value} <span className="font-normal text-oat-3">{unit}</span>
    </>
  );
}

export function Notice({ tone = 'info', children }: { tone?: 'info' | 'warn' | 'error'; children: ReactNode }) {
  const color =
    tone === 'error'
      ? 'border-danger/30 bg-danger/10 text-danger'
      : tone === 'warn'
        ? 'border-clamped/30 bg-clamped/10 text-clamped'
        : 'border-white/[0.08] bg-white/[0.03] text-oat-2';
  return (
    <p role={tone === 'error' ? 'alert' : undefined} className={cx('rounded-xl border px-3.5 py-2.5 text-[0.8125rem] leading-5', color)}>
      {children}
    </p>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <span aria-hidden className={cx('block animate-pulse rounded-lg bg-white/[0.06]', className)} />;
}

export function TxLink({ hash, explorerUrl, children }: { hash: string; explorerUrl: string | null; children?: ReactNode }) {
  const text = children ?? `${hash.slice(0, 10)}…`;
  if (!explorerUrl) return <span className="num text-oat-3">{text}</span>;
  return (
    <a
      className="num text-oat-2 underline decoration-white/20 hover:text-oat"
      href={`${explorerUrl}/tx/${hash}`}
      target="_blank"
      rel="noreferrer"
    >
      {text}
    </a>
  );
}
