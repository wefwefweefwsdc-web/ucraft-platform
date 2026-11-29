import Image from 'next/image';
import logo from '@/assets/images/logo.png';
import { cn } from '@/lib/cn';

/**
 * The UCraft monogram, on a light chip.
 *
 * The chip is not decoration. The supplied mark is a purple gradient around
 * #601B60, which is **1.55:1 on the ink-950 header** — below even the 3:1 floor
 * for non-text graphics, and the thin outlined stroke of the "C" disappears
 * into the navy entirely. On orchid-50 it measures 11.4:1.
 *
 * The alternative was recolouring the mark to orchid, which would have solved
 * the contrast and lost the gradient the logo is built on. A light chip keeps
 * the brand exactly as it was drawn and reads as a deliberate badge rather than
 * a logo someone forgot to check against its background.
 *
 * orchid-50 rather than pure white: it is warm enough not to punch a cold hole
 * in the night register, and it leaves orchid-300 as the header's only
 * saturated gold, which is the "Apply" pill.
 *
 * Decorative by design — `alt=""`. Both callers already supply the accessible
 * name, the header through the link's aria-label and the footer through the
 * wordmark beside it. Marking it up as an image would make a screen reader
 * announce the brand twice.
 */
export function Logo({ size = 36, className }: { size?: number; className?: string }) {
  // The trimmed mark is 256x217. Inset to 68% so the glyph has air inside the
  // chip and optically matches the cap height of the wordmark next to it.
  const w = Math.round(size * 0.68);
  const h = Math.round((w * 217) / 256);

  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-[28%] bg-orchid-50',
        'shadow-[0_2px_10px_-4px_rgba(0,0,0,.55)]',
        className,
      )}
      style={{ width: size, height: size }}
    >
      <Image src={logo} alt="" width={w} height={h} priority />
    </span>
  );
}
