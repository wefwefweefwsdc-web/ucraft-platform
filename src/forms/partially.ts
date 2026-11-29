import type { FormSpec } from './types';
import {
  GENDER_OPTIONS,
  GUARDIAN_FIELDS,
  YES_NO,
  englishLevelField,
  healthAndLogistics,
  paymentStep,
  regionField,
} from './shared';

/**
 * Transcribed verbatim from `assets/source/partially-funded.docx`.
 *
 * Sections I–IV are unnumbered in the source; the numbering restarts at 15 in
 * Section V. The numbers below follow the document exactly rather than being
 * renumbered into a tidy 1..23, because an applicant on the phone to the
 * admissions team will say "question 16" and mean the one the document calls 16.
 *
 * As in the Fully Funded form, question 15 carries no word range — the section
 * rubric says "50–100 words, unless otherwise stated", and this is the stated
 * exception. The source even adds "(No explanation required.)".
 */
export const partiallyFundedForm: FormSpec = {
  category: 'partially',
  slug: 'partially-funded',
  name: {
    en: 'Partially Funded',
    uz: 'Qisman moliyalashtirilgan',
    ru: 'Частичное финансирование',
  },
  layout: 'wizard',
  minutes: 30,
  idPrefix: 'UCP',
  hasApplicationFee: true,
  feeTiming: 'beforeSubmit',
  preamble: [
    {
      en: 'Thank you for your interest in UCraft Bukhara Camp 2026.',
      uz: 'UCraft Bukhara Camp 2026 ga qiziqish bildirganingiz uchun rahmat.',
      ru: 'Благодарим за интерес к UCraft Bukhara Camp 2026.',
    },
    {
      en: 'The Partially Funded category is intended for applicants who require financial support but are able to contribute toward certain expenses associated with attending the Camp.',
      uz: "Qisman moliyalashtirilgan toifa moliyaviy yordamga muhtoj, ammo lagerda qatnashish bilan bog'liq ayrim xarajatlarga hissa qo'sha oladigan ariza beruvchilar uchun mo'ljallangan.",
      ru: 'Категория частичного финансирования предназначена для заявителей, которым необходима финансовая поддержка, но которые способны внести вклад в покрытие отдельных расходов, связанных с участием в лагере.',
    },
    {
      en: 'Participants selected for this category are generally expected to arrange and cover their own transportation to and from Bukhara. Subject to available funding, UCraft plans to provide accommodation, meals, educational sessions, camp materials, and program activities. The exact level of financial support may vary depending on available funding and organizational capacity.',
      uz: "Ushbu toifaga tanlangan ishtirokchilardan, odatda, Buxoroga borish va qaytish yo'lini o'zlari tashkil qilishi va qoplashi kutiladi. Mavjud mablag'ga qarab, UCraft turar joy, ovqatlanish, ta'lim mashg'ulotlari, lager materiallari va dastur tadbirlarini ta'minlashni rejalashtiradi. Moliyaviy yordamning aniq darajasi mavjud mablag' va tashkiliy imkoniyatlarga qarab farq qilishi mumkin.",
      ru: 'Как правило, отобранные в эту категорию участники самостоятельно организуют и оплачивают проезд в Бухару и обратно. В зависимости от доступного финансирования UCraft планирует обеспечить проживание, питание, образовательные сессии, материалы лагеря и программные активности. Точный объём финансовой поддержки может различаться в зависимости от доступного финансирования и организационных возможностей.',
    },
    {
      en: 'Please note that selected participants may be asked to make a participant contribution to help cover unforeseen or operational expenses. If applicable, the amount will be communicated before final confirmation of participation. There is no guaranteed or fixed contribution amount at the time of application.',
      uz: "E'tibor bering: tanlangan ishtirokchilardan kutilmagan yoki operatsion xarajatlarni qoplashga yordam berish uchun ishtirokchi hissasini qo'shish so'ralishi mumkin. Agar shunday bo'lsa, miqdor ishtirok yakuniy tasdiqlanishidan oldin ma'lum qilinadi. Ariza berish paytida kafolatlangan yoki belgilangan hissa miqdori mavjud emas.",
      ru: 'Обратите внимание: отобранным участникам может быть предложено внести участнический взнос для покрытия непредвиденных или операционных расходов. В этом случае сумма будет сообщена до окончательного подтверждения участия. На момент подачи заявки гарантированной или фиксированной суммы взноса не существует.',
    },
    {
      en: 'Submitting an application does not guarantee admission or financial assistance.',
      uz: 'Ariza yuborilishi qabul yoki moliyaviy yordamni kafolatlamaydi.',
      ru: 'Подача заявки не гарантирует зачисление или финансовую поддержку.',
    },
  ],
  feeLine: {
    en: 'Application Fee: 70,000 UZS (Non-refundable)',
    uz: "Ariza yig'imi: 70 000 so'm (qaytarilmaydi)",
    ru: 'Регистрационный взнос: 70 000 сум (не возвращается)',
  },

  steps: [
    {
      id: 'about',
      title: { en: 'About you', uz: 'Siz haqingizda', ru: 'О вас' },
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
            en: '(as shown on your passport or ID)',
            uz: '(pasport yoki ID kartangizdagidek)',
            ru: '(как указано в паспорте или удостоверении личности)',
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
          kind: 'text',
          id: 'nationality',
          number: 6,
          label: { en: 'Nationality', uz: 'Fuqaroligi', ru: 'Гражданство' },
          required: true,
          width: 'half',
          maxLength: 60,
        },
        {
          kind: 'phone',
          id: 'phone',
          number: 7,
          label: { en: 'Phone Number', uz: 'Telefon raqami', ru: 'Номер телефона' },
          required: true,
          width: 'half',
          autoComplete: 'tel',
        },
        {
          kind: 'telegram',
          id: 'telegram',
          number: 8,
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
          number: 9,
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
          number: 10,
          label: {
            en: 'Current School, College, University, or Workplace',
            uz: 'Hozirgi maktab, kollej, universitet yoki ish joyi',
            ru: 'Текущее место учёбы (школа, колледж, вуз) или работы',
          },
          required: true,
          width: 'full',
          maxLength: 160,
        },
        {
          kind: 'text',
          id: 'grade',
          number: 11,
          label: {
            en: 'Current Grade / Year of Study',
            uz: 'Hozirgi sinf / kurs',
            ru: 'Текущий класс / курс',
          },
          help: { en: '(if applicable)', uz: "(agar tegishli bo'lsa)", ru: '(если применимо)' },
          required: false,
          width: 'half',
          maxLength: 60,
        },
        ...GUARDIAN_FIELDS,
      ],
    },

    {
      id: 'english',
      title: {
        en: 'English & experiences',
        uz: 'Ingliz tili va tajribalar',
        ru: 'Английский и опыт',
      },
      sourceHeading: {
        en: 'SECTION II. ENGLISH LANGUAGE',
        uz: "II BO'LIM. INGLIZ TILI",
        ru: 'РАЗДЕЛ II. АНГЛИЙСКИЙ ЯЗЫК',
      },
      fields: [
        englishLevelField(12),
        {
          kind: 'text',
          id: 'examTaken',
          number: 13,
          label: {
            en: 'Have you taken any English language examinations?',
            uz: "Ingliz tili bo'yicha biror imtihon topshirganmisiz?",
            ru: 'Сдавали ли вы экзамены по английскому языку?',
          },
          help: { en: '(Optional)', uz: '(Ixtiyoriy)', ru: '(Необязательно)' },
          required: false,
          width: 'full',
          maxLength: 160,
        },
        {
          kind: 'prose',
          id: 'experiencesHeading',
          body: [
            {
              en: 'SECTION III. YOUR EXPERIENCES',
              uz: "III BO'LIM. TAJRIBALARINGIZ",
              ru: 'РАЗДЕЛ III. ВАШ ОПЫТ',
            },
          ],
        },
        {
          kind: 'textarea',
          id: 'experiences',
          number: 14,
          label: {
            en: 'Tell us about up to three activities, initiatives, volunteer experiences, clubs, projects, or responsibilities that are meaningful to you.',
            uz: "Siz uchun ahamiyatli bo'lgan uchtagacha faoliyat, tashabbus, ko'ngillilik tajribasi, to'garak, loyiha yoki mas'uliyat haqida so'zlab bering.",
            ru: 'Расскажите не более чем о трёх занятиях, инициативах, волонтёрских опытах, клубах, проектах или обязанностях, которые для вас значимы.',
          },
          help: {
            en: 'Maximum: 120 words',
            uz: "Ko'pi bilan: 120 so'z",
            ru: 'Максимум: 120 слов',
          },
          required: true,
          maxWords: 120,
          rows: 8,
          width: 'full',
        },
      ],
    },

    {
      id: 'essays',
      title: { en: 'Essays', uz: 'Insholar', ru: 'Эссе' },
      sourceHeading: {
        en: 'SECTION IV. ESSAYS',
        uz: "IV BO'LIM. INSHOLAR",
        ru: 'РАЗДЕЛ IV. ЭССЕ',
      },
      fields: [
        {
          kind: 'textarea',
          id: 'essay1',
          essay: true,
          label: {
            en: 'Essay 1 — Tell Us About Yourself',
            uz: "Insho 1 — O'zingiz haqingizda so'zlab bering",
            ru: 'Эссе 1 — Расскажите о себе',
          },
          help: {
            en: 'Word Limit: 200–300 words',
            uz: "So'z chegarasi: 200–300 so'z",
            ru: 'Объём: 200–300 слов',
          },
          prompt: [
            {
              en: 'Tell us about yourself beyond your achievements.',
              uz: "Yutuqlaringizdan tashqari o'zingiz haqingizda so'zlab bering.",
              ru: 'Расскажите о себе — не только о своих достижениях.',
            },
            {
              en: 'What experiences have shaped the person you are today?',
              uz: 'Qanday tajribalar sizni bugungi inson qilib shakllantirdi?',
              ru: 'Какой опыт сформировал вас таким человеком, какой вы сегодня?',
            },
          ],
          required: true,
          minWords: 200,
          maxWords: 300,
          rows: 13,
          width: 'full',
        },
        {
          kind: 'textarea',
          id: 'essay2',
          essay: true,
          label: {
            en: 'Essay 2 — Why UCraft?',
            uz: 'Insho 2 — Nega UCraft?',
            ru: 'Эссе 2 — Почему UCraft?',
          },
          help: {
            en: 'Word Limit: 200–300 words',
            uz: "So'z chegarasi: 200–300 so'z",
            ru: 'Объём: 200–300 слов',
          },
          prompt: [
            {
              en: 'Why do you want to attend UCraft Bukhara Camp 2026?',
              uz: 'Nega UCraft Bukhara Camp 2026 da qatnashmoqchisiz?',
              ru: 'Почему вы хотите участвовать в UCraft Bukhara Camp 2026?',
            },
            {
              en: 'What do you hope to gain from this experience, and how do you think you will contribute to the Camp community?',
              uz: "Ushbu tajribadan nimani olishni umid qilasiz va lager jamoasiga qanday hissa qo'shaman deb o'ylaysiz?",
              ru: 'Что вы надеетесь получить от этого опыта и какой вклад, по вашему мнению, внесёте в сообщество лагеря?',
            },
          ],
          required: true,
          minWords: 200,
          maxWords: 300,
          rows: 13,
          width: 'full',
        },
      ],
    },

    {
      id: 'shortAnswers',
      title: { en: 'Short answers', uz: 'Qisqa javoblar', ru: 'Короткие ответы' },
      sourceHeading: {
        en: 'SECTION V. SHORT ANSWERS',
        uz: "V BO'LIM. QISQA JAVOBLAR",
        ru: 'РАЗДЕЛ V. КОРОТКИЕ ОТВЕТЫ',
      },
      note: {
        en: 'Please answer each question in 50–100 words, unless otherwise stated.',
        uz: "Agar boshqacha ko'rsatilmagan bo'lsa, har bir savolga 50–100 so'z bilan javob bering.",
        ru: 'Пожалуйста, отвечайте на каждый вопрос в объёме 50–100 слов, если не указано иное.',
      },
      fields: [
        {
          // The stated exception to the 50–100 rule. See the file header.
          kind: 'text',
          id: 'short1',
          number: 15,
          label: {
            en: 'What are the three words that best describe you?',
            uz: "Sizni eng yaxshi ta'riflaydigan uchta so'z qaysi?",
            ru: 'Какие три слова лучше всего описывают вас?',
          },
          help: {
            en: '(No explanation required.)',
            uz: '(Izoh talab qilinmaydi.)',
            ru: '(Пояснение не требуется.)',
          },
          required: true,
          maxLength: 120,
          width: 'full',
        },
        {
          kind: 'textarea',
          id: 'short2',
          number: 16,
          label: {
            en: 'If you could lead one 30-minute session at UCraft, what would you teach, and why would it matter to other participants?',
            uz: "Agar UCraft da 30 daqiqalik bitta mashg'ulot o'tkazish imkoniyati bo'lsa, nimani o'rgatgan bo'lardingiz va bu boshqa ishtirokchilar uchun nega muhim bo'lardi?",
            ru: 'Если бы вы могли провести одну 30-минутную сессию на UCraft, чему бы вы учили и почему это было бы важно для других участников?',
          },
          required: true,
          minWords: 50,
          maxWords: 100,
          rows: 6,
          width: 'full',
        },
        {
          kind: 'textarea',
          id: 'short3',
          number: 17,
          label: {
            en: 'Describe something big or small, ordinary or extraordinary, that brings you genuine joy.',
            uz: "Sizga chinakam quvonch bag'ishlaydigan katta yoki kichik, oddiy yoki g'ayrioddiy biror narsani ta'riflab bering.",
            ru: 'Опишите что-то большое или малое, обычное или необычное, что приносит вам искреннюю радость.',
          },
          prompt: [
            {
              en: 'Why does it matter to you?',
              uz: 'Bu siz uchun nega muhim?',
              ru: 'Почему это важно для вас?',
            },
          ],
          required: true,
          minWords: 50,
          maxWords: 100,
          rows: 6,
          width: 'full',
        },
      ],
    },

    {
      id: 'preferences',
      title: {
        en: 'Transport & logistics',
        uz: "Yo'l va tashkiliy masalalar",
        ru: 'Проезд и организация',
      },
      sourceHeading: {
        en: 'SECTION VI. TRANSPORTATION',
        uz: "VI BO'LIM. YO'L XARAJATLARI",
        ru: 'РАЗДЕЛ VI. ПРОЕЗД',
      },
      fields: [
        {
          kind: 'radio',
          id: 'transport',
          number: 18,
          label: {
            en: 'Are you able to arrange and cover your own transportation to and from Bukhara?',
            uz: "Buxoroga borish va qaytish yo'lini o'zingiz tashkil qilib, xarajatini qoplay olasizmi?",
            ru: 'Можете ли вы самостоятельно организовать и оплатить проезд в Бухару и обратно?',
          },
          required: true,
          width: 'full',
          options: [
            { en: 'Yes', uz: 'Ha', ru: 'Да' },
            { en: 'No', uz: "Yo'q", ru: 'Нет' },
            { en: "I'm not sure yet", uz: 'Hali aniq emas', ru: 'Пока не уверен(а)' },
          ],
        },
        {
          kind: 'prose',
          id: 'logisticsHeading',
          body: [
            {
              en: 'SECTION VII. HEALTH & LOGISTICS',
              uz: "VII BO'LIM. SOG'LIQ VA TASHKILIY MASALALAR",
              ru: 'РАЗДЕЛ VII. ЗДОРОВЬЕ И ОРГАНИЗАЦИЯ',
            },
          ],
        },
        ...healthAndLogistics({ dietaryNumber: 19, emergencyNumber: 20, variant: 'accessibility' }),
        {
          kind: 'prose',
          id: 'mediaHeading',
          body: [
            {
              en: 'SECTION VIII. MEDIA CONSENT',
              uz: "VIII BO'LIM. SURATGA OLISHGA ROZILIK",
              ru: 'РАЗДЕЛ VIII. СОГЛАСИЕ НА СЪЁМКУ',
            },
          ],
        },
        {
          kind: 'radio',
          id: 'mediaConsent',
          number: 21,
          label: {
            en: 'Do you agree to be photographed or recorded during the Camp for educational, promotional, documentary, and archival purposes?',
            uz: "Lager davomida ta'limiy, targ'ibot, hujjatli va arxiv maqsadlarida suratga olinishga yoki yozib olinishga rozimisiz?",
            ru: 'Согласны ли вы на фото- и видеосъёмку во время лагеря в образовательных, промо-, документальных и архивных целях?',
          },
          required: true,
          width: 'full',
          columns: 2,
          options: YES_NO,
        },
      ],
    },

    {
      id: 'declaration',
      title: { en: 'Declaration', uz: "Ariza tasdig'i", ru: 'Заявление' },
      sourceHeading: {
        en: 'SECTION IX. DECLARATION & CONSENT',
        uz: "IX BO'LIM. ARIZA TASDIG'I VA ROZILIK",
        ru: 'РАЗДЕЛ IX. ЗАЯВЛЕНИЕ И СОГЛАСИЕ',
      },
      intro: {
        en: 'Before submitting your application, please confirm the following:',
        uz: 'Arizani yuborishdan oldin quyidagilarni tasdiqlang:',
        ru: 'Перед отправкой заявки, пожалуйста, подтвердите следующее:',
      },
      fields: [
        {
          kind: 'consent',
          id: 'consentPublicOffer',
          label: {
            en: 'I have read and understood the UCraft Bukhara Camp 2026 Public Offer and application guidelines.',
            uz: 'Men UCraft Bukhara Camp 2026 Ommaviy ofertasi va ariza berish qoidalari bilan tanishdim hamda ularni tushundim.',
            ru: 'Я прочитал(а) и понял(а) Публичную оферту UCraft Bukhara Camp 2026 и правила подачи заявок.',
          },
          required: true,
          width: 'full',
        },
        {
          kind: 'consent',
          id: 'consentAccurate',
          label: {
            en: 'I confirm that the information provided is accurate and complete.',
            uz: "Men taqdim etilgan ma'lumotlar to'g'ri va to'liq ekanini tasdiqlayman.",
            ru: 'Я подтверждаю, что предоставленные сведения точны и полны.',
          },
          required: true,
          width: 'full',
        },
        {
          kind: 'consent',
          id: 'consentNoGuarantee',
          label: {
            en: 'I understand that submitting an application does not guarantee admission or participation.',
            uz: 'Men ariza yuborilishi qabul yoki ishtirokni kafolatlamasligini tushunaman.',
            ru: 'Я понимаю, что подача заявки не гарантирует зачисление или участие.',
          },
          required: true,
          width: 'full',
        },
        {
          kind: 'consent',
          id: 'consentFee',
          label: {
            en: 'I understand that the application fee is collected for the administration and review of applications and is generally non-refundable, except where required by applicable law or expressly decided otherwise by the Organizer.',
            uz: "Men ariza yig'imi arizalarni qabul qilish va ko'rib chiqish uchun undirilishini hamda umumiy qoida sifatida qaytarilmasligini — qonun hujjatlarida talab qilingan yoki Tashkilotchi tomonidan alohida boshqacha hal qilingan hollar bundan mustasno — tushunaman.",
            ru: 'Я понимаю, что регистрационный взнос взимается за приём и рассмотрение заявок и по общему правилу не возвращается, за исключением случаев, предусмотренных применимым законодательством или прямо решённых Организатором иначе.',
          },
          required: true,
          width: 'full',
        },
        {
          kind: 'consent',
          id: 'consentTransport',
          label: {
            en: 'I understand that participants in the Partially Funded category are generally responsible for arranging and paying for their own transportation to and from Bukhara.',
            uz: "Men qisman moliyalashtirilgan toifadagi ishtirokchilar, odatda, Buxoroga borish va qaytish yo'lini o'zlari tashkil qilishi va to'lashi kerakligini tushunaman.",
            ru: 'Я понимаю, что участники категории частичного финансирования, как правило, самостоятельно организуют и оплачивают проезд в Бухару и обратно.',
          },
          required: true,
          width: 'full',
        },
        {
          kind: 'consent',
          id: 'consentSupportDepends',
          label: {
            en: 'I understand that the amount of financial support offered, if any, depends on available funding and organizational capacity.',
            uz: "Men taklif etiladigan moliyaviy yordam miqdori, agar u bo'lsa, mavjud mablag' va tashkiliy imkoniyatlarga bog'liqligini tushunaman.",
            ru: 'Я понимаю, что объём предлагаемой финансовой поддержки, если она будет предоставлена, зависит от доступного финансирования и организационных возможностей.',
          },
          required: true,
          width: 'full',
        },
        {
          kind: 'consent',
          id: 'consentContribution',
          label: {
            en: 'I understand that, if selected, I may be asked to make a reasonable participant contribution toward certain operational or unforeseen expenses, and that any such contribution will be communicated before my participation is confirmed.',
            uz: "Men tanlangan taqdirimda ayrim operatsion yoki kutilmagan xarajatlar uchun oqilona ishtirokchi hissasini qo'shish so'ralishi mumkinligini va bunday hissa haqida ishtirokim tasdiqlanishidan oldin ma'lum qilinishini tushunaman.",
            ru: 'Я понимаю, что в случае отбора мне может быть предложено внести разумный участнический взнос на отдельные операционные или непредвиденные расходы, и что о любом таком взносе будет сообщено до подтверждения моего участия.',
          },
          required: true,
          width: 'full',
        },
        {
          kind: 'consent',
          id: 'consentFeeBeforeReview',
          label: {
            en: 'I understand that my application will not be reviewed until my application fee has been received and verified.',
            uz: "Men arizam ariza yig'imi qabul qilinib, tasdiqlanmaguncha ko'rib chiqilmasligini tushunaman.",
            ru: 'Я понимаю, что моя заявка не будет рассмотрена до получения и подтверждения моего регистрационного взноса.',
          },
          required: true,
          width: 'full',
        },
        {
          kind: 'consent',
          id: 'consentVoluntary',
          label: {
            en: 'I am submitting this application voluntarily and under my own free will.',
            uz: "Men ushbu arizani ixtiyoriy ravishda va o'z xohishim bilan yuboryapman.",
            ru: 'Я подаю эту заявку добровольно и по собственной воле.',
          },
          required: true,
          width: 'full',
        },
        {
          // Not in the Partially Funded document, which has no signature block.
          // Added so every submitted application carries the same attestation.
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

    paymentStep({
      prefix: 'UCP',
      amount: { en: '70,000 UZS', uz: "70 000 so'm", ru: '70 000 сумов' },
    }),
  ],
};
