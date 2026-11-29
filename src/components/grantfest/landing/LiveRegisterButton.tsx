'use client';

import { Link } from '@/i18n/routing';
import { gfButton, type GfButtonSize, type GfButtonVariant } from '@/components/grantfest/button';
import { ArrowRightIcon } from '@/components/ui/icons';
import type { PhaseClock } from './phase';
import { useLivePhase } from './useLivePhase';

/**
 * The Register button, which takes itself away once registration closes —
 * at render if the server already knows, or the moment the deadline passes
 * if the page was open across it. The register API refuses late requests
 * anyway; this only stops the page offering something it cannot give.
 *
 * `href` and `label` arrive as props so this island never pulls the config
 * or a message catalogue into the browser bundle.
 */
export function LiveRegisterButton({
  clock,
  href,
  label,
  variant = 'primary',
  size = 'md',
  className,
  arrow = false,
}: {
  clock: PhaseClock;
  href: string;
  label: string;
  variant?: GfButtonVariant;
  size?: GfButtonSize;
  className?: string;
  arrow?: boolean;
}) {
  const phase = useLivePhase(clock);
  if (phase === 'closed') return null;

  return (
    <Link href={href} className={gfButton(variant, size, className)}>
      {label}
      {arrow && <ArrowRightIcon size={size === 'lg' ? 20 : 18} />}
    </Link>
  );
}
