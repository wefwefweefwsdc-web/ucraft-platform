import type { ReactNode } from 'react';

/**
 * A `t.rich` tag for a link that leaves the site — the support desk or the
 * bot. Deliberately neither a client nor a server module: the server pages
 * and the client components both hand it to `t.rich`.
 *
 * Telegram links open in a new tab (the app takes over on phones), so the
 * link says so to a screen reader; sighted users see the tab open.
 */
export function externalLink(href: string, newTabLabel: string, className = 'gf-link') {
  return function ExternalLinkChunk(chunks: ReactNode) {
    return (
      <a href={href} className={className} target="_blank" rel="noopener noreferrer">
        {chunks}
        <span className="sr-only"> {newTabLabel}</span>
      </a>
    );
  };
}
