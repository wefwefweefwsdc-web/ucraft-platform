import { cn } from '@/lib/cn';

/**
 * Grant Fest's one button style, as a class string so it fits a <Link>, an
 * <a> to Click or Telegram, and a <button> alike.
 *
 * Square-ish and solid, like a university's "Apply" button — not the camp's
 * rounded tint. Contrast: white on gf-700 12.20:1; gf-950 on gfgold-300 is
 * above 11.31:1 (the gf-900 figure), for the dark band only.
 */

export type GfButtonVariant = 'primary' | 'secondary' | 'onDark' | 'ghost';
export type GfButtonSize = 'md' | 'lg';

const BASE =
  'inline-flex items-center justify-center gap-2 rounded-md font-semibold no-underline ' +
  'transition-colors duration-150 select-none text-center ' +
  'disabled:pointer-events-none disabled:opacity-55 aria-disabled:pointer-events-none aria-disabled:opacity-55';

const VARIANTS: Record<GfButtonVariant, string> = {
  primary: 'bg-gf-700 text-white hover:bg-gf-800 active:bg-gf-900',
  secondary: 'border border-gf-700 bg-white text-gf-700 hover:bg-gf-50 active:bg-gf-100',
  onDark: 'bg-gfgold-300 text-gf-950 hover:bg-gfgold-100',
  ghost: 'text-gf-700 hover:bg-gf-50',
};

const SIZES: Record<GfButtonSize, string> = {
  md: 'min-h-11 px-5 py-2.5 text-[0.9375rem]',
  lg: 'min-h-13 px-7 py-3.5 text-base sm:text-lg',
};

export function gfButton(
  variant: GfButtonVariant = 'primary',
  size: GfButtonSize = 'md',
  className?: string,
): string {
  return cn(BASE, VARIANTS[variant], SIZES[size], className);
}
