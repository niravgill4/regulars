import { logo } from '@regulars/design';

/** The mark: an R whose bowl is a food truck's awning. */
export function Mark({ size = 40, dark = false }: { size?: number; dark?: boolean }) {
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} aria-hidden className="shrink-0">
      <path fill={dark ? '#fff' : 'var(--ink)'} d={logo.stem} /><path fill={dark ? logo.awningOnDark : logo.awningOnLight} d={logo.awning} />
    </svg>
  );
}

export const Wordmark = () => <p className="flex items-center gap-2 text-title font-heavy tracking-tight"><Mark size={34} />Regulars</p>;
