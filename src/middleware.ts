import createMiddleware from 'next-intl/middleware';
import { routing } from './i18n/routing';

/**
 * This file must live in src/, beside the app directory — NOT at the repo root.
 *
 * Next only looks for middleware next to `app/`. With the app under `src/app`,
 * a root-level middleware.ts is not an error and not a warning: it is silently
 * ignored, and `.next/server/middleware-manifest.json` builds out empty.
 *
 * The symptom was that `ucraft.uz` with no path returned a 404 instead of
 * redirecting to /en — and the bare domain is what people type and what goes on
 * a poster. Confirm a move like this in the build output, not by eye: it should
 * report `ƒ Middleware` with a size, and sortedMiddleware should list '/'.
 */
export default createMiddleware(routing);

export const config = {
  // Everything except API routes, Next internals, and files with an extension.
  matcher: ['/((?!api|_next|_vercel|.*\\..*).*)'],
};
