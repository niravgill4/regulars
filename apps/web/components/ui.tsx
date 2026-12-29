'use client';
import { CircleAlert } from 'lucide-react';
import { useId } from 'react';
import { stroke } from '@regulars/design';

const look = {
  primary: 'bg-accent text-on-accent font-bold active:opacity-90',
  quiet: 'border border-ink-2 font-bold active:bg-wash',
  text: 'font-bold underline decoration-1 underline-offset-4 active:bg-wash',
};
export const buttonClass = (kind: keyof typeof look = 'primary', wide = false) =>
  `inline-flex min-h-13 items-center justify-center gap-2 rounded-card text-body disabled:opacity-50 ${kind === 'text' ? '' : 'px-5'} ${look[kind]} ${wide ? 'w-full' : ''}`;

export function Button({ kind = 'primary', wide, className = '', ...props }: React.ComponentProps<'button'> & { kind?: keyof typeof look; wide?: boolean }) {
  return <button type="button" {...props} className={`${buttonClass(kind, wide)} ${className}`} />;
}

export const FieldError = ({ id, children }: { id?: string; children: React.ReactNode }) => (
  <p id={id} role="alert" className="mt-2 flex gap-2 text-small font-bold"><CircleAlert aria-hidden size={20} strokeWidth={stroke} className="mt-px shrink-0" />{children}</p>
);

type FieldProps = { label: string; hint?: React.ReactNode; error?: string; children: (props: { id: string; 'aria-describedby'?: string; 'aria-invalid'?: true }) => React.ReactNode };
export function Field({ label, hint, error, children }: FieldProps) {
  const id = useId();
  const about = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') || undefined;
  return (
    <div>
      <label htmlFor={id} className="mb-2 block font-bold">{label}</label>
      {children({ id, 'aria-describedby': about, ...(error ? { 'aria-invalid': true as const } : {}) })}
      {hint && <p id={`${id}-hint`} className="mt-2 text-small text-ink-2">{hint}</p>}
      {error && <FieldError id={`${id}-error`}>{error}</FieldError>}
    </div>
  );
}

/** One choice from a few. Real radio buttons, so arrow keys and screen readers work. */
export function Chips<T extends string>({ legend, options, value, onChange, error, extra }: {
  legend: string; options: { value: T; label: string }[]; value: T | null; onChange: (value: T) => void; error?: string; extra?: React.ReactNode;
}) {
  const name = useId();
  return (
    <fieldset aria-describedby={error ? `${name}-error` : undefined}>
      <legend className="mb-2 font-bold">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => (
          <label key={o.value} className="relative flex min-h-12 cursor-pointer items-center rounded-pill border border-ink-2 px-4 text-left leading-tight has-checked:border-ink has-checked:bg-ink has-checked:font-bold has-checked:text-paper has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent dark:has-focus-visible:outline-loss">
            <input type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} className="absolute inset-0 cursor-pointer appearance-none rounded-pill focus-visible:outline-none" />
            {o.label}
          </label>
        ))}
        {extra}
      </div>
      {error && <FieldError id={`${name}-error`}>{error}</FieldError>}
    </fieldset>
  );
}

export function Switch({ label, checked, onChange }: { label: string; checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="flex min-h-12 items-center justify-between gap-4 font-bold">
      {label}
      <span className="relative inline-flex h-8 w-14 shrink-0 items-center rounded-pill border border-ink-2 bg-range has-checked:border-ink has-checked:bg-ink has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent dark:has-focus-visible:outline-loss">
        <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} className="peer absolute inset-0 cursor-pointer appearance-none focus-visible:outline-none" />
        <span aria-hidden className="pointer-events-none ml-1 size-6 rounded-pill border border-ink-2 bg-paper transition-transform duration-200 peer-checked:translate-x-5.5" />
      </span>
    </label>
  );
}

/** Something the owner should know about, with what to do next. */
export function Notice({ title, children, actions }: { title: string; children?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <section role="status" className="rise rounded-card border border-ink-2 p-4">
      <p className="font-bold">{title}</p>
      {children && <div className="mt-1 text-ink-2">{children}</div>}
      {actions && <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2">{actions}</div>}
    </section>
  );
}

export const Skeleton = ({ className = '' }: { className?: string }) => <span aria-hidden className={`skeleton block ${className}`} />;
