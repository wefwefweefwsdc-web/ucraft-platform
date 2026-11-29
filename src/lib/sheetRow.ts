import type { FormSpec } from "@/forms/types";
import { allFields } from "@/forms/types";

/**
 * One fixed row shape for all three categories.
 *
 * Three sheets would mean three Lookup tabs and three places to forget to look
 * during a verification call, so the columns are the union of the three forms
 * and a category that does not ask a question simply leaves its cell empty.
 *
 * There is no IPHash, UserAgent or RequestID column, and there will not be one.
 * A third of these applicants are minors; under Uzbek law ZRU-547 we collect
 * what the camp actually needs to run and nothing else. Diagnostics do not
 * qualify.
 */
export const SHEET_COLUMNS = [
  "Timestamp",
  "ApplicationID",
  "Category",
  "FullName",
  "DOB",
  "Age",
  "Gender",
  "Region",
  "Nationality",
  "Phone",
  "Telegram",
  "Email",
  "Institution",
  "Grade",
  "EnglishLevel",
  "ExamName",
  "ExamScore",
  "Experiences",
  "Essay1",
  "Essay2",
  "Essay3",
  "Short1",
  "Short2",
  "Short3",
  "Short4",
  "FundingFallback",
  "Transport",
  "Dietary",
  "EmergencyName",
  "EmergencyRelation",
  "EmergencyPhone",
  "MediaConsent",
  "GuardianName",
  "GuardianRelation",
  "GuardianPhone",
  "ConsentsAll",
  "SignatureName",
  "Locale",
  "PaymentStatus",
  "VerifiedBy",
  "Notes",
  /**
   * The reference on the receipt this applicant uploaded, and the caption above
   * the same file in the operators' Telegram chat. Added 7 August 2026 with the
   * pay-before-submit flow — it is how a row is matched to the document that
   * proves the row was paid for.
   *
   * Last, not next to PaymentStatus where it reads better. There are already
   * rows in this sheet; `insertDataOption=INSERT_ROWS` writes by position, so a
   * column inserted in the middle would put every later value one cell to the
   * right of the header it belongs under — for new rows only, which is the worst
   * version of that bug because the sheet still looks right until you scroll.
   */
  "ReceiptRef",
] as const;

/**
 * Re-order a row to match the header the sheet actually has.
 *
 * This exists because the hazard described above stopped being hypothetical. On
 * 7 August 2026 somebody added a "No" column at B through the Sheets UI. That
 * shifts the existing rows and the header one cell right together, so the sheet
 * still looked correct — but the API kept appending positionally from column A,
 * and the two applications that arrived next landed one cell left of their
 * headings, with PaymentStatus reading as Locale. Nothing warned anybody; the
 * rows were found by inspection.
 *
 * So position is no longer the contract. The header is. Operators own that
 * spreadsheet and will keep rearranging it — that is what a spreadsheet is for —
 * and a column they add is now inert rather than destructive: we write a blank
 * into it and place every value we know about under its own name.
 *
 * Returns `null` when the header is not worth trusting, which hands the decision
 * back to the caller rather than guessing. A malformed or partially-read header
 * would scatter forty values across three columns, and that is far worse than
 * the positional write it replaces.
 */
export function alignToHeader(
  header: readonly string[],
  row: readonly string[],
): string[] | null {
  const value = new Map<string, string>();
  SHEET_COLUMNS.forEach((name, i) => value.set(name, row[i] ?? ""));

  const names = header.map((cell) => String(cell ?? "").trim());

  /*
   * The sanity gate. A truncated or empty response from the values API is
   * indistinguishable from a header somebody genuinely emptied, and both would
   * send this function appending the entire row past the end of the sheet. The
   * three anchors are the columns that have existed since the first row was
   * written; the count allows for a few columns we have added in code but not
   * yet in the sheet, which is the normal state between a deploy and a
   * `setup:sheet` run.
   */
  const known = new Set(names.filter((n) => value.has(n)));
  const anchored = ["Timestamp", "ApplicationID", "Category"].every((n) =>
    known.has(n),
  );
  if (!anchored || known.size < SHEET_COLUMNS.length - 4) return null;

  const placed = new Set<string>();
  const out = names.map((name) => {
    // Unknown headings — the operators' own columns — are left alone, and a
    // repeated heading is filled once. Writing the same value twice would put a
    // second copy of somebody's essay in a column nobody is reading.
    if (!value.has(name) || placed.has(name)) return "";
    placed.add(name);
    return value.get(name) as string;
  });

  /*
   * Anything we know about that the sheet has no heading for goes just past the
   * end of the header, in column order. That is exactly where `setup:sheet`
   * will write the heading, so the values are already in the right place when
   * it runs — and until it does, the data is in the sheet rather than dropped.
   */
  for (const name of SHEET_COLUMNS) {
    if (!placed.has(name)) out.push(value.get(name) as string);
  }

  return out;
}

const CATEGORY_LABEL: Record<string, string> = {
  fully: "Fully Funded",
  partially: "Partially Funded",
  self: "Self-Funded",
};

/**
 * `2026-08-04 23:15:12`, Asia/Tashkent.
 *
 * The `sv-SE` locale is the shortest route to an ISO-shaped, sortable string
 * from `Intl`. The team reads this during a phone call, so it is local time —
 * not UTC, which would be five hours off every conversation.
 */
export function tashkentTimestamp(at: Date): string {
  const parts = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Tashkent",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(at);
  return parts.replace(",", "");
}

function str(values: Record<string, unknown>, id: string): string {
  const value = values[id];
  return typeof value === "string" ? value.trim() : "";
}

/**
 * `10/10` — how many of this form's declarations were confirmed.
 *
 * Counted over the clauses this particular applicant was actually shown, so an
 * adult reads 10/10 and a sixteen-year-old reads 11/11. A fixed denominator
 * would make every adult's row look like it was missing a consent.
 */
function consentTally(spec: FormSpec, values: Record<string, unknown>): string {
  const shown = allFields(spec).filter(
    (f) => f.kind === "consent" && (!f.showIf || f.showIf(values)),
  );
  const ticked = shown.filter((f) => values[f.id] === true).length;
  return `${ticked}/${shown.length}`;
}

export function buildSheetRow(
  spec: FormSpec,
  values: Record<string, unknown>,
  meta: {
    applicationId: string;
    locale: string;
    submittedAt: Date;
    notes?: string;
  },
): string[] {
  const v = (id: string) => str(values, id);

  return [
    tashkentTimestamp(meta.submittedAt),
    meta.applicationId,
    CATEGORY_LABEL[spec.category] ?? spec.category,
    v("fullName"),
    v("dob"),
    v("age"),
    v("gender"),
    v("region"),
    v("nationality"),
    v("phone"),
    v("telegram"),
    v("email"),
    v("institution"),
    v("grade"),
    v("englishLevel"),
    v("examTaken"),
    v("examScore"),
    v("experiences"),
    v("essay1"),
    v("essay2"),
    v("essay3"),
    v("short1"),
    v("short2"),
    v("short3"),
    v("short4"),
    v("fundingFallback"),
    v("transport"),
    v("dietary"),
    v("emergencyName"),
    v("emergencyRelation"),
    v("emergencyPhone"),
    v("mediaConsent"),
    v("guardianName"),
    v("guardianRelation"),
    v("guardianPhone"),
    consentTally(spec, values),
    v("signature"),
    meta.locale,
    paymentStatus(spec, values),
    "",
    meta.notes ?? "",
    v("receipt"),
  ];
}

/**
 * What the operator sees before they have opened the receipt.
 *
 * Not a claim that the money arrived — we have no API into the bank account and
 * nobody here has looked at the statement. It states exactly what this server
 * knows: a file came in against this application and is sitting in the Telegram
 * chat under the reference in `ReceiptRef`. The operator overwrites this cell
 * with `Paid` once they have matched it to the statement, which is the same
 * two-state workflow the column had before, just starting one step further on.
 *
 * Since 18 August 2026 there is a third state, and it is the one that costs
 * money if it is wrong. A Self-Funded row arrives with no receipt because none
 * was ever asked for — the fee falls due after submitting now — and a bare
 * `Unpaid` there is indistinguishable from a Fully Funded applicant who somehow
 * slipped past the upload gate. The first needs a phone call asking for the
 * fee; the second needs a phone call asking what went wrong. Say which.
 */
function paymentStatus(
  spec: FormSpec,
  values: Record<string, unknown>,
): string {
  if (!spec.hasApplicationFee) return "No fee";
  if (spec.feeTiming === "afterSubmit")
    return "Unpaid — fee due after submitting";
  return str(values, "receipt") ? "Receipt uploaded — verify" : "Unpaid";
}
