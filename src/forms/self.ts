import { camp } from '@/config/camp';
import type { FormSpec } from './types';
import {
  GENDER_OPTIONS,
  GUARDIAN_FIELDS,
  englishLevelField,
  healthAndLogistics,
  regionField,
} from './shared';

/**
 * Transcribed verbatim from `assets/source/self-funded.docx`.
 *
 * Three deliberate absences, all of them in the source: there is no Nationality
 * question, no Grade / Year of Study, and no media-consent question.
 *
 * The fee is the one place this no longer matches the document it was
 * transcribed from. The source says no application fee, and a USD 199 Program
 * Fee due only after an Offer of Admission; the organising team replaced both
 * on 6 August 2026 with a USD 130 application fee payable when you apply. The
 * declarations below are amended to match, because a consent box that has the
 * applicant certify to a fee that does not exist is worse than no box at all.
 * The organiser should reissue the source document to agree with this.
 *
 * On 18 August 2026 the team moved the *moment* again, for this category only:
 * "Bu yerda payment section ni uchiring, application submit qilgandan keyin
 * payment accept qilamiz." So the payment step is gone from this form — no
 * Payment ID panel, no receipt upload, nothing gating the submit button — and
 * the USD 130 is collected after the application arrives, against the
 * Application ID the confirmation page hands over.
 *
 * Every sentence below that told a Self-Funded applicant to pay *before*
 * submitting was rewritten in the same pass. Leaving one behind would be worse
 * than the flag being wrong: the form would still send, and the applicant would
 * go and pay 130 dollars against an ID they had not been given yet.
 *
 * Rendered as one scrolling page rather than a wizard. Twelve questions and two
 * essays are shorter than the step chrome that would wrap them.
 */
export const selfFundedForm: FormSpec = {
  category: 'self',
  slug: 'self-funded',
  name: {
    en: 'Self-Funded',
    uz: "O'z hisobidan",
    ru: 'Самостоятельная оплата',
  },
  layout: 'single',
  minutes: 20,
  idPrefix: 'UCS',
  hasApplicationFee: true,
  feeTiming: 'afterSubmit',
  applicationFeeUsd: camp.selfFundedFeeUsd,
  preamble: [
    {
      en: 'Thank you for your interest in UCraft Bukhara Camp 2026.',
      uz: "UCraft Bukhara Camp 2026 ga qiziqish bildirganingiz uchun rahmat.",
      ru: 'Благодарим за интерес к UCraft Bukhara Camp 2026.',
    },
    {
      en: 'The Self-Funded category is intended for applicants who wish to participate in the Camp by covering the full program fee themselves.',
      uz: "O'z hisobidan toifasi dastur to'lovini to'liq o'zi qoplagan holda lagerda ishtirok etishni istagan ariza beruvchilar uchun mo'ljallangan.",
      ru: 'Категория самостоятельной оплаты предназначена для заявителей, которые желают участвовать в лагере, полностью покрывая стоимость программы самостоятельно.',
    },
    {
      en: 'The Application Fee is USD 130 (or its equivalent in Uzbek Soums at the applicable exchange rate).',
      uz: "Ariza yig'imi 130 AQSh dollarini (yoki amaldagi kurs bo'yicha uning O'zbekiston so'midagi ekvivalentini) tashkil etadi.",
      ru: 'Регистрационный взнос составляет 130 долларов США (или эквивалент в узбекских сумах по применимому курсу).',
    },
    {
      en: 'Transportation to and from Bukhara is NOT included. Participants are responsible for arranging and covering their own travel expenses.',
      uz: "Buxoroga borish va qaytish yo'l xarajatlari KIRMAYDI. Ishtirokchilar o'z yo'l xarajatlarini o'zlari tashkil qiladi va qoplaydi.",
      ru: 'Проезд в Бухару и обратно НЕ включён. Участники самостоятельно организуют и оплачивают свои транспортные расходы.',
    },
    {
      // Was "There is no application fee for this category" — verbatim from the
      // source document, and directly contradicted by the USD 130 line three
      // bullets above once the team changed the fee on 6 August 2026. A form
      // that states both is worse than one that states neither.
      en: 'The Application Fee is non-refundable, whatever the outcome of your application.',
      uz: "Ariza yig'imi arizangiz natijasidan qat'i nazar qaytarilmaydi.",
      ru: 'Регистрационный взнос не возвращается независимо от результата рассмотрения заявки.',
    },
    {
      en: 'Applicants whose applications are shortlisted will be invited to an online or offline interview. Final admission decisions will be made after the interview process.',
      uz: "Arizasi saralash bosqichidan o'tgan ariza beruvchilar onlayn yoki oflayn suhbatga taklif qilinadi. Yakuniy qabul qarorlari suhbat jarayonidan so'ng qabul qilinadi.",
      ru: 'Заявители, прошедшие предварительный отбор, будут приглашены на онлайн- или офлайн-интервью. Окончательные решения о зачислении принимаются после интервью.',
    },
    {
      // Rewritten twice, in opposite directions. It said "within 24 hours of
      // submitting"; the team inverted the flow on 7 August 2026 and it became
      // "before this application can be submitted"; on 18 August they took the
      // payment step off this form and it went back to being a thing that
      // happens afterwards.
      //
      // "You do not pay anything to submit" leads, because it is the sentence
      // that stops someone reading the USD 130 two bullets up and closing the
      // tab to go and find the money first. What follows it is the whole
      // mechanism, in the order it happens: submit, receive the ID, pay against
      // it. An applicant who reads only this bullet still knows what to do.
      en: 'You do not pay anything to submit this application. The Application Fee is accepted after your application has been submitted: the confirmation page gives you your Application ID, and you pay against that ID. Paying does not guarantee an interview, admission or participation.',
      uz: "Ushbu arizani yuborish uchun hech narsa to'lamaysiz. Ariza yig'imi ariza yuborilgandan keyin qabul qilinadi: tasdiqlash sahifasi sizga Ariza ID ingizni beradi va siz o'sha ID bo'yicha to'laysiz. To'lovni amalga oshirish suhbat, qabul yoki ishtirokni kafolatlamaydi.",
      ru: 'Чтобы отправить эту заявку, платить ничего не нужно. Регистрационный взнос принимается после отправки заявки: на странице подтверждения вы получаете ID заявки и оплачиваете по нему. Оплата не гарантирует интервью, зачисление или участие.',
    },
    {
      en: 'Submitting an application does not guarantee an interview or admission.',
      uz: 'Ariza yuborilishi suhbat yoki qabulni kafolatlamaydi.',
      ru: 'Подача заявки не гарантирует интервью или зачисление.',
    },
  ],
  feeLine: {
    en: 'Application Fee: USD 130 · Non-refundable · Paid after you submit',
    uz: "Ariza yig'imi: 130 AQSh dollari · Qaytarilmaydi · Ariza yuborilgandan keyin to'lanadi",
    ru: 'Регистрационный взнос: 130 долларов США · Не возвращается · Оплачивается после отправки заявки',
  },

  steps: [
    {
      id: 'about',
      title: { en: 'About you', uz: "Siz haqingizda", ru: 'О вас' },
      sourceHeading: {
        en: 'SECTION I. PERSONAL INFORMATION',
        uz: "I BO'LIM. SHAXSIY MA'LUMOTLAR",
        ru: 'РАЗДЕЛ I. ЛИЧНЫЕ ДАННЫЕ',
      },
      fields: [
        {
          kind: 'text',
          id: 'fullName',
          number: 1,
          label: { en: 'Full Name', uz: "To'liq ism", ru: 'Полное имя' },
          help: {
            en: '(As shown on your passport or ID)',
            uz: "(Pasport yoki ID kartangizdagidek)",
            ru: '(Как указано в паспорте или удостоверении личности)',
          },
          required: true,
          width: 'full',
          maxLength: 120,
          autoComplete: 'name',
        },
        {
          kind: 'date',
          id: 'dob',
          number: 2,
          label: { en: 'Date of Birth', uz: "Tug'ilgan sana", ru: 'Дата рождения' },
          required: true,
          width: 'half',
        },
        {
          kind: 'age',
          id: 'age',
          number: 3,
          label: { en: 'Age', uz: 'Yosh', ru: 'Возраст' },
          required: false,
          width: 'half',
          from: 'dob',
        },
        {
          kind: 'select',
          id: 'gender',
          number: 4,
          label: { en: 'Gender', uz: 'Jinsi', ru: 'Пол' },
          required: true,
          width: 'half',
          options: GENDER_OPTIONS,
        },
        regionField(5),
        {
          kind: 'phone',
          id: 'phone',
          number: 6,
          label: { en: 'Phone Number', uz: 'Telefon raqami', ru: 'Номер телефона' },
          required: true,
          width: 'half',
          autoComplete: 'tel',
        },
        {
          kind: 'telegram',
          id: 'telegram',
          number: 7,
          label: {
            en: 'Telegram Username',
            uz: 'Telegram foydalanuvchi nomi',
            ru: 'Telegram-username',
          },
          required: true,
          width: 'half',
        },
        {
          kind: 'email',
          id: 'email',
          number: 8,
          label: {
            en: 'Email Address',
            uz: 'Elektron pochta manzili',
            ru: 'Адрес электронной почты',
          },
          required: true,
          width: 'half',
          autoComplete: 'email',
        },
        {
          kind: 'text',
          id: 'institution',
          number: 9,
          label: {
            en: 'Current School, College, University, or Workplace',
            uz: "Hozirgi maktab, kollej, universitet yoki ish joyi",
            ru: 'Текущее место учёбы (школа, колледж, вуз) или работы',
          },
          required: true,
          width: 'full',
          maxLength: 160,
        },
        ...GUARDIAN_FIELDS,
      ],
    },

    {
      id: 'english',
      title: { en: 'English', uz: 'Ingliz tili', ru: 'Английский язык' },
      sourceHeading: {
        en: 'SECTION II. ENGLISH LANGUAGE',
        uz: "II BO'LIM. INGLIZ TILI",
        ru: 'РАЗДЕЛ II. АНГЛИЙСКИЙ ЯЗЫК',
      },
      fields: [englishLevelField(10)],
    },

    {
      id: 'essays',
      title: { en: 'Essays', uz: 'Insholar', ru: 'Эссе' },
      sourceHeading: {
        en: 'SECTION III. ESSAYS',
        uz: "III BO'LIM. INSHOLAR",
        ru: 'РАЗДЕЛ III. ЭССЕ',
      },
      intro: {
        en: 'We believe that every participant contributes to the atmosphere of the Camp. These questions are simply an opportunity for us to get to know you better. Please answer honestly and in your own voice.',
        uz: "Bizningcha, har bir ishtirokchi lager muhitiga o'z hissasini qo'shadi. Bu savollar shunchaki sizni yaqindan tanish uchun imkoniyat. Iltimos, samimiy va o'z so'zlaringiz bilan javob bering.",
        ru: 'Мы считаем, что каждый участник создаёт атмосферу лагеря. Эти вопросы — просто возможность узнать вас лучше. Пожалуйста, отвечайте честно и своими словами.',
      },
      fields: [
        {
          kind: 'textarea',
          id: 'essay1',
          essay: true,
          label: {
            en: 'Essay 1 — Why UCraft?',
            uz: 'Insho 1 — Nega UCraft?',
            ru: 'Эссе 1 — Почему UCraft?',
          },
          help: {
            en: 'Word Limit: 150–250 words',
            uz: "So'z chegarasi: 150–250 so'z",
            ru: 'Объём: 150–250 слов',
          },
          prompt: [
            {
              en: 'Why do you want to attend UCraft Bukhara Camp 2026?',
              uz: 'Nega UCraft Bukhara Camp 2026 da qatnashmoqchisiz?',
              ru: 'Почему вы хотите участвовать в UCraft Bukhara Camp 2026?',
            },
            {
              en: 'What do you hope to learn, experience, and contribute during the Camp?',
              uz: "Lager davomida nimani o'rganishni, nimani boshdan kechirishni va qanday hissa qo'shishni umid qilasiz?",
              ru: 'Чему вы надеетесь научиться, что пережить и какой вклад внести во время лагеря?',
            },
          ],
          required: true,
          minWords: 150,
          maxWords: 250,
          rows: 12,
          width: 'full',
        },
        {
          kind: 'textarea',
          id: 'essay2',
          essay: true,
          label: {
            en: 'Essay 2 — Tell Us About Yourself',
            uz: "Insho 2 — O'zingiz haqingizda so'zlab bering",
            ru: 'Эссе 2 — Расскажите о себе',
          },
          help: {
            en: 'Word Limit: 150–250 words',
            uz: "So'z chegarasi: 150–250 so'z",
            ru: 'Объём: 150–250 слов',
          },
          prompt: [
            {
              en: 'Tell us about yourself beyond your achievements.',
              uz: "Yutuqlaringizdan tashqari o'zingiz haqingizda so'zlab bering.",
              ru: 'Расскажите о себе — не только о своих достижениях.',
            },
            {
              en: 'What kind of person are you, and what is something you value most in life?',
              uz: "Siz qanday insonsiz va hayotda eng qadrlaydigan narsangiz nima?",
              ru: 'Какой вы человек и что цените в жизни больше всего?',
            },
          ],
          required: true,
          minWords: 150,
          maxWords: 250,
          rows: 12,
          width: 'full',
        },
      ],
    },

    {
      id: 'logistics',
      title: {
        en: 'Health & logistics',
        uz: "Sog'liq va tashkiliy masalalar",
        ru: 'Здоровье и организация',
      },
      sourceHeading: {
        en: 'SECTION IV. HEALTH & LOGISTICS',
        uz: "IV BO'LIM. SOG'LIQ VA TASHKILIY MASALALAR",
        ru: 'РАЗДЕЛ IV. ЗДОРОВЬЕ И ОРГАНИЗАЦИЯ',
      },
      fields: healthAndLogistics({ dietaryNumber: 11, emergencyNumber: 12, variant: 'medical' }),
    },

    {
      id: 'declaration',
      title: { en: 'Declaration', uz: "Ariza tasdig'i", ru: 'Заявление' },
      sourceHeading: {
        en: 'SECTION V. DECLARATION & CONSENT',
        uz: "V BO'LIM. ARIZA TASDIG'I VA ROZILIK",
        ru: 'РАЗДЕЛ V. ЗАЯВЛЕНИЕ И СОГЛАСИЕ',
      },
      intro: {
        en: 'Before submitting your application, please read each statement carefully and confirm your agreement.',
        uz: "Arizani yuborishdan oldin har bir bandni diqqat bilan o'qing va roziligingizni tasdiqlang.",
        ru: 'Перед отправкой заявки внимательно прочитайте каждый пункт и подтвердите своё согласие.',
      },
      fields: [
        {
          kind: 'consent',
          id: 'consentPublicOffer',
          label: {
            en: 'I confirm that I have read and understood the UCraft Bukhara Camp 2026 Public Offer, application guidelines, and all applicable policies.',
            uz: "Men UCraft Bukhara Camp 2026 Ommaviy ofertasi, ariza berish qoidalari va barcha amaldagi siyosatlar bilan tanishganimni va ularni tushunganimni tasdiqlayman.",
            ru: 'Я подтверждаю, что прочитал(а) и понял(а) Публичную оферту UCraft Bukhara Camp 2026, правила подачи заявок и все применимые положения.',
          },
          required: true,
          width: 'full',
        },
        {
          kind: 'consent',
          id: 'consentAccurate',
          label: {
            en: 'I confirm that all information provided in this application is true, accurate, and belongs to me.',
            uz: "Men ushbu arizada keltirilgan barcha ma'lumotlar haqiqiy, to'g'ri va menga tegishli ekanini tasdiqlayman.",
            ru: 'Я подтверждаю, что все сведения в этой заявке достоверны, точны и относятся ко мне.',
          },
          required: true,
          width: 'full',
        },
        {
          kind: 'consent',
          id: 'consentNoGuarantee',
          label: {
            en: 'I understand that submitting an application does not guarantee an interview or admission.',
            uz: 'Men ariza yuborilishi suhbat yoki qabulni kafolatlamasligini tushunaman.',
            ru: 'Я понимаю, что подача заявки не гарантирует интервью или зачисление.',
          },
          required: true,
          width: 'full',
        },
        {
          kind: 'consent',
          id: 'consentProgramFee',
          label: {
            // Kept character-identical to `consents.items.programFeeSelf` in all
            // three catalogues. This is the clause the applicant ticks; that one
            // is the clause the site quotes back at them. Two wordings of the
            // same undertaking is the kind of drift a regulator reads as sloppy
            // and an applicant reads as a change of terms.
            en: 'I understand that the Self-Funded category requires payment of a non-refundable USD 130 Application Fee, which is paid after this application has been submitted, against the Application ID I am given.',
            uz: "Men o'z hisobidan toifasi 130 AQSh dollari miqdoridagi qaytarilmaydigan ariza yig'imini talab qilishini va bu yig'im ushbu ariza yuborilgandan so'ng, menga beriladigan Ariza ID bo'yicha to'lanishini tushunaman.",
            ru: 'Я понимаю, что категория самостоятельной оплаты требует внесения невозвратного регистрационного взноса в размере 130 долларов США, который оплачивается после отправки этой заявки, по выданному мне ID заявки.',
          },
          required: true,
          width: 'full',
        },
        {
          kind: 'consent',
          id: 'consentTransport',
          // "Program Fee" in the source document. Since 6 August 2026 the site
          // has no Program Fee — the category pays an Application Fee — so the
          // clause is reworded to name the charge it actually refers to. The
          // obligation it puts on the applicant is unchanged.
          label: {
            en: 'I understand that transportation to and from Bukhara is not included in the Application Fee and will be arranged and covered by me.',
            uz: "Men Buxoroga borish va qaytish yo'l xarajatlari ariza yig'imiga kirmasligini va ularni o'zim tashkil qilib, o'zim qoplashimni tushunaman.",
            ru: 'Я понимаю, что проезд в Бухару и обратно не входит в регистрационный взнос и организуется и оплачивается мной самостоятельно.',
          },
          required: true,
          width: 'full',
        },
        {
          kind: 'consent',
          id: 'consentHolistic',
          label: {
            en: 'I understand that admission decisions are made by the Selection Committee following a holistic review of my application and interview.',
            uz: "Men qabul bo'yicha qarorlar Tanlov qo'mitasi tomonidan arizam va suhbatim har tomonlama ko'rib chiqilgandan so'ng qabul qilinishini tushunaman.",
            ru: 'Я понимаю, что решения о зачислении принимаются Отборочной комиссией по итогам целостного рассмотрения моей заявки и интервью.',
          },
          required: true,
          width: 'full',
        },
        {
          kind: 'consent',
          id: 'consentCommitteeFinal',
          label: {
            en: "I understand that the Selection Committee's decisions are final within the Camp's admissions process.",
            uz: "Men Tanlov qo'mitasining qarorlari lagerga qabul jarayoni doirasida yakuniy ekanini tushunaman.",
            ru: 'Я понимаю, что решения Отборочной комиссии являются окончательными в рамках приёмного процесса лагеря.',
          },
          required: true,
          width: 'full',
        },
        {
          kind: 'consent',
          id: 'consentData',
          label: {
            en: 'I consent to the processing of my personal information for the purposes of administering my application and, if admitted, my participation in the Camp.',
            uz: "Men shaxsiy ma'lumotlarim arizamni ko'rib chiqish va qabul qilinganim taqdirda lagerdagi ishtirokimni tashkil etish maqsadida qayta ishlanishiga rozilik beraman.",
            ru: 'Я даю согласие на обработку моих персональных данных в целях рассмотрения моей заявки и, в случае зачисления, организации моего участия в лагере.',
          },
          required: true,
          width: 'full',
        },
        {
          kind: 'consent',
          id: 'consentVoluntary',
          label: {
            en: 'I confirm that I am submitting this application voluntarily and under my own free will.',
            uz: "Men ushbu arizani ixtiyoriy ravishda va o'z xohishim bilan yuborayotganimni tasdiqlayman.",
            ru: 'Я подтверждаю, что подаю эту заявку добровольно и по собственной воле.',
          },
          required: true,
          width: 'full',
        },

        {
          kind: 'prose',
          id: 'declarationProse',
          body: [
            {
              en: 'SECTION VI. APPLICANT DECLARATION',
              uz: "VI BO'LIM. ARIZA BERUVCHINING TASDIG'I",
              ru: 'РАЗДЕЛ VI. ЗАЯВЛЕНИЕ ЗАЯВИТЕЛЯ',
            },
            {
              en: 'By signing below, I certify that the information provided in this application is complete and accurate to the best of my knowledge. I acknowledge that any false or misleading information may result in the rejection of my application or withdrawal of an offer of admission.',
              uz: "Quyida imzo qo'yish orqali men ushbu arizada keltirilgan ma'lumotlar, menga ma'lum bo'lganicha, to'liq va to'g'ri ekanini tasdiqlayman. Yolg'on yoki chalg'ituvchi ma'lumot berish arizamning rad etilishiga yoki qabul taklifining bekor qilinishiga olib kelishi mumkinligini tan olaman.",
              ru: 'Подписывая ниже, я удостоверяю, что сведения в этой заявке полны и точны, насколько мне известно. Я признаю, что ложная или вводящая в заблуждение информация может привести к отклонению моей заявки или отзыву предложения о зачислении.',
            },
            {
              en: 'I further acknowledge that I am responsible for paying the USD 130 Application Fee after submitting this application, and that the fee is non-refundable regardless of the outcome.',
              uz: "Shuningdek, ushbu arizani yuborganimdan so'ng 130 AQSh dollarlik ariza yig'imini to'lash mening zimmamda ekanini va natijadan qat'i nazar bu yig'im qaytarilmasligini tan olaman.",
              ru: 'Я также признаю, что обязан оплатить регистрационный взнос в размере 130 долларов США после отправки этой заявки и что взнос не возвращается независимо от результата.',
            },
          ],
        },
        {
          kind: 'signature',
          id: 'signature',
          label: {
            en: "Applicant's Full Name",
            uz: "Ariza beruvchining to'liq ismi",
            ru: 'Полное имя заявителя',
          },
          help: {
            en: 'Typing your full name here has the same effect as signing by hand.',
            uz: "To'liq ismingizni bu yerga yozish qo'lda imzo qo'yish bilan bir xil kuchga ega.",
            ru: 'Ввод вашего полного имени здесь имеет ту же силу, что и подпись от руки.',
          },
          required: true,
          width: 'full',
          matches: 'fullName',
        },
      ],
    },

    // The declaration is the last step. There was a `paymentStep` here until
    // 18 August 2026 — see the header. Removing it is the whole change: the
    // receipt gate in FormRenderer derives from the fields, so with no
    // `receipt` field on this spec the submit button is no longer held shut,
    // and `buildSchema` stops demanding a Payment ID it no longer issues.
  ],
};
