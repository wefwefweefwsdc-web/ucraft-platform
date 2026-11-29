import { exportKeyMatches, requireAdmin } from '@/lib/grantfest/adminGuard';
import { registrationsCsv, tashkentDate } from '@/lib/grantfest/csv';
import { json, NO_STORE } from '@/lib/grantfest/http';
import { getStore } from '@/lib/grantfest/store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const HEADERS = {
  ...NO_STORE,
  'x-robots-tag': 'noindex',
  // Names are user text; a browser must never sniff the file into HTML.
  'x-content-type-options': 'nosniff',
};

/** U+FEFF, built from its code point: a literal one is invisible and easily lost in an edit. */
const BOM = String.fromCharCode(0xfeff);

/**
 * GET → every registration as CSV.
 *
 * Two callers, told apart by `?key=`:
 *
 *  - the admin's "Download CSV" link (session cookie): an attachment with a
 *    UTF-8 BOM, because Excel reads a BOM-less CSV as the ANSI code page and
 *    turns every Cyrillic and Uzbek name into mojibake;
 *  - Google Sheets' `IMPORTDATA` (no cookie, `?key=GRANTFEST_EXPORT_KEY`):
 *    inline and without the BOM, which Sheets would otherwise keep as a stray
 *    character at the front of the first header.
 *
 * When a key is present it alone decides: a wrong key is a 401 even in a
 * logged-in browser, so an admin checking the IMPORTDATA URL in their own tab
 * sees exactly what Google will.
 */
export async function GET(req: Request): Promise<Response> {
  const key = new URL(req.url).searchParams.get('key');
  const viaKey = key !== null;
  const allowed = viaKey ? exportKeyMatches(key) : requireAdmin(req).ok;
  if (!allowed) return json({ ok: false, error: 'unauthorized' }, 401, { 'x-robots-tag': 'noindex' });

  const store = await getStore();
  const nowMs = Date.now();
  const csv = registrationsCsv(store.registrants(), (id) => store.txnsFor(id), nowMs);

  if (viaKey) {
    return new Response(csv, {
      headers: { ...HEADERS, 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'inline' },
    });
  }
  return new Response(`${BOM}${csv}`, {
    headers: {
      ...HEADERS,
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="grantfest-registrations-${tashkentDate(nowMs)}.csv"`,
    },
  });
}
