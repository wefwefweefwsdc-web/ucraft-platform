import { Playfair_Display, Quicksand, Parisienne, Nunito } from 'next/font/google';

/**
 * Font loading, and the one defect that has to be fixed before anything else.
 *
 * Quicksand ships latin / latin-ext / vietnamese ONLY. It has no Cyrillic.
 * Parisienne is latin-only. Untreated, the entire /ru locale renders as tofu.
 *
 * The fix is a unicode-range fallthrough: Quicksand declares no Cyrillic
 * coverage, so Cyrillic codepoints skip past it to Nunito — which is loaded
 * here specifically with the cyrillic subsets and is close enough in
 * construction (geometric-humanist, high x-height, rounded terminals) that the
 * seam is invisible in running text.
 *
 * `adjustFontFallback: false` on Quicksand is load-bearing: with it on,
 * next/font appends a metric-adjusted local face to the family, and that face
 * has NO unicode-range restriction — so it would swallow the Cyrillic before
 * Nunito ever got a look in. Nunito keeps its adjustment because it is the
 * terminus of the stack.
 */

export const playfair = Playfair_Display({
  subsets: ['latin', 'latin-ext', 'cyrillic'],
  variable: '--font-playfair',
  display: 'swap',
  weight: ['400', '500', '600', '700'],
  style: ['normal', 'italic'],
});

export const quicksand = Quicksand({
  subsets: ['latin', 'latin-ext'],
  variable: '--font-quicksand',
  display: 'swap',
  weight: ['400', '500', '600', '700'],
  adjustFontFallback: false, // see note above — do not remove
});

export const nunito = Nunito({
  subsets: ['cyrillic', 'cyrillic-ext', 'latin'],
  variable: '--font-nunito',
  display: 'swap',
  weight: ['400', '500', '600', '700'],
});

export const parisienne = Parisienne({
  subsets: ['latin'],
  variable: '--font-parisienne',
  display: 'swap',
  weight: ['400'],
});

export const fontVariables = [
  playfair.variable,
  quicksand.variable,
  nunito.variable,
  parisienne.variable,
].join(' ');
