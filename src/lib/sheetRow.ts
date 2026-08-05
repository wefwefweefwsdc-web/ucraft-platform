import type { FormSpec } from '@/forms/types';
import { allFields } from '@/forms/types';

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
  'Timestamp',
  'ApplicationID',
  'Category',
  'FullName',
  'DOB',
  'Age',
  'Gender',
  'Region',
  'Nationality',
  'Phone',
  'Telegram',
  'Email',
  'Institution',
  'Grade',
  'EnglishLevel',
  'ExamName',
  'ExamScore',
  'Experiences',
  'Essay1',
  'Essay2',
  'Essay3',
  'Short1',
  'Short2',
  'Short3',
  'Short4',
  'FundingFallback',
  'Transport',
  'Dietary',
  'EmergencyName',
  'EmergencyRelation',
  'EmergencyPhone',
  'MediaConsent',
  'GuardianName',
  'GuardianRelation',
  'GuardianPhone',
  'ConsentsAll',
  'SignatureName',
  'Locale',
  'PaymentStatus',
  'VerifiedBy',
  'Notes',
] as const;

const CATEGORY_LABEL: Record<string, string> = {
  fully: 'Fully Funded',
  partially: 'Partially Funded',
  self: 'Self-Funded',
};

/**
 * `2026-08-04 23:15:12`, Asia/Tashkent.
 *
 * The `sv-SE` locale is the shortest route to an ISO-shaped, sortable string
 * from `Intl`. The team reads this during a phone call, so it is local time —
 * not UTC, which would be five hours off every conversation.
 */
export function tashkentTimestamp(at: Date): string {
  const parts = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Tashkent',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(at);
  return parts.replace(',', '');
}

function str(values: Record<string, unknown>, id: string): string {
  const value = values[id];
  return typeof value === 'string' ? value.trim() : '';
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
    (f) => f.kind === 'consent' && (!f.showIf || f.showIf(values)),
  );
  const ticked = shown.filter((f) => values[f.id] === true).length;
  return `${ticked}/${shown.length}`;
}

export function buildSheetRow(
  spec: FormSpec,
  values: Record<string, unknown>,
  meta: { applicationId: string; locale: string; submittedAt: Date; notes?: string },
): string[] {
  const v = (id: string) => str(values, id);

  return [
    tashkentTimestamp(meta.submittedAt),
    meta.applicationId,
    CATEGORY_LABEL[spec.category] ?? spec.category,
    v('fullName'),
    v('dob'),
    v('age'),
    v('gender'),
    v('region'),
    v('nationality'),
    v('phone'),
    v('telegram'),
    v('email'),
    v('institution'),
    v('grade'),
    v('englishLevel'),
    v('examTaken'),
    v('examScore'),
    v('experiences'),
    v('essay1'),
    v('essay2'),
    v('essay3'),
    v('short1'),
    v('short2'),
    v('short3'),
    v('short4'),
    v('fundingFallback'),
    v('transport'),
    v('dietary'),
    v('emergencyName'),
    v('emergencyRelation'),
    v('emergencyPhone'),
    v('mediaConsent'),
    v('guardianName'),
    v('guardianRelation'),
    v('guardianPhone'),
    consentTally(spec, values),
    v('signature'),
    meta.locale,
    // Filled in by the team, not by us. The applicant's payment lands in a bank
    // app we have no API into; a human ticks this off after the call.
    'Unpaid',
    '',
    meta.notes ?? '',
  ];
}
