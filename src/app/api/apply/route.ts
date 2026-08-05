import { NextResponse } from 'next/server';
import { formBySlug, formByCategory } from '@/forms';
import type { FormSpec } from '@/forms/types';
import { text } from '@/forms/types';
import { buildSchema, normalizeValues, type FormValues } from '@/forms/schema';
import { mintApplicationId } from '@/lib/applicationId';
import { clientIp, rateLimit } from '@/lib/rateLimit';
import { appendRow, sheetsConfig } from '@/lib/sheets';
import { sendTelegram, telegramConfig } from '@/lib/telegram';
import { buildSheetRow } from '@/lib/sheetRow';
import { buildTranscript } from '@/lib/transcript';
import { camp } from '@/config/camp';

/**
 * The one endpoint that must not lose an application.
 *
 * The ordering below is the whole design. The ID is minted *before* either sink
 * is attempted, so a Sheets outage cannot stop an applicant from receiving the
 * number they need to reference in a bank transfer. If Sheets fails, the entire
 * submission is dumped into Telegram flagged for manual entry and the applicant
 * still sees success — because from where they are standing, it was one. Only
 * when *both* sinks fail do we return an error, and the client is built so that
 * the form stays on screen with every answer intact when we do.
 */

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** ~64 KB of JSON is three long essays plus generous slack. */
const MAX_BODY_BYTES = 96_000;

/** Below this, a human did not read ten consent clauses. Flagged, never dropped. */
const SUSPICIOUSLY_FAST_MS = 8_000;

type Payload = {
  category?: unknown;
  slug?: unknown;
  locale?: unknown;
  startedAt?: unknown;
  values?: unknown;
};

function bad(error: string, status: number, extra?: Record<string, unknown>) {
  return NextResponse.json({ error, ...extra }, { status });
}

export async function POST(request: Request) {
  /* ── Body ──────────────────────────────────────────────────────────────── */

  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) return bad('payloadTooLarge', 413);

  let payload: Payload;
  try {
    payload = JSON.parse(raw) as Payload;
  } catch {
    return bad('malformed', 400);
  }

  const slug = typeof payload.slug === 'string' ? payload.slug : '';
  const category = typeof payload.category === 'string' ? payload.category : '';
  const spec = formBySlug(slug) ?? formByCategory(category);
  if (!spec) return bad('unknownCategory', 400);

  const locale = typeof payload.locale === 'string' ? payload.locale : 'en';
  const values = (payload.values ?? {}) as FormValues;

  /* ── Bots ──────────────────────────────────────────────────────────────── */

  // The honeypot is off-screen and has no label a person ever sees. Anything
  // that fills it is scripted, and it is told the submission succeeded so the
  // author has no signal to iterate against.
  const honeypot = typeof values.website === 'string' ? values.website.trim() : '';
  if (honeypot) {
    return NextResponse.json(
      { applicationId: mintApplicationId(spec.idPrefix), ingest: 'ok' },
      { status: 201 },
    );
  }

  /* ── Rate limit ────────────────────────────────────────────────────────── */

  const ip = clientIp(request.headers);
  const limit = rateLimit(ip);
  if (!limit.ok) {
    return NextResponse.json(
      { error: 'rateLimited' },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfterSeconds) } },
    );
  }

  /* ── Validation ────────────────────────────────────────────────────────── */

  const parsed = buildSchema(spec).safeParse(values);
  if (!parsed.success) {
    return bad('validationFailed', 400, {
      fields: [...new Set(parsed.error.issues.map((i) => String(i.path[0] ?? '')))].filter(Boolean),
    });
  }

  const clean = normalizeValues(spec, parsed.data as FormValues);
  delete clean.website;

  /* ── Mint first, persist second ────────────────────────────────────────── */

  const applicationId = mintApplicationId(spec.idPrefix);
  const submittedAt = new Date();

  const startedAt = typeof payload.startedAt === 'number' ? payload.startedAt : null;
  const elapsed = startedAt ? Date.now() - startedAt : null;
  const notes =
    elapsed !== null && elapsed >= 0 && elapsed < SUSPICIOUSLY_FAST_MS
      ? `Submitted ${Math.round(elapsed / 1000)}s after opening the form — verify carefully.`
      : '';

  const row = buildSheetRow(spec, clean, { applicationId, locale, submittedAt, notes });
  const sheets = sheetsConfig();
  const telegram = telegramConfig();

  // Local development with no credentials configured. Gated on NODE_ENV so a
  // production deploy with a broken environment fails loudly instead of
  // pretending to have stored an application it dropped.
  if (!sheets && !telegram) {
    if (process.env.NODE_ENV !== 'production') {
      console.warn(`[apply] no sinks configured — ${applicationId} was not stored`);
      return NextResponse.json({ applicationId, ingest: 'dev' }, { status: 201 });
    }
    console.error('[apply] no sinks configured in production');
    return bad('storageUnavailable', 502);
  }

  let stored = false;
  let sheetsError: string | null = null;

  if (sheets) {
    try {
      await appendRow(sheets, row);
      stored = true;
    } catch (error) {
      sheetsError = error instanceof Error ? error.message : 'unknown error';
      console.error('[apply] sheets append failed', sheetsError);
    }
  }

  /* ── Telegram: routine ping, or the fallback sink ──────────────────────── */

  let notified = false;

  if (telegram) {
    notified = stored
      ? await sendTelegram(telegram, summary(spec, clean, applicationId, locale))
      : await sendTelegram(
          telegram,
          `⚠️ NEEDS MANUAL ENTRY — ${applicationId}\n` +
            `Sheets rejected this application (${sheetsError ?? 'not configured'}).\n` +
            `Copy it into the sheet by hand.\n\n` +
            buildTranscript(spec, clean, locale, { applicationId }),
          { tag: `⚠️ ${applicationId}` },
        );
  }

  if (!stored && !notified) {
    // Both sinks are down. Say so honestly; the client keeps every answer on
    // screen behind a retry and a "copy my answers" button.
    return bad('storageUnavailable', 502);
  }

  return NextResponse.json(
    { applicationId, ingest: stored ? 'sheet' : 'manual' },
    { status: 201 },
  );
}

/** The routine ping. Short enough to read on a lock screen. */
function summary(
  spec: FormSpec,
  values: FormValues,
  applicationId: string,
  locale: string,
): string {
  const get = (id: string) => (typeof values[id] === 'string' ? (values[id] as string) : '—');
  return [
    `🆕 ${applicationId}`,
    `${text(spec.name, 'en')} · ${locale.toUpperCase()}`,
    '',
    `${get('fullName')}, age ${get('age')}`,
    `${get('region')}`,
    `${get('phone')} · ${get('telegram')}`,
    get('email'),
    '',
    spec.hasApplicationFee
      ? `Awaiting ${camp.applicationFeeUzs.toLocaleString('en-US')} UZS with ${applicationId} in the description.`
      : 'No application fee for this category.',
  ].join('\n');
}
