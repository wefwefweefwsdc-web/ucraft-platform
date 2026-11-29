'use client';

import { usePathname } from '@/i18n/routing';

/**
 * Chooses the page chrome by section.
 *
 * The camp pages share the night-plum header and footer the root layout
 * renders. Grant Fest is a different programme with a different look, so its
 * layout brings its own header, footer and `<main id="main">` — and this
 * steps aside for it. The header and footer still arrive as server-rendered
 * props; this only decides whether to place them.
 */
export function SiteChrome({
  header,
  footer,
  children,
}: {
  header: React.ReactNode;
  footer: React.ReactNode;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const ownChrome = pathname === '/grantfest' || pathname.startsWith('/grantfest/');

  if (ownChrome) return <>{children}</>;

  return (
    <>
      {header}
      <main id="main">{children}</main>
      {footer}
    </>
  );
}
