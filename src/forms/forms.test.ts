import { describe, expect, it } from 'vitest';
import { FORM_LIST, FORMS } from './index';
import type { L } from './types';
import { allFields, countConsents, countEssays } from './types';
import { buildSchema, normalizeValues } from './schema';
import { ageFromDob } from './shared';
import { camp } from '@/config/camp';

/**
 * These assertions exist because the application forms are legal documents.
 *
 * A consent clause silently dropped during a refactor is not a cosmetic bug —
 * it is an application collected without the confirmation the organiser needs
 * to have collected. The counts below are checked against the .docx files in
 * assets/source/ and must not be "fixed" by editing this file.
 */

/** Consents added by us, not present in the source documents. */
const ADDED_CONSENTS = ['guardianConsent'];

function sourceConsentCount(category: 'fully' | 'partially' | 'self') {
  return (
    countConsents(FORMS[category]) -
    allFields(FORMS[category]).filter((f) => ADDED_CONSENTS.includes(f.id)).length
  );
}

describe('form shape matches the source documents', () => {
  it('fully funded: 10 consent clauses, 3 essays', () => {
    expect(sourceConsentCount('fully')).toBe(10);
    expect(countEssays(FORMS.fully)).toBe(3);
  });

  it('partially funded: 9 consent clauses, 2 essays', () => {
    expect(sourceConsentCount('partially')).toBe(9);
    expect(countEssays(FORMS.partially)).toBe(2);
  });

  it('self funded: 9 consent clauses, 2 essays', () => {
    expect(sourceConsentCount('self')).toBe(9);
    expect(countEssays(FORMS.self)).toBe(2);
  });

  /**
   * Counted out of the .docx files themselves, not off the planning notes.
   *
   * Essays and consent clauses are unnumbered in all three documents, so these
   * are the numbered questions only. Fully Funded numbers 1–24 in the source and
   * renders 23: question 24 is the payment-confirmation upload, which this site
   * deliberately does not implement (see the fully.ts header).
   */
  it('renders every numbered question in the source documents', () => {
    const numbered = (category: 'fully' | 'partially' | 'self') =>
      allFields(FORMS[category])
        .map((f) => ('number' in f ? f.number : undefined))
        .filter((n): n is number => n !== undefined)
        .sort((a, b) => a - b);

    expect(numbered('fully')).toEqual(Array.from({ length: 23 }, (_, i) => i + 1));
    expect(numbered('partially')).toEqual(Array.from({ length: 21 }, (_, i) => i + 1));
    expect(numbered('self')).toEqual(Array.from({ length: 12 }, (_, i) => i + 1));
  });

  it('collects no uploads of any kind', () => {
    // Section X of the Fully and Partially documents asks applicants to upload a
    // payment screenshot. Payment is matched by Application ID and confirmed by
    // telephone instead; storing bank screenshots of minors is a liability with
    // no operational benefit. FieldSpec has no upload variant today, so this
    // guards the day someone adds one and reaches for it here.
    const ALLOWED_KINDS = [
      'text', 'textarea', 'date', 'age', 'select', 'radio',
      'phone', 'telegram', 'email', 'consent', 'signature', 'prose',
    ];
    for (const spec of FORM_LIST) {
      const kinds = [...new Set(allFields(spec).map((f) => f.kind))];
      expect(kinds.filter((k) => !ALLOWED_KINDS.includes(k)), spec.slug).toEqual([]);
    }
  });

  it('self funded omits nationality, grade and media consent', () => {
    const ids = allFields(FORMS.self).map((f) => f.id);
    expect(ids).not.toContain('nationality');
    expect(ids).not.toContain('grade');
    expect(ids).not.toContain('mediaConsent');
    expect(FORMS.self.hasApplicationFee).toBe(false);
  });

  it('the "three words" question carries no word range', () => {
    for (const category of ['fully', 'partially'] as const) {
      const field = allFields(FORMS[category]).find((f) => f.id === 'short1');
      expect(field?.kind).toBe('text');
      expect(field && 'minWords' in field ? field.minWords : undefined).toBeUndefined();
    }
  });

  // Asked for by the organising team on 6 August 2026: the Gender question is
  // Female / Male only. A third option, "Prefer not to say", was never in the
  // source .docx — the documents leave Gender as a blank line — and the team
  // wanted it out of all three categories.
  //
  // Asserted per form rather than against the shared GENDER_OPTIONS array,
  // because the point is what an applicant is offered. If one category ever
  // stops sharing that array, this still catches it.
  it('offers exactly Female and Male for gender, in all three categories', () => {
    for (const spec of FORM_LIST) {
      const gender = allFields(spec).find((f) => f.id === 'gender');
      expect(gender, spec.slug).toBeDefined();
      const options = gender && 'options' in gender ? gender.options : [];
      expect(options.map((o) => o.en), spec.slug).toEqual(['Female', 'Male']);
      for (const locale of ['en', 'uz', 'ru'] as const) {
        expect(options.map((o) => o[locale]).join(' '), `${spec.slug}/${locale}`).not.toMatch(
          /prefer|xohlamayman|Предпочитаю/i,
        );
      }
    }
  });

  it('field ids are unique within each form', () => {
    for (const spec of FORM_LIST) {
      const ids = allFields(spec).map((f) => f.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it('every form ends with a signature bound to the full name', () => {
    for (const spec of FORM_LIST) {
      const sig = allFields(spec).find((f) => f.kind === 'signature');
      expect(sig, spec.slug).toBeDefined();
      expect(sig && 'matches' in sig ? sig.matches : null).toBe('fullName');
    }
  });
});

describe('localisation coverage', () => {
  /**
   * Every localised literal in a spec, found by shape rather than by walking a
   * hand-written list of the places one can appear. New field kinds get covered
   * automatically; the alternative is a test that quietly stops checking the day
   * someone adds a property.
   */
  function localisedNodes(
    value: unknown,
    path = '',
    out: { path: string; node: L }[] = [],
  ): { path: string; node: L }[] {
    if (Array.isArray(value)) {
      value.forEach((item, i) => localisedNodes(item, `${path}[${i}]`, out));
    } else if (value !== null && typeof value === 'object') {
      const record = value as Record<string, unknown>;
      if (typeof record.en === 'string') {
        out.push({ path, node: record as L });
      } else {
        for (const [key, child] of Object.entries(record)) {
          if (typeof child === 'function') continue; // showIf predicates
          localisedNodes(child, path ? `${path}.${key}` : key, out);
        }
      }
    }
    return out;
  }

  for (const spec of FORM_LIST) {
    const nodes = localisedNodes(spec);

    it(`${spec.slug}: every question, option and clause exists in all three locales`, () => {
      expect(nodes.length).toBeGreaterThan(40);
      const missing = nodes
        .filter(({ node }) => !node.uz?.trim() || !node.ru?.trim())
        .map(({ path, node }) => `${path}: ${node.en.slice(0, 60)}`);
      // text() falls back to English rather than throwing, so an untranslated
      // consent clause would ship silently — an applicant ticking a box in a
      // language they were not reading it in.
      expect(missing).toEqual([]);
    });

    it(`${spec.slug}: no Russian string was left as the English original`, () => {
      // Latin-script Uzbek can coincide with English; Cyrillic cannot. An
      // identical `ru` means the field was copied and never translated.
      const untouched = nodes.filter(({ node }) => node.ru === node.en).map(({ path }) => path);
      expect(untouched).toEqual([]);
    });
  }
});

describe('validation', () => {
  const spec = FORMS.self;
  const schema = buildSchema(spec);

  function baseValues(overrides: Record<string, unknown> = {}) {
    const values: Record<string, unknown> = {
      fullName: 'Aziza Karimova',
      dob: '2005-04-12',
      gender: 'Female',
      region: 'Bukhara Region',
      phone: '+998901234567',
      telegram: '@azizakarimova',
      email: 'aziza@example.com',
      institution: 'Bukhara State University',
      englishLevel: 'Intermediate',
      essay1: 'word '.repeat(180),
      essay2: 'word '.repeat(180),
      emergencyName: 'Karim Karimov',
      emergencyRelation: 'Father',
      emergencyPhone: '+998901112233',
      signature: 'aziza  karimova',
    };
    // Guardian consent is deliberately left unticked: it only exists for minors,
    // and the under-18 test needs to observe the schema demanding it.
    for (const f of allFields(spec)) {
      if (f.kind === 'consent' && f.id !== 'guardianConsent') values[f.id] = true;
    }
    return { ...values, ...overrides };
  }

  it('accepts a complete application', () => {
    const result = schema.safeParse(baseValues());
    expect(result.success, JSON.stringify(result.error?.issues)).toBe(true);
  });

  it('rejects an essay one word under the minimum', () => {
    const result = schema.safeParse(baseValues({ essay1: 'word '.repeat(149) }));
    expect(result.success).toBe(false);
    expect(result.error?.issues.some((i) => i.message === 'wordsMin')).toBe(true);
  });

  it('rejects an essay one word over the maximum', () => {
    const result = schema.safeParse(baseValues({ essay1: 'word '.repeat(251) }));
    expect(result.success).toBe(false);
    expect(result.error?.issues.some((i) => i.message === 'wordsMax')).toBe(true);
  });

  it('rejects an unticked consent', () => {
    const result = schema.safeParse(baseValues({ consentVoluntary: false }));
    expect(result.success).toBe(false);
    expect(result.error?.issues.some((i) => i.message === 'requiredConsent')).toBe(true);
  });

  it('rejects a signature that is not the applicant name', () => {
    const result = schema.safeParse(baseValues({ signature: 'A. Karimova' }));
    expect(result.success).toBe(false);
    expect(result.error?.issues.some((i) => i.message === 'signatureMismatch')).toBe(true);
  });

  it('accepts a signature differing only in case and spacing', () => {
    expect(schema.safeParse(baseValues({ signature: '  AZIZA   KARIMOVA ' })).success).toBe(true);
  });

  it('requires a guardian when the applicant is under 18', () => {
    const minorDob = `${new Date().getUTCFullYear() - 16}-01-01`;
    const result = schema.safeParse(baseValues({ dob: minorDob }));
    expect(result.success).toBe(false);
    const paths = result.error?.issues.map((i) => i.path.join('.')) ?? [];
    expect(paths).toContain('guardianName');
    expect(paths).toContain('guardianPhone');
    expect(paths).toContain('guardianConsent');
  });

  it('does not require a guardian at 18 or over', () => {
    const adultDob = `${new Date().getUTCFullYear() - 20}-01-01`;
    const paths =
      schema.safeParse(baseValues({ dob: adultDob })).error?.issues.map((i) => i.path.join('.')) ??
      [];
    expect(paths).not.toContain('guardianName');
  });

  // Bounds come from camp.ts rather than being written out here, because they
  // are set by Article 4.1 of the Public Offer and have already moved once
  // (15–25 → 16–28). A hardcoded pair here would have to be edited in lockstep
  // with the Offer, and the test that catches the drift must not be the one
  // that drifts.
  it(`rejects applicants outside ${camp.ageMin}–${camp.ageMax}`, () => {
    const year = new Date().getUTCFullYear();
    const tooYoung = `${year - (camp.ageMin - 1)}-01-01`;
    const tooOld = `${year - (camp.ageMax + 1)}-06-01`;
    expect(schema.safeParse(baseValues({ dob: tooYoung })).success).toBe(false);
    expect(schema.safeParse(baseValues({ dob: tooOld })).success).toBe(false);
  });

  it('accepts an age at either end of the range', () => {
    const year = new Date().getUTCFullYear();
    // 1 January puts the birthday behind us, so the computed age is exactly the
    // bound rather than one short of it. Asserted on the absence of an age
    // message rather than on overall success: at ageMin the applicant is a
    // minor, so the guardian block legitimately fails the parse for an unrelated
    // reason, and asserting success here would only be testing the fixture.
    for (const dob of [`${year - camp.ageMin}-01-01`, `${year - camp.ageMax}-01-01`]) {
      const messages =
        schema.safeParse(baseValues({ dob })).error?.issues.map((i) => i.message) ?? [];
      expect(messages).not.toContain('tooYoung');
      expect(messages).not.toContain('tooOld');
    }
  });
});

describe('normalisation', () => {
  it('canonicalises phone, telegram and email', () => {
    const out = normalizeValues(FORMS.self, {
      phone: '90 123 45 67',
      telegram: 'https://t.me/aziza_k',
      email: '  Aziza@Example.COM ',
      dob: '2005-04-12',
    });
    expect(out.phone).toBe('+998901234567');
    expect(out.telegram).toBe('@aziza_k');
    expect(out.email).toBe('aziza@example.com');
    expect(out.age).toBe(String(ageFromDob('2005-04-12')));
  });
});
