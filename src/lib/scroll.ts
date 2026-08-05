/**
 * `scrollIntoView` that honours the reduced-motion preference.
 *
 * The blanket `@media (prefers-reduced-motion: reduce)` rule in globals.css sets
 * `scroll-behavior: auto !important`, but it does not cover this case: CSS
 * `scroll-behavior` only decides what `behavior: 'auto'` means. A literal
 * `behavior: 'smooth'` passed to the method is an explicit instruction and wins.
 *
 * That matters most in the wizard, which scrolls the page on every Next click
 * and again on every validation error — animating a full-page jump repeatedly
 * for the one group of people who asked the operating system not to.
 */
export function scrollIntoViewSafely(
  element: Element | null | undefined,
  block: ScrollLogicalPosition = 'start',
): void {
  if (!element) return;
  // matchMedia is guarded rather than assumed: this runs inside rAF callbacks
  // and jsdom-style environments where the API can be absent.
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  element.scrollIntoView({ block, behavior: reduce ? 'auto' : 'smooth' });
}
