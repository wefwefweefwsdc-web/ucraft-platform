import { NextResponse } from "next/server";
import { formBySlug, formByCategory } from "@/forms";
import type { FormSpec } from "@/forms/types";
import { text } from "@/forms/types";
import { buildSchema, normalizeValues, type FormValues } from "@/forms/schema";
import {
  formatApplicationId,
  isApplicationId,
  mintApplicationId,
} from "@/lib/applicationId";
import { clientIp, rateLimit } from "@/lib/rateLimit";
import { appendRow, sheetsConfig } from "@/lib/sheets";
import { sendTelegram, telegramConfig } from "@/lib/telegram";
import { alignToHeader, buildSheetRow } from "@/lib/sheetRow";
import { buildTranscript } from "@/lib/transcript";
import { isReceiptRef } from "@/lib/receipt";
import { settlePendingReceipt } from "@/lib/pending";
import { camp, registrationClosed } from "@/config/camp";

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

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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

/** The browser-minted Payment ID, canonicalised — or null if it is not one. */
function suppliedId(values: FormValues): string | null {
  const raw = typeof values.paymentId === "string" ? values.paymentId : "";
  return isApplicationId(raw) ? formatApplicationId(raw) : null;
}

export async function POST(request: Request) {
  /* ── Closed ────────────────────────────────────────────────────────────── */

  /**
   * First, before the body is even read.
   *
   * Closing registration in the UI closes it for people who load a page after
   * we close it. It does nothing about the tabs that were already open — and on
   * this site those are not a rounding error: the Fully Funded form is a
   * forty-five minute job, applicants leave it open overnight, and the draft
   * autosave is designed to encourage exactly that. Every one of those tabs is
   * holding a fully armed submit button pointed at this function.
   *
   * So the gate lives here, ahead of the honeypot and the rate limiter, and it
   * answers before it has read a byte of the payload. 410 rather than 403: the
   * endpoint is not refusing *this* caller, it is telling every caller that the
   * thing they are addressing is over. The client turns it into a panel that
   * says so and offers to copy the answers out, because someone who spent an
   * evening on three essays deserves better than "try again".
   */
  if (registrationClosed) {
    return bad("closed", 410);
  }

  /* ── Body ──────────────────────────────────────────────────────────────── */

  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) return bad("payloadTooLarge", 413);

  let payload: Payload;
  try {
    payload = JSON.parse(raw) as Payload;
  } catch {
    return bad("malformed", 400);
  }

  const slug = typeof payload.slug === "string" ? payload.slug : "";
  const category = typeof payload.category === "string" ? payload.category : "";
  const spec = formBySlug(slug) ?? formByCategory(category);
  if (!spec) return bad("unknownCategory", 400);

  const locale = typeof payload.locale === "string" ? payload.locale : "en";
  const values = (payload.values ?? {}) as FormValues;

  /* ── Bots ──────────────────────────────────────────────────────────────── */

  // The honeypot is off-screen and has no label a person ever sees. Anything
  // that fills it is scripted, and it is told the submission succeeded so the
  // author has no signal to iterate against.
  const honeypot =
    typeof values.website === "string" ? values.website.trim() : "";
  if (honeypot) {
    /**
     * A receipt reference is the one thing that overrides the honeypot.
     *
     * Nothing scripted has one: to hold a `RCP-` reference you must have pushed
     * a real file through `/api/receipt` and had it reach the operators' chat.
     * A submission carrying both is therefore not a bot — it is somebody whose
     * browser extension, autofill or password manager wrote into a hidden field
     * named `website`, and that used to be enough for us to answer 201, write
     * nothing anywhere, and let the client clear their draft. They would have
     * paid, seen a success page, and vanished, and there would be no record of
     * it in any log we keep.
     *
     * So this branch is now logged either way, and refuses to swallow anyone
     * who has paid.
     */
    const paid =
      typeof values.receipt === "string" && isReceiptRef(values.receipt);
    console.warn(
      `[apply] honeypot filled on ${spec.slug}${paid ? ` — but it carries receipt ${values.receipt}, letting it through` : " — dropped"}`,
    );
    if (!paid) {
      // Echoes the id it was given rather than minting a fresh one. A different
      // number coming back is a signal, and the point of this branch is to emit
      // none — a script that can tell it was filtered can iterate until it isn't.
      return NextResponse.json(
        {
          applicationId: suppliedId(values) ?? mintApplicationId(spec.idPrefix),
          ingest: "ok",
        },
        { status: 201 },
      );
    }
  }

  /* ── Rate limit ────────────────────────────────────────────────────────── */

  const ip = clientIp(request.headers);
  const limit = rateLimit(ip);
  if (!limit.ok) {
    return NextResponse.json(
      { error: "rateLimited" },
      {
        status: 429,
        headers: { "Retry-After": String(limit.retryAfterSeconds) },
      },
    );
  }

  /* ── Validation ────────────────────────────────────────────────────────── */

  const parsed = buildSchema(spec).safeParse(values);
  if (!parsed.success) {
    const fields = [
      ...new Set(parsed.error.issues.map((i) => String(i.path[0] ?? ""))),
    ].filter(Boolean);

    // Logged, because the response says which fields failed and nothing else
    // does. On 7 August an applicant pressed submit twenty-two times against a
    // rejection whose only trace was `400 72` in the nginx access log, and
    // working out what those 72 bytes had been took longer than the fix.
    console.warn(`[apply] rejected ${spec.slug}: ${fields.join(", ")}`);

    /**
     * A field the payload has no key for at all — not blank, absent — was not
     * in the bundle that built it.
     *
     * Every form this site serves posts a key for every question, filled or
     * empty, because the defaults are derived from the same spec as the schema.
     * So an absent key means the page was loaded before a deploy that added the
     * question, and the browser is still validating against a form that no
     * longer exists. That applicant is not going to fix this by trying again:
     * their copy of the form has no such field to fix. The one thing that works
     * is reloading, and it is safe, because the draft is on their machine.
     *
     * This is what stranded two Fully Funded applicants on 7 August, when the
     * payment step went live under tabs that had been open for half an hour.
     */
    const keys = new Set(
      values && typeof values === "object" ? Object.keys(values) : [],
    );
    const absent = fields.filter((f) => !keys.has(f));
    if (absent.length) {
      console.warn(
        `[apply] stale client — its form has no ${absent.join(", ")}`,
      );
      return bad("staleClient", 409, { fields });
    }

    return bad("validationFailed", 400, { fields });
  }

  const clean = normalizeValues(spec, parsed.data as FormValues);
  delete clean.website;

  /* ── The Payment ID is the Application ID ──────────────────────────────── */

  /**
   * Since 7 August 2026 the browser mints this, not the server.
   *
   * It has to: the applicant is shown the number and pays against it *before*
   * the form is submitted, so by the time this handler runs the money is
   * already in the account with that reference in its description. Minting a
   * second number here would leave a transfer quoting one id and a sheet row
   * carrying another, which is precisely the disconnect the id exists to
   * prevent.
   *
   * Trusting a client-supplied identifier is fine here and would not be
   * elsewhere. It is not a credential and grants nothing — it is a label on a
   * bank transfer. It is still checked for shape and for the right category
   * prefix, so a malformed or mismatched one falls back to a fresh mint rather
   * than writing nonsense into the column an operator searches on.
   */
  const supplied = suppliedId(values);
  const applicationId =
    supplied && supplied.startsWith(spec.idPrefix)
      ? supplied
      : mintApplicationId(spec.idPrefix);
  const submittedAt = new Date();

  const startedAt =
    typeof payload.startedAt === "number" ? payload.startedAt : null;
  const elapsed = startedAt ? Date.now() - startedAt : null;
  const notes =
    elapsed !== null && elapsed >= 0 && elapsed < SUSPICIOUSLY_FAST_MS
      ? `Submitted ${Math.round(elapsed / 1000)}s after opening the form — verify carefully.`
      : "";

  const row = buildSheetRow(spec, clean, {
    applicationId,
    locale,
    submittedAt,
    notes,
  });
  const sheets = sheetsConfig();
  const telegram = telegramConfig();

  // Local development with no credentials configured. Gated on NODE_ENV so a
  // production deploy with a broken environment fails loudly instead of
  // pretending to have stored an application it dropped.
  if (!sheets && !telegram) {
    if (process.env.NODE_ENV !== "production") {
      console.warn(
        `[apply] no sinks configured — ${applicationId} was not stored`,
      );
      return NextResponse.json(
        { applicationId, ingest: "dev" },
        { status: 201 },
      );
    }
    console.error("[apply] no sinks configured in production");
    return bad("storageUnavailable", 502);
  }

  let stored = false;
  let sheetsError: string | null = null;

  if (sheets) {
    try {
      // `alignToHeader` re-orders the row to the tab's live header, so a column
      // the admissions team adds by hand shifts nothing. See sheetRow.ts.
      await appendRow(sheets, row, alignToHeader);
      stored = true;
    } catch (error) {
      sheetsError = error instanceof Error ? error.message : "unknown error";
      console.error("[apply] sheets append failed", sheetsError);
    }
  }

  /* ── Telegram: routine ping, or the fallback sink ──────────────────────── */

  let notified = false;

  if (telegram) {
    notified = stored
      ? await sendTelegram(
          telegram,
          summary(spec, clean, applicationId, locale),
        )
      : await sendTelegram(
          telegram,
          `⚠️ NEEDS MANUAL ENTRY — ${applicationId}\n` +
            `Sheets rejected this application (${sheetsError ?? "not configured"}).\n` +
            `Copy it into the sheet by hand.\n\n` +
            buildTranscript(spec, clean, locale, { applicationId }),
          { tag: `⚠️ ${applicationId}` },
        );
  }

  if (!stored && !notified) {
    // Both sinks are down. Say so honestly; the client keeps every answer on
    // screen behind a retry and a "copy my answers" button.
    return bad("storageUnavailable", 502);
  }

  /* ── Close the loop on the receipt ─────────────────────────────────────── */

  // Done last, and only once the application is somewhere an operator will see
  // it. Disarming any earlier would mean a submission that failed both sinks
  // had also cancelled the alarm that would have caught it.
  const receiptRef = typeof clean.receipt === "string" ? clean.receipt : "";
  if (receiptRef) {
    if (settlePendingReceipt(receiptRef) === "unknown" && telegram) {
      // The reference is well-formed but no upload here ever armed it. Either
      // the process restarted since, or the client failed open because it could
      // not confirm delivery — in which case the document never arrived and the
      // operator has nothing to verify against. Worth one message; it is the
      // difference between "verify this" and "ask them to send it again".
      console.warn(
        `[apply] ${applicationId} quotes ${receiptRef}, which no upload armed`,
      );
      void sendTelegram(
        telegram,
        [
          `📄 Receipt not received — ${applicationId}`,
          "",
          `The application quotes ${receiptRef}, but no document reached this chat under that reference.`,
          "The upload was cut off partway. Ask them to send the payment confirmation directly.",
        ].join("\n"),
      );
    }
  }

  return NextResponse.json(
    { applicationId, ingest: stored ? "sheet" : "manual" },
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
  const get = (id: string) =>
    typeof values[id] === "string" ? (values[id] as string) : "—";
  const feeText = (s: FormSpec) =>
    s.applicationFeeUsd
      ? `USD ${s.applicationFeeUsd}`
      : `${camp.applicationFeeUzs.toLocaleString("en-US")} UZS`;

  return [
    `🆕 ${applicationId}`,
    `${text(spec.name, "en")} · ${locale.toUpperCase()}`,
    "",
    `${get("fullName")}, age ${get("age")}`,
    `${get("region")}`,
    `${get("phone")} · ${get("telegram")}`,
    get("email"),
    "",
    // Self-Funded owes USD 130 and everyone else 70,000 UZS. The operator reads
    // this line to know what to look for on the statement, so it quotes the
    // figure rather than the flag.
    //
    // The "or on the receipt" half is not padding. Since the card was added on
    // 7 August 2026 a payment can legitimately arrive with no description at
    // all — several Uzbek apps offer no such field for card-to-card, and the
    // applicant is told in three languages to pay anyway. An operator who reads
    // an unqualified "with UCF-XXXXXX in the description" and cannot find it on
    // the statement will conclude the applicant did not pay.
    //
    // And since 18 August 2026 the fee can fall due *after* submitting, for
    // Self-Funded only. That row arrives with no receipt and never will have
    // one until somebody asks, so the line has to say "chase this" rather than
    // "watch the statement" — otherwise it reads identically to a payment that
    // is merely in flight, and nobody picks up the phone.
    spec.hasApplicationFee
      ? spec.feeTiming === "afterSubmit"
        ? `Not paid yet — ${feeText(spec)} falls due after submitting for this category. Ask them to pay quoting ${applicationId} and to send the receipt to @${camp.telegram}.`
        : `Awaiting ${feeText(spec)} with ${applicationId} in the description — or on the receipt, if their app had no description field.`
      : "No application fee for this category.",
  ].join("\n");
}
