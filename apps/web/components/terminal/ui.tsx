import type { ButtonHTMLAttributes, ReactNode } from 'react';

export const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' ');

const BUTTON = {
  primary:
    'h-12 w-full rounded-full bg-oat px-6 text-[0.9375rem] font-medium text-aubergine hover:bg-white active:translate-y-px disabled:bg-raised disabled:text-oat-3 disabled:active:translate-y-0',
  secondary:
    'h-9 rounded-full border border-line px-4 text-[0.8125rem] font-medium text-oat hover:border-oat-3 hover:bg-raised active:translate-y-px disabled:text-oat-3 disabled:hover:border-line disabled:hover:bg-transparent disabled:active:translate-y-0',
  quiet: 'text-[0.8125rem] font-medium text-oat-2 hover:text-oat disabled:text-oat-3',
};

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof BUTTON };

/** Things you press are pills. `primary` is the one Oat fill on a screen. */
export function Button({ variant = 'secondary', className, type = 'button', ...props }: ButtonProps) {
  return (
    <button
      type={type}
      className={cx(
        'inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap transition-colors duration-200 disabled:cursor-not-allowed',
        BUTTON[variant],
        className,
      )}
      {...props}
    />
  );
}

// Side is not a state, so Call and Put stay neutral; colour is kept for what the option is doing.
const BADGE_TONES = {
  neutral: 'text-oat-3',
  call: 'text-oat',
  put: 'text-oat',
  itm: 'text-itm',
  clamped: 'text-clamped',
  danger: 'text-danger',
  oat: 'text-iris-2',
};
const DOTTED: (keyof typeof BADGE_TONES)[] = ['itm', 'clamped', 'danger'];

/** A mono label for side, status or ownership. Status tones carry a dot. */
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
    <span className={cx('label inline-flex items-center gap-1.5 whitespace-nowrap', BADGE_TONES[tone], className)}>
      {DOTTED.includes(tone) ? <span aria-hidden className="size-1.5 rounded-full bg-current" /> : null}
      {children}
    </span>
  );
}

/** One ruled fact: term left, amount right. */
export function Row({ label, children, note }: { label: ReactNode; children: ReactNode; note?: ReactNode }) {
  return (
    <div className="border-t border-line py-2.5">
      <div className="flex items-baseline justify-between gap-4">
        <dt className="text-[0.8125rem] text-oat-2">{label}</dt>
        <dd className="num text-right text-[0.875rem] text-oat">{children}</dd>
      </div>
      {note ? <p className="mt-0.5 text-right text-[0.75rem] text-oat-3">{note}</p> : null}
    </div>
  );
}

type Choice<T> = { value: T; label: string; badge?: string | number | null; disabled?: boolean };
type ChoiceProps<T> = { label: string; value: T; options: Choice<T>[]; onChange: (value: T) => void; className?: string };

/** A pill track for picking one value of a setting. */
export function Segmented<T extends string | number>({ label, value, options, onChange, className }: ChoiceProps<T>) {
  return (
    <div role="radiogroup" aria-label={label} className={cx('flex gap-1 rounded-full border border-line p-1', className)}>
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
              'h-8 min-w-0 flex-1 truncate rounded-full px-2.5 text-[0.8125rem] font-medium transition-colors duration-200 disabled:cursor-not-allowed disabled:opacity-40',
              checked ? 'bg-raised text-oat' : 'text-oat-3 hover:text-oat',
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

/** Underlined tabs for switching what a region shows. The lit rule marks the open one. */
export function Tabs<T extends string>({ label, value, options, onChange, className }: ChoiceProps<T>) {
  return (
    <div role="tablist" aria-label={label} className={cx('fade-x flex gap-x-6 overflow-x-auto overflow-y-hidden border-b border-line [scrollbar-width:none]', className)}>
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="tab"
            aria-selected={selected}
            onClick={() => onChange(option.value)}
            className={cx(
              'flex h-11 shrink-0 items-center gap-2 border-b-2 text-[0.875rem] font-medium whitespace-nowrap transition-colors duration-200',
              selected ? 'border-iris-2 text-oat' : 'border-transparent text-oat-3 hover:text-oat',
            )}
          >
            {option.label}
            {option.badge !== undefined && option.badge !== null ? <span className="num text-xs font-normal text-oat-3">{option.badge}</span> : null}
          </button>
        );
      })}
    </div>
  );
}

/** A small mono label above a control or a figure. */
export function Label({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cx('label block text-oat-3', className)}>{children}</span>;
}

export function Amount({ value, unit }: { value: string; unit: string }) {
  return (
    <>
      {value} <span className="font-normal text-oat-3">{unit}</span>
    </>
  );
}

export function Notice({ tone = 'info', children }: { tone?: 'info' | 'warn' | 'error'; children: ReactNode }) {
  const color = tone === 'error' ? 'border-danger/50 text-danger' : tone === 'warn' ? 'border-clamped/50 text-clamped' : 'border-line text-oat-2';
  return (
    <p role={tone === 'error' ? 'alert' : undefined} className={cx('border px-3.5 py-2.5 text-[0.8125rem] leading-5', color)}>
      {children}
    </p>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <span aria-hidden className={cx('block animate-pulse bg-raised', className)} />;
}

export function TxLink({ hash, explorerUrl, children }: { hash: string; explorerUrl: string | null; children?: ReactNode }) {
  const text = children ?? `${hash.slice(0, 10)}…`;
  if (!explorerUrl) return <span className="num text-oat-3">{text}</span>;
  return (
    <a className="num text-oat-2 underline decoration-oat-3 hover:text-oat" href={`${explorerUrl}/tx/${hash}`} target="_blank" rel="noreferrer">
      {text}
    </a>
  );
}
