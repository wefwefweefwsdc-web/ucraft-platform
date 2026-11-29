'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { CrossIcon } from '@/components/ui/icons';

/** The panel's id, for `aria-controls`. There is one header per page. */
const PANEL_ID = 'gf-mobile-menu';

/**
 * The header's disclosure menu below the xl breakpoint.
 *
 * A plain disclosure — a button with `aria-expanded` that shows and hides the
 * panel after it — not a modal: focus stays on the button, Tab walks into the
 * links, and the page underneath stays reachable. The panel's content is
 * rendered on the server and passed in as children.
 *
 * Closes on Escape (focus returns to the button), on a press outside, and
 * when a link inside is followed — an in-page anchor does not change the
 * pathname, so nothing else would close it.
 */
export function MobileMenu({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      buttonRef.current?.focus();
    };
    const onPointer = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (panelRef.current?.contains(target) || buttonRef.current?.contains(target)) return;
      setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointer);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointer);
    };
  }, [open]);

  return (
    <div className="xl:hidden">
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={open}
        aria-controls={PANEL_ID}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-md px-2.5 text-[0.9375rem] font-semibold text-gf-900 transition-colors hover:bg-gf-50"
      >
        {open ? <CrossIcon size={22} /> : <MenuIcon />}
        {/* Visible from sm up; below that the icon carries it, and the name stays. */}
        <span className="sr-only sm:not-sr-only">{label}</span>
      </button>

      {/* Positioned against the sticky header, so it opens flush under the bar. */}
      <div
        id={PANEL_ID}
        ref={panelRef}
        hidden={!open}
        onClick={(e) => {
          if ((e.target as Element).closest('a')) setOpen(false);
        }}
        className="absolute inset-x-0 top-full max-h-[calc(100dvh-4rem)] overflow-y-auto border-b border-gf-100 bg-white shadow-lg"
      >
        {children}
      </div>
    </div>
  );
}

function MenuIcon() {
  return (
    <svg
      width={22}
      height={22}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      aria-hidden="true"
      focusable="false"
      className="shrink-0"
    >
      <path d="M4 7h16M4 12h16M4 17h16" />
    </svg>
  );
}
