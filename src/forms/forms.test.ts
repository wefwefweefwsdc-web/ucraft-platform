import { describe, expect, it } from "vitest";
import { FORM_LIST, FORMS } from "./index";
import type { FieldSpec, L } from "./types";
import { allFields, countConsents, countEssays } from "./types";
import { buildSchema, normalizeValues } from "./schema";
import { ageFromDob } from "./shared";
import { camp } from "@/config/camp";

/**
 * These assertions exist because the application forms are legal documents.
 *
 * A consent clause silently dropped during a refactor is not a cosmetic bug —
 * it is an application collected without the confirmation the organiser needs
 * to have collected. The counts below are checked against the .docx files in
 * assets/source/ and must not be "fixed" by editing this file.
 */

/** Consents added by us, not present in the source documents. */
const ADDED_CONSENTS = ["guardianConsent"];

function sourceConsentCount(category: "fully" | "partially" | "self") {
  return (
    countConsents(FORMS[category]) -
    allFields(FORMS[category]).filter((f) => ADDED_CONSENTS.includes(f.id))
      .length
  );
}

describe("form shape matches the source documents", () => {
  it("fully funded: 10 consent clauses, 3 essays", () => {
    expect(sourceConsentCount("fully")).toBe(10);
    expect(countEssays(FORMS.fully)).toBe(3);
  });

  it("partially funded: 9 consent clauses, 2 essays", () => {
    expect(sourceConsentCount("partially")).toBe(9);
    expect(countEssays(FORMS.partially)).toBe(2);
  });

  it("self funded: 9 consent clauses, 2 essays", () => {
    expect(sourceConsentCount("self")).toBe(9);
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
  it("renders every numbered question in the source documents", () => {
    const numbered = (category: "fully" | "partially" | "self") =>
      allFields(FORMS[category])
        .map((f) => ("number" in f ? f.number : undefined))
        .filter((n): n is number => n !== undefined)
        .sort((a, b) => a - b);

    expect(numbered("fully")).toEqual(
      Array.from({ length: 23 }, (_, i) => i + 1),
    );
    expect(numbered("partially")).toEqual(
      Array.from({ length: 21 }, (_, i) => i + 1),
    );
    expect(numbered("self")).toEqual(
      Array.from({ length: 12 }, (_, i) => i + 1),
    );
  });

  it("uploads nothing but the payment confirmation", () => {
    // Until 7 August 2026 this asserted zero uploads of any kind. The organising
    // team then required pay-before-submit with a mandatory receipt, so at most
    // one upload exists — and the reason the old rule was written still holds
    // for every other field. A third of these applicants are minors; the day
    // somebody adds a passport scan or a school certificate upload, this fails.
    //
    // "At most" rather than "exactly" since 18 August 2026: Self-Funded pays
    // after submitting now and asks for no file at all, which is the safest
    // version of this rule the site has had.
    //
    // The receipt itself is never stored on the server (see api/receipt), which
    // is what keeps that one exception defensible under ZRU-547.
    const ALLOWED_KINDS = [
      "text",
      "textarea",
      "date",
      "age",
      "select",
      "radio",
      "phone",
      "telegram",
      "email",
      "consent",
      "signature",
      "prose",
      "paymentId",
      "receipt",
    ];
    for (const spec of FORM_LIST) {
      const kinds = [...new Set(allFields(spec).map((f) => f.kind))];
      expect(
        kinds.filter((k) => !ALLOWED_KINDS.includes(k)),
        spec.slug,
      ).toEqual([]);

      const uploads = allFields(spec).filter((f) => f.kind === "receipt");
      expect(
        uploads.map((f) => f.id),
        spec.slug,
      ).toEqual(spec.feeTiming === "beforeSubmit" ? ["receipt"] : []);
    }
  });

  /**
   * The invariant behind `feeTiming`, asserted in both directions.
   *
   * The team's instruction on 18 August 2026 was one sentence — "payment
   * section ni uchiring, application submit qilgandan keyin payment accept
   * qilamiz" — and deleting the step was the whole implementation, because the
   * receipt gate in FormRenderer and the demand in buildSchema both derive from
   * the fields. That is elegant right up until somebody re-adds a `receipt`
   * field to Self-Funded for some unrelated reason and silently locks the
   * submit button shut again for a category that owes nothing yet.
   *
   * Both directions matter. A `beforeSubmit` form that loses its payment step
   * stops collecting 70,000 UZS from anybody; an `afterSubmit` form that gains
   * one bills people twice.
   */
  it("carries a payment step exactly when the fee falls due before submitting", () => {
    expect(FORMS.fully.feeTiming).toBe("beforeSubmit");
    expect(FORMS.partially.feeTiming).toBe("beforeSubmit");
    expect(FORMS.self.feeTiming).toBe("afterSubmit");

    for (const spec of FORM_LIST) {
      const kinds = allFields(spec).map((f) => f.kind);
      const before = spec.feeTiming === "beforeSubmit";
      expect(kinds.includes("paymentId"), spec.slug).toBe(before);
      expect(kinds.includes("receipt"), spec.slug).toBe(before);
    }
  });

  /**
   * The panel mints from `field.prefix` alone — it is handed a FieldSpec and has
   * no route back to the FormSpec it came from. That duplication is only safe
   * while the two agree, and a mismatch would print an ID whose prefix the
   * server rejects, silently minting a second number for a person who has
   * already paid against the first.
   */
  it("mints Payment IDs with the prefix of the form they sit in", () => {
    for (const spec of FORM_LIST) {
      const panels = allFields(spec).filter(
        (f): f is Extract<FieldSpec, { kind: "paymentId" }> =>
          f.kind === "paymentId",
      );
      expect(panels.length, spec.slug).toBe(
        spec.feeTiming === "beforeSubmit" ? 1 : 0,
      );
      for (const panel of panels) {
        expect(panel.prefix, spec.slug).toBe(spec.idPrefix);
      }
    }
  });

  it("self funded omits nationality, grade and media consent", () => {
    const ids = allFields(FORMS.self).map((f) => f.id);
    expect(ids).not.toContain("nationality");
    expect(ids).not.toContain("grade");
    expect(ids).not.toContain("mediaConsent");
  });

  /**
   * Asked for by the organising team on 6 August 2026: "Self funded Application
   * fee ni yonida none yozmasdan $130 deb yozing."
   *
   * This replaced a USD 199 Program Fee that fell due only *after* an Offer of
   * Admission — the category charged nothing at the point of applying. Both
   * halves changed: the amount, and the moment. Getting only the amount right
   * would leave Self-Funded applicants reading "nothing is payable now", which
   * sends every one of them away from the payment page without paying.
   *
   * So this asserts the flag as well as the figure, because the flag is what
   * routes them to /payment at all.
   */
  it("charges Self-Funded USD 130 at the point of applying", () => {
    expect(FORMS.self.hasApplicationFee).toBe(true);
    expect(FORMS.self.applicationFeeUsd).toBe(130);
    expect(FORMS.fully.applicationFeeUsd).toBeUndefined();
    expect(FORMS.partially.applicationFeeUsd).toBeUndefined();

    // The old amount must not survive anywhere in the binding text an applicant
    // signs — the preamble, the fee line, the consent items, the declaration.
    for (const spec of FORM_LIST) {
      expect(JSON.stringify(spec), spec.slug).not.toContain("199");
    }
  });

  it('the "three words" question carries no word range', () => {
    for (const category of ["fully", "partially"] as const) {
      const field = allFields(FORMS[category]).find((f) => f.id === "short1");
      expect(field?.kind).toBe("text");
      expect(
        field && "minWords" in field ? field.minWords : undefined,
      ).toBeUndefined();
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
  it("offers exactly Female and Male for gender, in all three categories", () => {
    for (const spec of FORM_LIST) {
      const gender = allFields(spec).find((f) => f.id === "gender");
      expect(gender, spec.slug).toBeDefined();
      const options = gender && "options" in gender ? gender.options : [];
      expect(
        options.map((o) => o.en),
        spec.slug,
      ).toEqual(["Female", "Male"]);
      for (const locale of ["en", "uz", "ru"] as const) {
        expect(
          options.map((o) => o[locale]).join(" "),
          `${spec.slug}/${locale}`,
        ).not.toMatch(/prefer|xohlamayman|Предпочитаю/i);
      }
    }
  });

  it("field ids are unique within each form", () => {
    for (const spec of FORM_LIST) {
      const ids = allFields(spec).map((f) => f.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it("every form ends with a signature bound to the full name", () => {
    for (const spec of FORM_LIST) {
      const sig = allFields(spec).find((f) => f.kind === "signature");
      expect(sig, spec.slug).toBeDefined();
      expect(sig && "matches" in sig ? sig.matches : null).toBe("fullName");
    }
  });
});

describe("localisation coverage", () => {
  /**
   * Every localised literal in a spec, found by shape rather than by walking a
   * hand-written list of the places one can appear. New field kinds get covered
   * automatically; the alternative is a test that quietly stops checking the day
   * someone adds a property.
   */
  function localisedNodes(
    value: unknown,
    path = "",
    out: { path: string; node: L }[] = [],
  ): { path: string; node: L }[] {
    if (Array.isArray(value)) {
      value.forEach((item, i) => localisedNodes(item, `${path}[${i}]`, out));
    } else if (value !== null && typeof value === "object") {
      const record = value as Record<string, unknown>;
      if (typeof record.en === "string") {
        out.push({ path, node: record as L });
      } else {
        for (const [key, child] of Object.entries(record)) {
          if (typeof child === "function") continue; // showIf predicates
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
      const untouched = nodes
        .filter(({ node }) => node.ru === node.en)
        .map(({ path }) => path);
      expect(untouched).toEqual([]);
    });
  }
});

/**
 * The team's requirement, in their words: "Submit tugmasi to'lov tasdig'i
 * yuklanmaguncha faol bo'lmasligi kerak."
 *
 * The disabled button is the courtesy. This is the rule — it holds for a request
 * typed into a terminal, and it is why an empty receipt cannot reach the sheet
 * no matter what the browser does. It applied to all three categories until
 * 18 August 2026 and applies to the two funded ones now.
 *
 * These parse deliberately incomplete objects. Every other field fails too, and
 * that is fine: what is asserted is which issues are present, not that the parse
 * fails, so the block needs no valid fixture for either long form and cannot
 * rot as those forms change.
 */
describe("the payment gate on the funded categories", () => {
  for (const spec of [FORMS.fully, FORMS.partially]) {
    const schema = buildSchema(spec);

    it(`${spec.slug}: refuses a submission with no payment confirmation`, () => {
      for (const receipt of ["", "   ", "RCP", "paid honestly", "RCP-8T3V9"]) {
        const result = schema.safeParse({
          paymentId: `${spec.idPrefix}-4K7M2Q`,
          receipt,
        });
        expect(
          result.error?.issues.some((i) => i.message === "receiptRequired"),
          receipt,
        ).toBe(true);
      }
    });

    it(`${spec.slug}: accepts a well-formed receipt reference`, () => {
      // The control. Without it the test above passes just as happily against a
      // schema that emits `receiptRequired` unconditionally.
      const result = schema.safeParse({
        paymentId: `${spec.idPrefix}-4K7M2Q`,
        receipt: "RCP-8T3V",
      });
      expect(
        result.error?.issues.some((i) => i.message === "receiptRequired"),
      ).toBe(false);
      expect(
        result.error?.issues.some((i) => i.message === "paymentIdMissing"),
      ).toBe(false);
    });

    it(`${spec.slug}: refuses a submission with no Payment ID`, () => {
      const result = schema.safeParse({ paymentId: "", receipt: "RCP-8T3V" });
      expect(
        result.error?.issues.some((i) => i.message === "paymentIdMissing"),
      ).toBe(true);
    });
  }
});

describe("validation", () => {
  const spec = FORMS.self;
  const schema = buildSchema(spec);

  function baseValues(overrides: Record<string, unknown> = {}) {
    const values: Record<string, unknown> = {
      fullName: "Aziza Karimova",
      dob: "2005-04-12",
      gender: "Female",
      region: "Bukhara Region",
      phone: "+998901234567",
      telegram: "@azizakarimova",
      email: "aziza@example.com",
      institution: "Bukhara State University",
      englishLevel: "Intermediate",
      essay1: "word ".repeat(180),
      essay2: "word ".repeat(180),
      emergencyName: "Karim Karimov",
      emergencyRelation: "Father",
      emergencyPhone: "+998901112233",
      signature: "aziza  karimova",
      // No `paymentId` and no `receipt`. Until 18 August 2026 both were here and
      // the schema demanded them; the team then moved this category's fee to
      // after submission, the payment step came out of the spec, and the schema
      // stopped asking. That the fixture below still parses without them is the
      // assertion — a Self-Funded applicant is no longer held at the submit
      // button waiting for a payment nobody has asked them for yet.
      //
      // The gate itself did not go away. It moved to the two funded categories,
      // where it is asserted in "the payment gate" block further down.
    };
    // Guardian consent is deliberately left unticked: it only exists for minors,
    // and the under-18 test needs to observe the schema demanding it.
    for (const f of allFields(spec)) {
      if (f.kind === "consent" && f.id !== "guardianConsent")
        values[f.id] = true;
    }
    return { ...values, ...overrides };
  }

  it("accepts a complete application", () => {
    const result = schema.safeParse(baseValues());
    expect(result.success, JSON.stringify(result.error?.issues)).toBe(true);
  });

  it("asks Self-Funded for no payment before it will accept a submission", () => {
    // The other half of the deletion. The fixture above carries neither field,
    // and this states why that is not an oversight: the schema no longer has an
    // opinion about either one, so nothing on the server is waiting for money
    // that is not due until after this parse succeeds.
    // Empty values for both, which is exactly what a Self-Funded browser now
    // sends: no panel minted an ID, no upload returned a reference. Under the
    // old schema this was the one shape guaranteed to fail.
    const result = schema.safeParse(baseValues({ paymentId: "", receipt: "" }));
    expect(result.success, JSON.stringify(result.error?.issues)).toBe(true);
  });

  it("rejects an essay one word under the minimum", () => {
    const result = schema.safeParse(
      baseValues({ essay1: "word ".repeat(149) }),
    );
    expect(result.success).toBe(false);
    expect(result.error?.issues.some((i) => i.message === "wordsMin")).toBe(
      true,
    );
  });

  it("rejects an essay one word over the maximum", () => {
    const result = schema.safeParse(
      baseValues({ essay1: "word ".repeat(251) }),
    );
    expect(result.success).toBe(false);
    expect(result.error?.issues.some((i) => i.message === "wordsMax")).toBe(
      true,
    );
  });

  it("rejects an unticked consent", () => {
    const result = schema.safeParse(baseValues({ consentVoluntary: false }));
    expect(result.success).toBe(false);
    expect(
      result.error?.issues.some((i) => i.message === "requiredConsent"),
    ).toBe(true);
  });

  it("rejects a signature that is not the applicant name", () => {
    const result = schema.safeParse(baseValues({ signature: "A. Karimova" }));
    expect(result.success).toBe(false);
    expect(
      result.error?.issues.some((i) => i.message === "signatureMismatch"),
    ).toBe(true);
  });

  it("accepts a signature differing only in case and spacing", () => {
    expect(
      schema.safeParse(baseValues({ signature: "  AZIZA   KARIMOVA " }))
        .success,
    ).toBe(true);
  });

  it("requires a guardian when the applicant is under 18", () => {
    const minorDob = `${new Date().getUTCFullYear() - 16}-01-01`;
    const result = schema.safeParse(baseValues({ dob: minorDob }));
    expect(result.success).toBe(false);
    const paths = result.error?.issues.map((i) => i.path.join(".")) ?? [];
    expect(paths).toContain("guardianName");
    expect(paths).toContain("guardianPhone");
    expect(paths).toContain("guardianConsent");
  });

  it("does not require a guardian at 18 or over", () => {
    const adultDob = `${new Date().getUTCFullYear() - 20}-01-01`;
    const paths =
      schema
        .safeParse(baseValues({ dob: adultDob }))
        .error?.issues.map((i) => i.path.join(".")) ?? [];
    expect(paths).not.toContain("guardianName");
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

  it("accepts an age at either end of the range", () => {
    const year = new Date().getUTCFullYear();
    // 1 January puts the birthday behind us, so the computed age is exactly the
    // bound rather than one short of it. Asserted on the absence of an age
    // message rather than on overall success: at ageMin the applicant is a
    // minor, so the guardian block legitimately fails the parse for an unrelated
    // reason, and asserting success here would only be testing the fixture.
    for (const dob of [
      `${year - camp.ageMin}-01-01`,
      `${year - camp.ageMax}-01-01`,
    ]) {
      const messages =
        schema
          .safeParse(baseValues({ dob }))
          .error?.issues.map((i) => i.message) ?? [];
      expect(messages).not.toContain("tooYoung");
      expect(messages).not.toContain("tooOld");
    }
  });
});

describe("normalisation", () => {
  it("canonicalises phone, telegram and email", () => {
    const out = normalizeValues(FORMS.self, {
      phone: "90 123 45 67",
      telegram: "https://t.me/aziza_k",
      email: "  Aziza@Example.COM ",
      dob: "2005-04-12",
    });
    expect(out.phone).toBe("+998901234567");
    expect(out.telegram).toBe("@aziza_k");
    expect(out.email).toBe("aziza@example.com");
    expect(out.age).toBe(String(ageFromDob("2005-04-12")));
  });
});
