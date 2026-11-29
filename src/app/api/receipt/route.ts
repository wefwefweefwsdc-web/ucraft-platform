import { NextResponse } from 'next/server';
import { clientIp, rateLimit } from '@/lib/rateLimit';
import { sendTelegramDocument, telegramConfig } from '@/lib/telegram';
import {
  MAX_RECEIPT_BYTES,
  isAcceptedReceipt,
  isReceiptRef,
  mintReceiptRef,
} from '@/lib/receipt';
import { armPendingReceipt } from '@/lib/pending';
import { formatApplicationId, isApplicationId, normalizeId } from '@/lib/applicationId';
import { FORM_LIST } from '@/forms';
import { registrationClosed } from '@/config/camp';

/**
 * Where a payment receipt goes, and the only place it ever exists.
 *
 * The bytes arrive, get handed to Telegram, and are dropped. Nothing is written
 * to disk, nothing reaches the sheet, nothing comes back to the browser except a
 * short reference string. That is not an optimisation — it is the reason this
 * endpoint is defensible at all. Applicants here are fifteen to twenty-five and
 * the file is a bank document; the safest store for it is no store, and the
 * privacy notice can then say so without qualification.
 *
 * It is deliberately separate from `/api/apply`. Uploading happens *before* the
 * application exists, so there is nothing to attach a file to yet; and a 4 MB
 * multipart body has completely different limits, timeouts and proxy settings
 * from a 96 KB JSON one. Folding them together would mean raising nginx's body
 * cap on the endpoint that carries the essays, for no reason.
 *
 * The response is an opaque token rather than anything derived from the file.
 * The form stores that string, the submit body carries it, and the operator
 * matches it against the caption above the document in their chat. A token means
 * the receipt survives a failed submit — the applicant retries and does not have
 * to find and upload the screenshot a second time.
 *
 * The token now arrives with the upload instead of being invented here. This
 * endpoint used to mint it and hand it back in the reply, which meant the only
 * copy of it in the world spent a moment inside an HTTP response body — and on
 * 13 August 2026 three applicants lost that moment. Their documents reached the
 * operators; the reply did not reach them; their form stayed locked and they
 * never reached the sheet. Echoing a reference the handset already holds makes a
 * lost reply cost nothing.
 */

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Its own bucket, and a smaller one than /api/apply's.
 *
 * A person uploads a receipt once, twice if the first shot was blurry. Ten in an
 * hour from one address is either a lab where several applicants are paying
 * together — which fits — or a script, which does not get an eleventh. This
 * counter is separate from the submission counter so that a burst of uploads
 * cannot consume the budget an applicant needs to actually send their form.
 */
const RECEIPT_MAX_PER_HOUR = 10;

/**
 * The multipart envelope, boundaries and the other small fields on top of the
 * file itself. Kept just above MAX_RECEIPT_BYTES so a file at exactly the limit
 * is not rejected by its own packaging, and well under nginx's cap for this
 * location.
 */
const MAX_BODY_BYTES = MAX_RECEIPT_BYTES + 64 * 1024;

function bad(error: string, status: number, extra?: Record<string, unknown>) {
  return NextResponse.json({ error, ...extra }, { status });
}

export async function POST(request: Request) {
  /**
   * Shut along with the forms, and for a reason beyond tidiness.
   *
   * The only caller of this endpoint is the payment step inside the Fully and
   * Partially Funded forms, and a receipt exists to unlock a submit button. With
   * /api/apply answering 410 there is no button left to unlock, so an upload
   * that succeeded here would take a bank document off a sixteen-year-old's
   * phone, relay it to the operators' chat, and buy them nothing.
   *
   * Left open it is also the one unauthenticated endpoint on this site that
   * accepts a file, and it would be sitting there with no legitimate traffic to
   * hide a scraper in. Closing it removes both problems with one line.
   */
  if (registrationClosed) {
    return bad('closed', 410);
  }
  /* ── Rate limit ────────────────────────────────────────────────────────── */

  // Checked before the body is read. Reading a rejected 4 MB upload into memory
  // first would make the limiter a way to spend our RAM rather than save it.
  const ip = clientIp(request.headers);
  const limit = rateLimit(`receipt:${ip}`, { max: RECEIPT_MAX_PER_HOUR });
  if (!limit.ok) {
    return NextResponse.json(
      { error: 'rateLimited' },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfterSeconds) } },
    );
  }

  // Advisory — a lying or absent Content-Length is caught by the real byte count
  // below — but when it is present and honest it saves streaming the whole file.
  const declared = Number(request.headers.get('content-length') ?? 0);
  if (declared > MAX_BODY_BYTES) return bad('tooLarge', 413);

  /* ── Body ──────────────────────────────────────────────────────────────── */

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    // Also where a connection cut mid-upload lands. The client says "upload
    // failed, try again", which is the truthful reading of both cases.
    return bad('malformed', 400);
  }

  const file = form.get('file');
  if (!(file instanceof File)) return bad('noFile', 400);
  if (file.size === 0) return bad('emptyFile', 400);
  if (file.size > MAX_RECEIPT_BYTES) return bad('tooLarge', 413);

  const filename = sanitizeFilename(file.name);
  if (!isAcceptedReceipt(file.type, filename)) return bad('unsupportedType', 415);

  /* ── Attribution ───────────────────────────────────────────────────────── */

  // A receipt whose application never arrives is the failure mode this whole
  // flow creates: the applicant has genuinely paid, and if the caption does not
  // carry enough to find them, their money is in the account and their name is
  // nowhere. Payment ID and phone are both echoed for that reason — either one
  // alone is enough to place a transfer, and the applicant may mistype one.
  const paymentIdRaw = str(form.get('paymentId')).slice(0, 40);
  const phone = str(form.get('phone')).slice(0, 32);
  const fullName = str(form.get('fullName')).slice(0, 120);
  const locale = str(form.get('locale')).slice(0, 5) || 'en';

  /**
   * The client's reference, shape-checked and echoed.
   *
   * Shape-checked rather than trusted: this string is about to be printed in the
   * operators' chat and later matched against a sheet column, so it has to look
   * like `RCP-XXXX` and nothing else. Minting a replacement when it does not is
   * the old behaviour, kept for anything that posts here without one — an older
   * tab mid-application when this deploys, most immediately.
   */
  const suppliedRef = str(form.get('receiptRef')).toUpperCase();
  const receiptRef = isReceiptRef(suppliedRef) ? suppliedRef : mintReceiptRef();

  /**
   * Which category this is, read off the Payment ID rather than posted.
   *
   * The operator about to check this against the bank statement needs to know
   * whether they are looking for USD 130 or 70,000 UZS, and the prefix already
   * says: UCS, UCF, UCP. Deriving it here rather than accepting a `category`
   * field means the caption cannot disagree with the ID printed two lines above
   * it — a mismatch that would send somebody hunting for the wrong amount.
   */
  const category = categoryFromId(paymentIdRaw);

  // Not fatal. A missing or malformed id makes the receipt harder to match, but
  // refusing the upload would leave someone who has already paid with no way to
  // tell us — which is worse than an awkward caption.
  const idLine = isApplicationId(paymentIdRaw)
    ? formatApplicationId(paymentIdRaw)
    : paymentIdRaw
      ? `${paymentIdRaw} (malformed — verify by hand)`
      : 'NO PAYMENT ID SUPPLIED';

  /* ── Relay ─────────────────────────────────────────────────────────────── */

  const telegram = telegramConfig();
  if (!telegram) {
    if (process.env.NODE_ENV !== 'production') {
      // Local development with no bot configured. The form must still be
      // testable end to end, so the upload "succeeds" and says so in the log.
      console.warn(
        `[receipt] no telegram configured — ${receiptRef} (${filename}, ${file.size} bytes) was discarded`,
      );
      return NextResponse.json({ receiptRef, relay: 'dev' }, { status: 201 });
    }
    console.error('[receipt] no telegram configured in production');
    return bad('relayUnavailable', 502);
  }

  const bytes = await file.arrayBuffer();

  const delivered = await sendTelegramDocument(telegram, {
    filename,
    contentType: file.type || 'application/octet-stream',
    bytes,
    caption: [
      `🧾 ${receiptRef}`,
      `Payment ID: ${idLine}`,
      fullName || phone ? [fullName, phone].filter(Boolean).join(' · ') : 'name/phone not yet entered',
      category ? `${category} · ${locale.toUpperCase()}` : locale.toUpperCase(),
      '',
      // The operator needs to know this is not an application. It is a payment
      // waiting for one, and if the form never arrives it still has to be
      // chased.
      'Receipt uploaded. The application follows in a moment — if it does not, this person has paid and not submitted.',
    ].join('\n'),
  });

  if (!delivered) {
    // Nothing was stored anywhere, so there is no half-state to explain. The
    // client keeps the file selected and offers a retry.
    return bad('relayFailed', 502);
  }

  // From here on somebody has demonstrably paid. If their application does not
  // follow within the grace period the operators are told, whether or not this
  // response ever reaches the browser — which is the whole point, because that
  // response is exactly what went missing.
  armPendingReceipt({
    ref: receiptRef,
    paymentId: idLine,
    fullName,
    phone,
    category,
    locale,
  });

  console.info(`[receipt] ${receiptRef} relayed — ${idLine} · ${phone || 'no phone'}`);

  return NextResponse.json({ receiptRef, relay: 'telegram' }, { status: 201 });
}

function str(value: FormDataEntryValue | null): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** `UCS-4K7M2Q` → "Self-Funded", in English — this caption is for operators. */
function categoryFromId(rawId: string): string {
  const id = normalizeId(rawId);
  const spec = FORM_LIST.find((f) => id.startsWith(f.idPrefix));
  return spec ? spec.name.en : '';
}

/**
 * The filename is attacker-controlled and is about to be rendered in a chat
 * message and offered as a download by whoever opens it. Path separators come
 * out, and so do control characters and the bidirectional overrides — the last
 * of those is the trick where an override placed before "fdp.exe" makes the
 * name display as though it ended in .pdf.
 *
 * Written as a loop over code points rather than a character-class regex on
 * purpose: a regex for this needs literal control characters in the source,
 * which do not survive being copied, diffed or edited by anything along the way.
 */
function sanitizeFilename(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? '';

  let clean = '';
  for (const ch of base) {
    const code = ch.codePointAt(0) ?? 0;
    const isControl = code < 0x20 || code === 0x7f;
    const isBidi =
      (code >= 0x200e && code <= 0x200f) ||
      (code >= 0x202a && code <= 0x202e) ||
      (code >= 0x2066 && code <= 0x2069);
    if (!isControl && !isBidi) clean += ch;
  }

  return clean.trim().slice(0, 100) || 'receipt';
}
