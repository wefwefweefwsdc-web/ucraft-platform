import { vi } from 'vitest';

// Pinned open. Everything below documents how these endpoints answer while
// applications are being accepted, and none of it stops being true because the
// switch in camp.ts is currently off. The closed path has its own suite —
// src/app/api/closed.test.ts — which pins the same module the other way.
vi.mock('@/config/camp', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/config/camp')>()),
  registrationClosed: false,
}));

import { describe, expect, it } from 'vitest';
import { POST } from './route';
import { FORMS } from '@/forms';
import { allFields } from '@/forms/types';

/**
 * The two rejections that look identical in a log and are not the same event.
 *
 * On 7 August 2026 a Fully Funded applicant pressed submit twenty-two times in
 * ten minutes. Her browser had loaded the form before the payment step went
 * live, so it validated against a schema with no `paymentId` and no `receipt`,
 * passed itself, and posted. The server rejected it on exactly those two
 * fields — and her page could not point at either one, because neither exists
 * in the bundle she was running. She saw "some answers need fixing" with every
 * step ticked green and nothing highlighted, and there was no way out of that
 * screen by trying harder.
 *
 * The tell is that the keys were *absent*, not blank. A current form always
 * posts a key for every question it knows about, filled or empty, because the
 * defaults come from the same spec as the schema. So absence is proof the page
 * predates a deploy, and it is the one case where the honest instruction is
 * "reload" rather than "check your answers".
 *
 * These tests exist to keep those two cases distinguishable. If the empty-value
 * case ever starts returning 409, we tell applicants with a genuinely wrong
 * answer to reload the page forever; if the absent case returns 400, we are
 * back to the screen she was stuck on.
 */

let ipCounter = 0;

/** A fresh IP per request — the rate limiter is module-level and shared. */
function post(body: unknown) {
  ipCounter += 1;
  return POST(
    new Request('https://ucraft.uz/api/apply', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-forwarded-for': `203.0.113.${ipCounter % 250}`,
      },
      body: JSON.stringify(body),
    }),
  );
}

const spec = FORMS.fully;

/** Everything a complete Fully Funded application needs, and nothing else. */
function completeValues(): Record<string, unknown> {
  const values: Record<string, unknown> = {
    fullName: 'Aziza Karimova',
    dob: '2005-04-12',
    gender: 'Female',
    region: 'Bukhara Region',
    nationality: 'Uzbek',
    phone: '+998901234567',
    telegram: '@azizakarimova',
    email: 'aziza@example.com',
    institution: 'Bukhara State University',
    grade: 'Year 2',
    englishLevel: 'Intermediate',
    emergencyName: 'Karim Karimov',
    emergencyRelation: 'Father',
    emergencyPhone: '+998901112233',
    signature: 'Aziza Karimova',
    paymentId: 'UCF-4K7M2Q',
    receipt: 'RCP-8T3V',
  };

  // The essays, short answers and remaining choices are filled from the spec
  // rather than listed here, so adding a question to the form cannot quietly
  // turn these tests into a different test.
  for (const f of allFields(spec)) {
    if (f.id in values) continue;
    if (f.kind === 'consent') values[f.id] = true;
    else if (f.kind === 'radio' || f.kind === 'select') values[f.id] = f.options[0]?.en;
    else if (f.kind === 'textarea') values[f.id] = 'word '.repeat((f.minWords ?? 1) + 5).trim();
    else if (f.kind === 'text') values[f.id] = 'Answer';
  }
  delete values.age;
  return values;
}

async function submit(values: Record<string, unknown>) {
  const response = await post({ slug: spec.slug, locale: 'en', values });
  return { status: response.status, body: await response.json() };
}

describe('/api/apply tells a stale form apart from a wrong answer', () => {
  it('accepts a complete application', async () => {
    const { status } = await submit(completeValues());
    expect(status).toBe(201);
  });

  /**
   * The 7 August failure, reproduced: a payload from a bundle that never had a
   * payment step. Not empty strings — no keys at all.
   */
  it('answers 409 staleClient when the payment step is missing from the payload', async () => {
    const values = completeValues();
    delete values.paymentId;
    delete values.receipt;

    const { status, body } = await submit(values);

    expect(status).toBe(409);
    expect(body.error).toBe('staleClient');
    expect(body.fields).toEqual(expect.arrayContaining(['paymentId', 'receipt']));
  });

  /**
   * The same two fields, present and blank — which is what a *current* form
   * posts when the applicant has not paid yet. Reloading would achieve nothing
   * for them, so they must not be told to.
   */
  it('answers 400 validationFailed when the same fields are present but empty', async () => {
    const { status, body } = await submit({ ...completeValues(), paymentId: '', receipt: '' });

    expect(status).toBe(400);
    expect(body.error).toBe('validationFailed');
    expect(body.fields).toEqual(expect.arrayContaining(['paymentId', 'receipt']));
  });

  it('answers 400 for an answer that is merely wrong', async () => {
    const { status, body } = await submit({ ...completeValues(), email: 'not-an-email' });

    expect(status).toBe(400);
    expect(body.error).toBe('validationFailed');
    expect(body.fields).toEqual(['email']);
  });

  /**
   * A single absent key is enough. The deploy that stranded her added a whole
   * step, but the next one might add one question to an existing step, and that
   * strands an open tab just as completely.
   */
  it('treats one absent question as a stale form', async () => {
    const values = completeValues();
    delete values.emergencyPhone;

    const { status, body } = await submit(values);

    expect(status).toBe(409);
    expect(body.fields).toEqual(['emergencyPhone']);
  });

  /**
   * Consents are booleans, so an unticked box is `false` and a missing box is
   * `undefined` — and JSON.stringify drops neither, because `false` survives.
   * An applicant who simply did not tick must get 400.
   */
  it('does not call an unticked consent a stale form', async () => {
    // Not `guardianConsent` — it is showIf'd to under-18s and this applicant is
    // twenty-one, so leaving it unticked is correct rather than a rejection.
    const consent = allFields(spec).find((f) => f.kind === 'consent' && f.required && !f.showIf);
    expect(consent).toBeDefined();

    const { status, body } = await submit({ ...completeValues(), [consent!.id]: false });

    expect(status).toBe(400);
    expect(body.fields).toEqual([consent!.id]);
  });

  /**
   * The honeypot is a hidden field named `website`, and a browser extension or
   * a password manager can fill one as readily as a script can. Until 15 August
   * that was enough to be answered 201, written nowhere, and — because the
   * client trusts a 201 — have your draft cleared on the way to a success page.
   * Somebody who had already paid would have disappeared without trace.
   *
   * A `RCP-` reference is proof that is not what happened: you cannot hold one
   * without having pushed a real file through /api/receipt.
   */
  it('does not swallow a honeypot submission that carries a paid receipt', async () => {
    const { status, body } = await submit({ ...completeValues(), website: 'https://spam.example' });

    expect(status).toBe(201);
    // `dev` is this suite's "stored", the sinks being unconfigured under test.
    // The forged-success branch answers `ok` and writes nothing.
    expect(body.ingest).toBe('dev');
  });

  it('still swallows one with no receipt behind it', async () => {
    const values = completeValues();
    values.receipt = '';
    values.website = 'https://spam.example';

    const { status, body } = await submit(values);

    expect(status).toBe(201);
    expect(body.ingest).toBe('ok');
  });

  it('never echoes an answer back in the rejection, only field names', async () => {
    const { body } = await submit({
      ...completeValues(),
      email: 'aziza.karimova.private@example.com!!',
    });

    expect(JSON.stringify(body)).not.toContain('aziza.karimova.private');
  });
});
