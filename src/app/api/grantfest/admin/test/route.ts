import { grantFest } from '@/config/grantfest';
import type { Locale } from '@/i18n/routing';
import { requireAdmin } from '@/lib/grantfest/adminGuard';
import { json, readJson } from '@/lib/grantfest/http';
import { createRegistrant } from '@/lib/grantfest/registrations';
import { registrationErrors, registrationSchema } from '@/lib/grantfest/registrationSchema';
import { getStore } from '@/lib/grantfest/store';
import { statusUrl } from '@/lib/grantfest/urls';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * A local list rather than `locales` from '@/i18n/routing': that module builds
 * next-intl's navigation helpers at import, which a route handler has no use
 * for. `satisfies` keeps it exhaustive if a locale is ever added.
 */
const LOCALES = { en: true, uz: true, ru: true } satisfies Record<Locale, true>;

const isLocale = (value: unknown): value is Locale =>
  typeof value === 'string' && Object.hasOwn(LOCALES, value);

type AmountCode = 'amount_invalid' | 'amount_range';

/** A whole number of UZS, as a number or the digits a form field holds. */
function parseAmount(value: unknown): { ok: true; amount: number } | { ok: false; code: AmountCode } {
  const n =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && /^\s*\d{1,9}\s*$/.test(value)
        ? Number(value)
        : Number.NaN;
  if (!Number.isSafeInteger(n)) return { ok: false, code: 'amount_invalid' };
  if (n < grantFest.minTestAmountUzs || n > grantFest.priceUzs) return { ok: false, code: 'amount_range' };
  return { ok: true, amount: n };
}

/**
 * POST { fullName, telegram, age, amount, locale } → a TEST registration.
 *
 * Built by the same `createRegistrant` as a public one, so it exercises the
 * real Click flow end to end — for a reduced amount, past the deadline, and
 * flagged `test` so no count or revenue figure includes it. The answer carries
 * the status URL (the token) because opening that page is the whole point.
 */
export async function POST(req: Request): Promise<Response> {
  const auth = requireAdmin(req);
  if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);

  const body = await readJson(req, 2048);
  if (!body.ok) return json({ ok: false, error: 'bad_request' }, body.status);
  const input: Record<string, unknown> =
    body.value && typeof body.value === 'object' && !Array.isArray(body.value)
      ? (body.value as Record<string, unknown>)
      : {};

  const fields: Record<string, string> = {};
  const parsed = registrationSchema.safeParse({
    fullName: input.fullName,
    telegram: input.telegram,
    age: input.age,
  });
  if (!parsed.success) Object.assign(fields, registrationErrors(parsed.error));
  const amount = parseAmount(input.amount);
  if (!amount.ok) fields.amount = amount.code;
  const locale = input.locale === undefined ? 'en' : input.locale;
  if (!isLocale(locale)) fields.locale = 'locale_invalid';

  if (!parsed.success || !amount.ok || !isLocale(locale)) {
    return json({ ok: false, error: 'invalid', fields }, 400);
  }

  const store = await getStore();
  const r = await store.write((w) =>
    createRegistrant(w, parsed.data, { locale, test: true, amount: amount.amount }),
  );
  return json({ ok: true, id: r.id, statusUrl: statusUrl(r.locale, r.token) });
}
