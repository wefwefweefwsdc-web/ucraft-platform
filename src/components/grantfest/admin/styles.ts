/**
 * The admin page's compact controls. Not `gfButton` with smaller classes
 * appended: `cn` does not merge, and two conflicting Tailwind utilities on one
 * element resolve by stylesheet order, not by the order they are written in.
 * For the same reason `fieldBase` has no width or font size — each use adds
 * its own. Same colours as `gfButton`, so the contrast figures there hold.
 */

const SMALL =
  'inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md font-semibold ' +
  'min-h-9 px-3 py-1.5 text-sm transition-colors duration-150 select-none ' +
  'disabled:pointer-events-none disabled:opacity-55 aria-disabled:cursor-not-allowed aria-disabled:opacity-55';

export const smallButton = {
  primary: `${SMALL} bg-gf-700 text-white hover:bg-gf-800 active:bg-gf-900`,
  secondary: `${SMALL} border border-gf-700 bg-white text-gf-700 hover:bg-gf-50 active:bg-gf-100`,
} as const;

/** slate-500 is the lightest border that keeps the 3:1 a field's edge needs on white. */
export const fieldBase =
  'block rounded-md border border-slate-500 bg-white px-3 py-2 text-slate-900 aria-[invalid=true]:border-red-700';

export const labelClass = 'block text-sm font-semibold text-slate-800';
