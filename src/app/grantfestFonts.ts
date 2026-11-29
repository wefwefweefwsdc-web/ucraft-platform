import { Inter, Source_Serif_4 } from 'next/font/google';

/**
 * Grant Fest's type: a formal serif for headings and a plain sans for reading,
 * in the register of a university admissions page. Both are variable fonts
 * with full Cyrillic, so /ru needs no fallthrough trick like the camp's
 * Quicksand → Nunito stack.
 *
 * The variables are applied on the `.gf` wrapper in the Grant Fest layout, not
 * on <html>, so the camp pages never preload these files. That is also why the
 * matching theme tokens in globals.css are `@theme inline` — see the note
 * there.
 */

export const gfInter = Inter({
  subsets: ['latin', 'latin-ext', 'cyrillic', 'cyrillic-ext'],
  variable: '--font-gf-inter',
  display: 'swap',
});

export const gfSourceSerif = Source_Serif_4({
  subsets: ['latin', 'latin-ext', 'cyrillic', 'cyrillic-ext'],
  variable: '--font-gf-source-serif',
  display: 'swap',
});

export const grantFestFontVariables = `${gfInter.variable} ${gfSourceSerif.variable}`;
