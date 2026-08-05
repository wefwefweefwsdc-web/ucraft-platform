import { cn } from '@/lib/cn';

/**
 * The one motif that makes this site feel *from* Bukhara rather than *about* it.
 *
 * It is a stepped diamond traced from the blue border printing on the
 * organiser's own certificates — the ones visible in the Day 4 photograph. The
 * geometry is deliberately axis-aligned on a 3px grid inside a 24x24 viewBox,
 * so at any integer scale every edge lands on a device pixel and the shape
 * stays crisp instead of turning into a grey smear at small sizes.
 */

const DIAMOND_PATH =
  'M9 0h6v3h3v3h3v3h3v6h-3v3h-3v3h-3v3H9v-3H6v-3H3v-3H0V9h3V6h3V3h3z';

export function IkatDiamond({
  className,
  size = 24,
  strokeOnly = false,
}: {
  className?: string;
  size?: number;
  strokeOnly?: boolean;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
      className={cn('shrink-0', className)}
    >
      <path
        d={DIAMOND_PATH}
        fill={strokeOnly ? 'none' : 'currentColor'}
        stroke={strokeOnly ? 'currentColor' : 'none'}
        strokeWidth={strokeOnly ? 1.5 : undefined}
      />
    </svg>
  );
}

/**
 * A repeating horizontal band of the motif. Used as a section divider and along
 * the top of the footer. Rendered as an SVG <pattern> so it tiles at any width
 * without a single extra DOM node.
 */
export function IkatBand({
  className,
  height = 24,
  opacity = 1,
  id = 'ikat-band',
}: {
  className?: string;
  height?: number;
  opacity?: number;
  id?: string;
}) {
  return (
    <svg
      className={cn('block w-full', className)}
      height={height}
      aria-hidden="true"
      focusable="false"
      preserveAspectRatio="xMidYMid slice"
      style={{ height }}
    >
      <defs>
        <pattern id={id} width="36" height="24" patternUnits="userSpaceOnUse">
          <path d={DIAMOND_PATH} fill="currentColor" opacity={opacity} />
          <rect x="28" y="10.5" width="4" height="3" fill="currentColor" opacity={opacity * 0.55} />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill={`url(#${id})`} />
    </svg>
  );
}

/**
 * Centred divider: hairline — diamond — hairline. Sits between sections that
 * share a register, where a background change alone would not read as a break.
 */
export function IkatDivider({ className }: { className?: string }) {
  return (
    <div className={cn('flex items-center justify-center gap-4', className)} aria-hidden="true">
      <span className="h-px w-16 bg-current opacity-25 sm:w-28" />
      <IkatDiamond size={14} className="opacity-70" />
      <IkatDiamond size={20} />
      <IkatDiamond size={14} className="opacity-70" />
      <span className="h-px w-16 bg-current opacity-25 sm:w-28" />
    </div>
  );
}
