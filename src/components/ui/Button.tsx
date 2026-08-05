import { forwardRef } from 'react';
import type { ComponentPropsWithoutRef, ReactNode } from 'react';
import { Link } from '@/i18n/routing';
import { cn } from '@/lib/cn';

/**
 * Inverted CTA hierarchy: gold is primary, blue is secondary.
 *
 * This is forced by contrast, not taste. White on the brand blue #3E82AD is
 * 4.20:1 — under the 4.5:1 floor for body-sized text — and white on the brand
 * yellow #FFEDA2 is 1.17:1, which is functionally invisible. The only pairing
 * that clears AAA is ink-950 text on butter-300, at 12.66:1. So the yellow
 * becomes the button and the blue becomes the outline.
 */

type Variant = 'primary' | 'secondary' | 'ghost' | 'onNight';
type Size = 'sm' | 'md' | 'lg';

const BASE =
  'relative inline-flex items-center justify-center gap-2 font-sans font-semibold ' +
  'rounded-full transition-[transform,box-shadow,background-color,color] duration-200 ' +
  'ease-[cubic-bezier(0.16,1,0.3,1)] select-none whitespace-nowrap ' +
  'disabled:opacity-55 disabled:pointer-events-none active:translate-y-px';

const VARIANTS: Record<Variant, string> = {
  // 12.66:1
  primary:
    'bg-butter-300 text-ink-950 shadow-[0_1px_2px_rgba(28,24,18,.14),0_10px_28px_-10px_rgba(185,133,28,.55)] ' +
    'hover:bg-butter-200 hover:shadow-[0_2px_6px_rgba(28,24,18,.16),0_16px_38px_-12px_rgba(185,133,28,.6)] hover:-translate-y-0.5',
  // Outline, never filled — see note above.
  secondary:
    'border border-ink-500/45 text-ink-700 bg-transparent hover:bg-ink-500/8 hover:border-ink-500/70',
  ghost: 'text-ink-700 hover:bg-ink-950/6',
  // For the night register: light-on-dark outline.
  onNight:
    'border border-butter-200/45 text-butter-100 bg-transparent hover:bg-butter-200/12 hover:border-butter-200/80',
};

const SIZES: Record<Size, string> = {
  sm: 'text-[0.8125rem] px-4 py-2',
  md: 'text-[0.9375rem] px-6 py-3',
  lg: 'text-base px-8 py-4',
};

type CommonProps = {
  variant?: Variant;
  size?: Size;
  className?: string;
  children: ReactNode;
};

export const Button = forwardRef<
  HTMLButtonElement,
  CommonProps & ComponentPropsWithoutRef<'button'>
>(function Button({ variant = 'primary', size = 'md', className, children, ...rest }, ref) {
  return (
    <button ref={ref} className={cn(BASE, VARIANTS[variant], SIZES[size], className)} {...rest}>
      {children}
    </button>
  );
});

/** Locale-aware internal link styled as a button. */
export function ButtonLink({
  href,
  variant = 'primary',
  size = 'md',
  className,
  children,
  ...rest
}: CommonProps & { href: string } & Omit<ComponentPropsWithoutRef<'a'>, 'href'>) {
  return (
    <Link href={href} className={cn(BASE, VARIANTS[variant], SIZES[size], className)} {...rest}>
      {children}
    </Link>
  );
}

/** External link (Telegram, bank apps) styled as a button. */
export function ExternalButtonLink({
  href,
  variant = 'primary',
  size = 'md',
  className,
  children,
  ...rest
}: CommonProps & { href: string } & Omit<ComponentPropsWithoutRef<'a'>, 'href'>) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={cn(BASE, VARIANTS[variant], SIZES[size], className)}
      {...rest}
    >
      {children}
    </a>
  );
}
