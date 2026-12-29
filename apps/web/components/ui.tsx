'use client';
import { CircleAlert } from 'lucide-react';
import { useId } from 'react';
import { stroke } from '@regulars/design';

const look = {
  primary: 'bg-ink px-4 font-bold text-paper hover:bg-rail-on',
  quiet: 'border border-line-2 bg-paper px-4 font-bold hover:bg-wash',
  text: 'font-bold underline decoration-1 underline-offset-4 hover:decoration-2',
};
/** On a phone everything you press is at least 44px high. A mouse needs less. */
export const press = 'min-h-11 md:min-h-10';
export const buttonClass = (kind: keyof typeof look = 'primary', wide = false) =>
  `inline-flex ${press} items-center justify-center gap-2 rounded-input text-body whitespace-nowrap disabled:opacity-45 ${look[kind]} ${wide ? 'w-full' : ''}`;

export function Button({ kind = 'primary', wide, className = '', ...props }: React.ComponentProps<'button'> & { kind?: keyof typeof look; wide?: boolean }) {
  return <button type="button" {...props} className={`${buttonClass(kind, wide)} ${className}`} />;
}

export const FieldError = ({ id, children }: { id?: string; children: React.ReactNode }) => (
  <p id={id} role="alert" className="mt-2 flex gap-2 text-small font-bold"><CircleAlert aria-hidden size={18} strokeWidth={stroke} className="shrink-0" />{children}</p>
);

type FieldProps = { label: string; hint?: React.ReactNode; error?: string; children: (props: { id: string; 'aria-describedby'?: string; 'aria-invalid'?: true }) => React.ReactNode };
export function Field({ label, hint, error, children }: FieldProps) {
  const id = useId();
  const about = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') || undefined;
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block font-bold">{label}</label>
      {children({ id, 'aria-describedby': about, ...(error ? { 'aria-invalid': true as const } : {}) })}
      {hint && <p id={`${id}-hint`} className="mt-1.5 text-small text-ink-3">{hint}</p>}
      {error && <FieldError id={`${id}-error`}>{error}</FieldError>}
    </div>
  );
}

type Option<T> = { value: T; label: string };

/** One choice from a few in a form. Real radio buttons, so arrow keys and screen readers work. */
export function Chips<T extends string>({ legend, options, value, onChange, error, extra }: {
  legend: string; options: Option<T>[]; value: T | null; onChange: (value: T) => void; error?: string; extra?: React.ReactNode;
}) {
  const name = useId();
  return (
    <fieldset aria-describedby={error ? `${name}-error` : undefined}>
      <legend className="mb-1.5 font-bold">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => (
          <label key={o.value} className={`relative flex ${press} cursor-pointer items-center rounded-input border border-line-2 px-3.5 text-left leading-tight font-medium hover:bg-wash has-checked:border-ink has-checked:bg-ink has-checked:text-paper has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent`}>
            <input type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} className="absolute inset-0 cursor-pointer appearance-none rounded-input focus-visible:outline-none" />
            {o.label}
          </label>
        ))}
        {extra}
      </div>
      {error && <FieldError id={`${name}-error`}>{error}</FieldError>}
    </fieldset>
  );
}

/** One choice from a few that changes what a page shows. Scrolls sideways when it doesn't fit. */
export function Segments<T extends string>({ label, options, value, onChange, small = false }: { label: string; options: Option<T>[]; value: T | null; onChange: (value: T) => void; small?: boolean }) {
  const name = useId();
  return (
    <div role="radiogroup" aria-label={label} className="flex max-w-full gap-0.5 overflow-x-auto">
      {options.map((o) => (
        <label key={o.value} className={`relative flex min-h-11 shrink-0 cursor-pointer items-center rounded-[7px] font-medium whitespace-nowrap text-ink-2 hover:bg-wash has-checked:bg-ink has-checked:text-paper has-focus-visible:outline-2 has-focus-visible:-outline-offset-2 has-focus-visible:outline-accent ${small ? 'px-2.5 text-small md:min-h-7' : 'px-2 min-[360px]:px-3 md:min-h-9'}`}>
          <input type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} className="absolute inset-0 cursor-pointer appearance-none focus-visible:outline-none" />
          {o.label}
        </label>
      ))}
    </div>
  );
}

export function Switch({ label, checked, disabled, onChange }: { label: string; checked: boolean; disabled?: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="flex min-h-11 items-center justify-between gap-4 font-bold">
      {label}
      <span className="relative inline-flex h-6.5 w-11 shrink-0 items-center rounded-pill bg-ink-3 has-checked:bg-ink has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent">
        <input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="peer absolute inset-0 cursor-pointer appearance-none focus-visible:outline-none" />
        <span aria-hidden className="pointer-events-none ml-0.75 size-5 rounded-pill bg-paper transition-transform duration-150 peer-checked:translate-x-4.5" />
      </span>
    </label>
  );
}

/** Something the owner should know about, with what to do next. */
export function Notice({ title, children, actions }: { title: string; children?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <section role="status" className="rise rounded-card bg-note px-4 py-3.5 text-note-ink">
      <p className="font-bold">{title}</p>
      {children && <div className="mt-0.5">{children}</div>}
      {actions && <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-ink [&>[class*=underline]]:text-note-ink">{actions}</div>}
    </section>
  );
}

export const Skeleton = ({ className = '' }: { className?: string }) => <span aria-hidden className={`skeleton block ${className}`} />;
