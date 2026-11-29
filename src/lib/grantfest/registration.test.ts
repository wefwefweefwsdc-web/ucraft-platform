import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { FULL_NAME_MAX, registrationErrors, registrationSchema } from './registrationSchema';
import { createRegistrant, paidRegistrationFor } from './registrations';
import { GrantFestStore } from './store';

const valid = { fullName: 'Aziza Karimova', telegram: '@aziza_k', age: '17' };

function errorsFor(input: Record<string, unknown>) {
  const parsed = registrationSchema.safeParse(input);
  if (parsed.success) return {};
  return registrationErrors(parsed.error);
}

describe('registrationSchema', () => {
  it('normalises a valid registration', () => {
    const parsed = registrationSchema.parse({
      fullName: '  Aziza   Karimova ',
      telegram: 'https://t.me/Aziza_K',
      age: ' 17 ',
    });
    expect(parsed).toEqual({ fullName: 'Aziza Karimova', telegram: 'Aziza_K', age: 17 });
  });

  it.each([
    'Oʻgʻiloy Qodirova',
    "G'ayrat O'ktamov",
    'Gʼayrat O‘ktamov',
    'Анна Петрова',
    'Jean-Luc Picard',
    'Mary-Jane O’Neil',
    'Abdulaziz Kenjaev Jr.',
  ])('accepts the name %j', (fullName) => {
    expect(errorsFor({ ...valid, fullName })).toEqual({});
  });

  it.each([
    [{ ...valid, fullName: '' }, { fullName: 'name_required' }],
    [{ ...valid, fullName: '   ' }, { fullName: 'name_required' }],
    [{ telegram: '@aziza_k', age: '17' }, { fullName: 'name_required' }],
    [{ ...valid, fullName: 'Aziza' }, { fullName: 'name_full' }],
    [{ ...valid, fullName: 'Aziza 123' }, { fullName: 'name_invalid' }],
    [{ ...valid, fullName: '<script> alert' }, { fullName: 'name_invalid' }],
    [{ ...valid, fullName: `${'A'.repeat(FULL_NAME_MAX)} B` }, { fullName: 'name_too_long' }],
    [{ ...valid, telegram: '' }, { telegram: 'telegram_required' }],
    [{ fullName: 'Aziza Karimova', age: '17' }, { telegram: 'telegram_required' }],
    [{ ...valid, telegram: '@ab' }, { telegram: 'telegram_invalid' }],
    [{ ...valid, telegram: '+998901234567' }, { telegram: 'telegram_invalid' }],
    [{ ...valid, age: '' }, { age: 'age_required' }],
    [{ fullName: 'Aziza Karimova', telegram: '@aziza_k' }, { age: 'age_required' }],
    [{ ...valid, age: 'seventeen' }, { age: 'age_invalid' }],
    [{ ...valid, age: '17.5' }, { age: 'age_invalid' }],
    [{ ...valid, age: '-3' }, { age: 'age_invalid' }],
    [{ ...valid, age: '2008' }, { age: 'age_invalid' }],
    [{ ...valid, age: '9' }, { age: 'age_range' }],
    [{ ...valid, age: '120' }, { age: 'age_range' }],
    [{ ...valid, age: null }, { age: 'age_required' }],
    [{ ...valid, age: true }, { age: 'age_invalid' }],
    [{ ...valid, age: 17.5 }, { age: 'age_invalid' }],
    [{ ...valid, fullName: null }, { fullName: 'name_required' }],
    [{ ...valid, telegram: 42 }, { telegram: 'telegram_required' }],
  ])('reports %j as %j', (input, expected) => {
    expect(errorsFor(input)).toEqual(expected);
  });

  it('accepts a numeric age from a JSON body', () => {
    expect(registrationSchema.parse({ ...valid, age: 25 }).age).toBe(25);
  });

  it('reports one code per field when several are wrong', () => {
    expect(errorsFor({ fullName: 'A', telegram: 'x', age: 'x' })).toEqual({
      fullName: 'name_full',
      telegram: 'telegram_invalid',
      age: 'age_invalid',
    });
  });
});

describe('createRegistrant', () => {
  let dir: string;
  let store: GrantFestStore;
  const data = { fullName: 'Aziza Karimova', telegram: 'Aziza_K', age: 17 };

  beforeEach(async () => {
    dir = mkdtempSync(path.join(tmpdir(), 'gf-reg-'));
    store = new GrantFestStore(path.join(dir, 'grantfest.jsonl'));
    await store.ready();
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('creates an unpaid 49,000 UZS registration with a fresh id and token', async () => {
    const r = await store.write((w) => createRegistrant(w, data, { locale: 'uz' }));
    expect(r).toMatchObject({ ...data, locale: 'uz', amount: 49_000, status: 'unpaid', invites: [] });
    expect(r.test).toBeUndefined();
    expect(store.registrantByToken(r.token)?.id).toBe(r.id);
  });

  it('gives a second registration for the same handle its own token', async () => {
    const a = await store.write((w) => createRegistrant(w, data, { locale: 'en' }));
    const b = await store.write((w) => createRegistrant(w, data, { locale: 'en' }));
    expect(a.token).not.toBe(b.token);
    expect(a.id).not.toBe(b.id);
  });

  it('lets only a test registration set its own amount, within Click\'s limits', async () => {
    const t = await store.write((w) => createRegistrant(w, data, { locale: 'en', test: true, amount: 1_000 }));
    expect(t).toMatchObject({ amount: 1_000, test: true });
    await expect(
      store.write((w) => createRegistrant(w, data, { locale: 'en', test: true, amount: 999 })),
    ).rejects.toThrow();
    await expect(
      store.write((w) => createRegistrant(w, data, { locale: 'en', test: true, amount: 49_001 })),
    ).rejects.toThrow();
    await expect(
      store.write((w) => createRegistrant(w, data, { locale: 'en', amount: 1_000 })),
    ).rejects.toThrow(/only test/);
  });

  it('finds a paid, non-test registration for a handle, case-insensitively', async () => {
    const r = await store.write((w) => createRegistrant(w, data, { locale: 'en' }));
    expect(paidRegistrationFor(store, 'aziza_k')).toBeUndefined();

    await store.write((w) => {
      const t = createRegistrant(w, data, { locale: 'en', test: true, amount: 1_000 });
      w.putRegistrant({ ...t, status: 'paid' });
    });
    expect(paidRegistrationFor(store, 'aziza_k')).toBeUndefined();

    await store.write((w) => w.putRegistrant({ ...store.registrant(r.id)!, status: 'paid' }));
    expect(paidRegistrationFor(store, 'AZIZA_K')?.id).toBe(r.id);
  });
});
