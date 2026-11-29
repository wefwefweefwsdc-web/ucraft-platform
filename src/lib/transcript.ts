import type { FormSpec, L, ValueField } from '@/forms/types';
import { text } from '@/forms/types';

/**
 * How the receipt reads in the parachute transcript.
 *
 * This transcript is for the case where both sinks are down and the applicant
 * pastes everything into Telegram by hand. The receipt is the one answer that
 * is already on the other end of that conversation — it was uploaded before the
 * submit button unlocked, so by the time anybody is copying a transcript the
 * file is sitting in the operators' chat. Printing the bare `RCP-4K7M` would
 * make an operator go looking for an attachment the applicant never sent;
 * saying where it is turns the token into an instruction.
 */
const RECEIPT_UPLOADED: L = {
  en: 'Uploaded to the admissions chat — reference',
  uz: "Qabul chatiga yuklangan — havola",
  ru: 'Загружено в чат приёмной комиссии — ссылка',
};

/**
 * A plain-text copy of everything the applicant typed.
 *
 * This is the parachute. If both the sheet and the Telegram sink are down, the
 * form stays on screen and "Copy my answers" puts three essays on the clipboard
 * so they can be pasted to the support channel by hand. Forty-five minutes of
 * work must never depend on our uptime.
 */
export function buildTranscript(
  spec: FormSpec,
  values: Record<string, unknown>,
  locale: string,
  meta?: { applicationId?: string },
): string {
  const lines: string[] = [];

  lines.push('UCraft Bukhara Camp 2026');
  lines.push(`${text(spec.name, locale)} application`);
  if (meta?.applicationId) lines.push(`Application ID: ${meta.applicationId}`);
  lines.push('');

  for (const step of spec.steps) {
    const heading = text(step.sourceHeading, locale) || text(step.title, locale);
    const rendered: string[] = [];

    for (const field of step.fields) {
      if (field.kind === 'prose') continue;
      if (field.showIf && !field.showIf(values)) continue;

      const value = values[field.id];
      const printed = printValue(field, value, locale);
      if (printed === null) continue;

      const number = field.number !== undefined ? `${field.number}. ` : '';
      rendered.push(`${number}${text(field.label, locale)}\n   ${printed}`);
    }

    if (rendered.length === 0) continue;
    lines.push(`— ${heading} —`);
    lines.push('');
    lines.push(rendered.join('\n\n'));
    lines.push('');
  }

  return lines.join('\n').trim();
}

function printValue(field: ValueField, value: unknown, locale: string): string | null {
  if (field.kind === 'consent') return value === true ? 'Yes — agreed' : 'NOT AGREED';

  const raw = typeof value === 'string' ? value.trim() : '';
  if (!raw) return field.required ? '(blank)' : null;

  if (field.kind === 'receipt') return `${text(RECEIPT_UPLOADED, locale)} ${raw}`;

  if (field.kind === 'select' || field.kind === 'radio') {
    const option = field.options.find((o) => o.en === raw);
    return option ? text(option, locale) : raw;
  }
  return raw;
}
