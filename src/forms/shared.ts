import type { FieldSpec, L, SelectField, StepSpec } from './types';
import type { IdPrefix } from '@/lib/applicationId';
import { camp } from '@/config/camp';

/**
 * Blocks that appear identically in more than one source document, plus the
 * two option lists the documents leave as free text.
 *
 * Region and Gender are rendered as closed lists even though the .docx prints
 * them as blank lines. That is a deliberate change: an admissions team phoning
 * four hundred applicants needs "Bukhara" to be one value, not seventeen
 * spellings across three alphabets.
 */

/**
 * Two options, on the organising team's instruction (6 August 2026).
 *
 * There was a third, "Prefer not to say" — my addition, not the organiser's,
 * since the .docx leaves Gender as a blank line. The team asked for it out of
 * all three category forms. Gender stays required, so removing the opt-out
 * means every applicant now has to pick one; that is the team's call to make
 * about their own admissions process.
 */
export const GENDER_OPTIONS: L[] = [
  { en: 'Female', uz: 'Ayol', ru: 'Женский' },
  { en: 'Male', uz: 'Erkak', ru: 'Мужской' },
];

/** The twelve regions, Karakalpakstan, and Tashkent city. */
export const REGION_OPTIONS: L[] = [
  { en: 'Andijan Region', uz: 'Andijon viloyati', ru: 'Андижанская область' },
  { en: 'Bukhara Region', uz: 'Buxoro viloyati', ru: 'Бухарская область' },
  { en: 'Fergana Region', uz: "Farg'ona viloyati", ru: 'Ферганская область' },
  { en: 'Jizzakh Region', uz: 'Jizzax viloyati', ru: 'Джизакская область' },
  { en: 'Kashkadarya Region', uz: 'Qashqadaryo viloyati', ru: 'Кашкадарьинская область' },
  { en: 'Khorezm Region', uz: 'Xorazm viloyati', ru: 'Хорезмская область' },
  { en: 'Namangan Region', uz: 'Namangan viloyati', ru: 'Наманганская область' },
  { en: 'Navoiy Region', uz: 'Navoiy viloyati', ru: 'Навоийская область' },
  { en: 'Republic of Karakalpakstan', uz: "Qoraqalpog'iston Respublikasi", ru: 'Республика Каракалпакстан' },
  { en: 'Samarkand Region', uz: 'Samarqand viloyati', ru: 'Самаркандская область' },
  { en: 'Sirdarya Region', uz: 'Sirdaryo viloyati', ru: 'Сырдарьинская область' },
  { en: 'Surkhandarya Region', uz: 'Surxondaryo viloyati', ru: 'Сурхандарьинская область' },
  { en: 'Tashkent City', uz: 'Toshkent shahri', ru: 'город Ташкент' },
  { en: 'Tashkent Region', uz: 'Toshkent viloyati', ru: 'Ташкентская область' },
];

/** Verbatim from all three documents. */
export const ENGLISH_LEVELS: L[] = [
  { en: 'Beginner', uz: "Boshlang'ich", ru: 'Начальный' },
  { en: 'Elementary', uz: 'Elementar', ru: 'Элементарный' },
  { en: 'Intermediate', uz: "O'rta", ru: 'Средний' },
  { en: 'Upper-Intermediate', uz: "O'rtadan yuqori", ru: 'Выше среднего' },
  { en: 'Advanced', uz: 'Yuqori', ru: 'Продвинутый' },
  { en: 'Native / Near Native', uz: 'Ona tili / Ona tiliga yaqin', ru: 'Родной / Близкий к родному' },
];

export const YES_NO: L[] = [
  { en: 'Yes', uz: 'Ha', ru: 'Да' },
  { en: 'No', uz: "Yo'q", ru: 'Нет' },
];

export function regionField(number: number): SelectField {
  return {
    kind: 'select',
    id: 'region',
    number,
    label: {
      en: 'Region / City of Residence',
      uz: 'Yashash viloyati / shahri',
      ru: 'Область / город проживания',
    },
    required: true,
    width: 'half',
    options: REGION_OPTIONS,
  };
}

export function englishLevelField(number: number): SelectField {
  return {
    kind: 'select',
    id: 'englishLevel',
    number,
    label: {
      en: 'How would you describe your English proficiency?',
      uz: 'Ingliz tili darajangizni qanday baholaysiz?',
      ru: 'Как вы оцениваете свой уровень английского языка?',
    },
    required: true,
    width: 'full',
    options: ENGLISH_LEVELS,
  };
}

/** SECTION VII / IV — Health & Logistics. Identical wording bar one noun. */
export function healthAndLogistics(opts: {
  dietaryNumber: number;
  emergencyNumber: number;
  /** Self-Funded says "medical conditions" where the others say "accessibility needs". */
  variant: 'accessibility' | 'medical';
}): FieldSpec[] {
  const dietaryLabel: L =
    opts.variant === 'medical'
      ? {
          en: 'Do you have any dietary restrictions, food allergies, or medical conditions that we should be aware of?',
          uz: "Bizga ma'lum bo'lishi kerak bo'lgan ovqatlanish cheklovlari, oziq-ovqat allergiyalari yoki tibbiy holatlaringiz bormi?",
          ru: 'Есть ли у вас ограничения в питании, пищевая аллергия или медицинские состояния, о которых нам следует знать?',
        }
      : {
          en: 'Do you have any dietary restrictions, food allergies, or accessibility needs that we should be aware of?',
          uz: "Bizga ma'lum bo'lishi kerak bo'lgan ovqatlanish cheklovlari, oziq-ovqat allergiyalari yoki maxsus ehtiyojlaringiz bormi?",
          ru: 'Есть ли у вас ограничения в питании, пищевая аллергия или особые потребности, о которых нам следует знать?',
        };

  return [
    {
      kind: 'textarea',
      id: 'dietary',
      number: opts.dietaryNumber,
      label: dietaryLabel,
      help: { en: '(Optional)', uz: '(Ixtiyoriy)', ru: '(Необязательно)' },
      required: false,
      rows: 3,
      maxWords: 120,
      width: 'full',
    },
    {
      kind: 'prose',
      id: 'emergencyIntro',
      body: [
        {
          en: 'Emergency Contact',
          uz: "Favqulodda holatda bog'lanish uchun shaxs",
          ru: 'Экстренный контакт',
        },
      ],
    },
    {
      kind: 'text',
      id: 'emergencyName',
      number: opts.emergencyNumber,
      label: {
        en: 'Emergency contact — Full Name',
        uz: "Favqulodda aloqa — to'liq ism",
        ru: 'Экстренный контакт — полное имя',
      },
      required: true,
      width: 'half',
      maxLength: 120,
    },
    {
      kind: 'text',
      id: 'emergencyRelation',
      label: {
        en: 'Emergency contact — Relationship',
        uz: "Favqulodda aloqa — sizga kim bo'ladi",
        ru: 'Экстренный контакт — кем приходится вам',
      },
      required: true,
      width: 'half',
      maxLength: 60,
    },
    {
      kind: 'phone',
      id: 'emergencyPhone',
      label: {
        en: 'Emergency contact — Phone Number',
        uz: 'Favqulodda aloqa — telefon raqami',
        ru: 'Экстренный контакт — номер телефона',
      },
      required: true,
      width: 'half',
    },
  ];
}

/**
 * Not in any of the source documents, and required anyway.
 *
 * Applicants start at 15. A typed-name e-signature from a fifteen-year-old is
 * not consent to process their data or to send them to a residential camp, so
 * the under-18 branch collects a guardian and their confirmation. It renders
 * only when the computed age says it must.
 */
export const GUARDIAN_FIELDS: FieldSpec[] = [
  {
    kind: 'prose',
    id: 'guardianIntro',
    tone: 'note',
    body: [
      {
        en: 'You told us you are under 18, so we need a parent or guardian to confirm this application. We may telephone them to verify it.',
        uz: "Siz 18 yoshga to'lmaganingizni ko'rsatdingiz, shuning uchun ushbu arizani ota-onangiz yoki vasiyingiz tasdiqlashi kerak. Buni tekshirish uchun ularga qo'ng'iroq qilishimiz mumkin.",
        ru: 'Вы указали, что вам ещё нет 18, поэтому эту заявку должен подтвердить родитель или опекун. Мы можем позвонить им, чтобы это проверить.',
      },
    ],
    showIf: isMinor,
    showIfDeps: ['dob'],
  },
  {
    kind: 'text',
    id: 'guardianName',
    label: {
      en: "Parent or guardian's full name",
      uz: "Ota-ona yoki vasiyning to'liq ismi",
      ru: 'Полное имя родителя или опекуна',
    },
    required: true,
    width: 'half',
    maxLength: 120,
    showIf: isMinor,
    showIfDeps: ['dob'],
  },
  {
    kind: 'text',
    id: 'guardianRelation',
    label: {
      en: 'Relationship to you',
      uz: "Sizga kim bo'ladi",
      ru: 'Кем приходится вам',
    },
    required: true,
    width: 'half',
    maxLength: 60,
    showIf: isMinor,
    showIfDeps: ['dob'],
  },
  {
    kind: 'phone',
    id: 'guardianPhone',
    label: {
      en: "Parent or guardian's phone number",
      uz: 'Ota-ona yoki vasiyning telefon raqami',
      ru: 'Телефон родителя или опекуна',
    },
    required: true,
    width: 'half',
    showIf: isMinor,
    showIfDeps: ['dob'],
  },
  {
    kind: 'consent',
    id: 'guardianConsent',
    label: {
      en: 'I confirm that my parent or guardian has read this application, consents to my participation in UCraft Bukhara Camp 2026, and consents to the processing of my personal information.',
      uz: "Men ota-onam yoki vasiyim ushbu ariza bilan tanishganini, UCraft Bukhara Camp 2026 dagi ishtirokimga hamda shaxsiy ma'lumotlarimning qayta ishlanishiga rozilik berganini tasdiqlayman.",
      ru: 'Я подтверждаю, что мой родитель или опекун прочитал(а) эту заявку, даёт согласие на моё участие в UCraft Bukhara Camp 2026 и на обработку моих персональных данных.',
    },
    required: true,
    width: 'full',
    showIf: isMinor,
    showIfDeps: ['dob'],
  },
];

/**
 * The payment step — the last thing before submitting, in all three forms.
 *
 * Added on 7 August 2026 at the organising team's instruction, and it inverts
 * the order the application ran in until then. The old flow was: fill the form,
 * submit, receive an Application ID, pay within 24 hours quoting it, then send
 * the receipt to Telegram by hand. The new one is the team's own diagram —
 * Payment ID → payment → upload the receipt → submit — with the ID shown inside
 * the form and the receipt field required, so nobody can submit without having
 * paid.
 *
 * What that buys the team is that every row in the sheet is a paid row. What it
 * costs is a new failure mode with no equivalent before: somebody can now pay
 * and then never submit, and their money arrives attached to an ID that matches
 * no application. That is why the upload endpoint pings the operators at upload
 * time rather than waiting for the submission, and why the receipt caption
 * carries the payment ID and the phone number — so a payment without a form is
 * still a person somebody can call.
 *
 * This is not transcribed from the .docx. The source documents describe the old
 * order, and the organiser should reissue them; where a declaration in those
 * documents states the old sequence in words, it has been amended in place
 * rather than left to contradict the form it sits in.
 */
export function paymentStep(opts: {
  prefix: IdPrefix;
  /** The amount, already formatted for display — "USD 130", "70 000 UZS". */
  amount: L;
}): StepSpec {
  return {
    id: 'payment',
    title: { en: 'Payment', uz: "To'lov", ru: 'Оплата' },
    sourceHeading: {
      en: 'PAYMENT & CONFIRMATION',
      uz: "TO'LOV VA TASDIQLASH",
      ru: 'ОПЛАТА И ПОДТВЕРЖДЕНИЕ',
    },
    intro: {
      en: 'Your application is not sent until this is done. Pay the application fee using the Payment ID below, then upload your confirmation.',
      uz: "Bu bajarilmaguncha arizangiz yuborilmaydi. Quyidagi Payment ID orqali ariza yig'imini to'lang, so'ng to'lov tasdig'ini yuklang.",
      ru: 'Ваша заявка не будет отправлена, пока это не сделано. Оплатите регистрационный взнос, указав Payment ID ниже, затем загрузите подтверждение.',
    },
    fields: [
      {
        kind: 'prose',
        id: 'paymentIntro',
        body: [
          {
            en: `The application fee is ${opts.amount.en}. It is non-refundable, and paying it does not guarantee an interview, admission or participation.`,
            uz: `Ariza yig'imi ${opts.amount.uz ?? opts.amount.en} ni tashkil etadi. U qaytarilmaydi va to'lovni amalga oshirish suhbat, qabul yoki ishtirokni kafolatlamaydi.`,
            ru: `Регистрационный взнос составляет ${opts.amount.ru ?? opts.amount.en}. Он не возвращается, и его оплата не гарантирует интервью, зачисление или участие.`,
          },
          {
            // "It is the only thing that connects your payment to this
            // application" — true until 7 August 2026, false the moment a card
            // was offered, and this is the sentence that renders immediately
            // above the panel carrying the card. Several Uzbek apps have no
            // description field at all for card-to-card, so an applicant on the
            // path this site now recommends read an absolute they could not
            // satisfy, three lines before being handed a card number.
            //
            // The ID stays the instruction — a transfer carrying it is matched
            // without anyone being phoned. What is gone is the exclusivity, and
            // the receipt below is not a consolation for losing it: it has been
            // mandatory since the same day, and it is a real second link.
            en: 'Put the Payment ID in the description or comment field of the transfer. Not every app has one — card-to-card often does not. If yours does not, pay anyway: the confirmation you upload below ties the payment to this application either way.',
            uz: "Payment ID ni pul o'tkazmasining izoh yoki tavsif maydoniga yozing. Hamma ilovada ham bunday maydon yo'q — kartadan kartaga o'tkazmada ko'pincha bo'lmaydi. Agar sizda bo'lmasa, baribir to'lang: quyida yuklaydigan tasdig'ingiz to'lovni ushbu ariza bilan har holda bog'laydi.",
            ru: 'Укажите Payment ID в поле описания или комментария к переводу. Такое поле есть не в каждом приложении — при переводе с карты на карту его часто нет. Если у вас его нет, всё равно оплатите: подтверждение, которое вы загрузите ниже, свяжет платёж с этой заявкой в любом случае.',
          },
        ],
      },
      {
        kind: 'paymentId',
        id: 'paymentId',
        prefix: opts.prefix,
        label: { en: 'Your Payment ID', uz: 'Sizning Payment ID', ru: 'Ваш Payment ID' },
        required: true,
        width: 'full',
      },
      {
        kind: 'receipt',
        id: 'receipt',
        label: {
          en: 'Payment confirmation',
          uz: "To'lov tasdig'i",
          ru: 'Подтверждение оплаты',
        },
        help: {
          en: 'A receipt, screenshot or PDF from your bank app. Required — you cannot submit without it.',
          uz: "Bank ilovangizdan olingan chek, skrinshot yoki PDF. Majburiy — usiz arizani yubora olmaysiz.",
          ru: 'Чек, скриншот или PDF из вашего банковского приложения. Обязательно — без него отправить заявку нельзя.',
        },
        required: true,
        width: 'full',
      },
    ],
  };
}

export function ageFromDob(dob: unknown): number | null {
  if (typeof dob !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dob)) return null;
  const [y, m, d] = dob.split('-').map(Number);
  const birth = new Date(Date.UTC(y, m - 1, d));
  if (Number.isNaN(birth.getTime())) return null;

  // Measured against the camp start where it is known, otherwise today — an
  // applicant who turns 15 the week before the camp is eligible for it.
  const ref = camp.startDate ? new Date(`${camp.startDate}T00:00:00Z`) : new Date();
  let age = ref.getUTCFullYear() - birth.getUTCFullYear();
  const before =
    ref.getUTCMonth() < birth.getUTCMonth() ||
    (ref.getUTCMonth() === birth.getUTCMonth() && ref.getUTCDate() < birth.getUTCDate());
  if (before) age -= 1;
  return age;
}

/**
 * The `min`/`max` a native date picker should offer for date of birth, or nulls
 * while the camp dates are unset.
 *
 * Deliberately derived from the same reference date as `ageFromDob` above,
 * because its whole job is to agree with it. The naive bounds — subtract
 * `ageMax + 1` years for the floor — are wrong by exactly one day: someone born
 * that many years before the first day of camp has their birthday *on* it, so
 * they are `ageMax + 1` when they arrive. The picker offered that date and the
 * schema then refused it, with no explanation the applicant could act on. Hence
 * the `+ 1` day on the floor.
 *
 * The ceiling needs no such adjustment: turning `ageMin` on the opening morning
 * is eligible, so the bound is inclusive as-is.
 */
export function dobBounds(): { min?: string; max?: string } {
  if (!camp.startDate) return {};

  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const from = (years: number, plusDays = 0) => {
    const d = new Date(`${camp.startDate}T00:00:00Z`);
    d.setUTCFullYear(d.getUTCFullYear() - years);
    d.setUTCDate(d.getUTCDate() + plusDays);
    return iso(d);
  };

  return { min: from(camp.ageMax + 1, 1), max: from(camp.ageMin) };
}

export function isMinor(values: Record<string, unknown>): boolean {
  const age = ageFromDob(values.dob);
  return age !== null && age < 18;
}
