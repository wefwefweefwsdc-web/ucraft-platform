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
 * Transcribed verbatim from `assets/source/fully-funded.docx`.
 *
 * Two things in here look like mistakes and are not:
 *
 *  - Question 16 ("three words that best describe you") carries no word limit.
 *    The source says "Please answer Questions 17–19 in 50–100 words" — 16 is
 *    outside that range on purpose, and enforcing 50 words on a three-word
 *    answer would make the form impossible to submit.
 *  - Section X, question 24, is a payment-confirmation upload in the document
 *    and is absent here. Payment is matched by the Application ID in the
 *    transfer description and confirmed by telephone; storing bank screenshots
 *    of minors buys us nothing and costs us a data-protection liability.
 */
export const fullyFundedForm: FormSpec = {
  category: 'fully',
  slug: 'fully-funded',
  name: { en: 'Fully Funded', uz: "To'liq moliyalashtirilgan", ru: 'Полное финансирование' },
  layout: 'wizard',
  minutes: 40,
  idPrefix: 'UCF',
  hasApplicationFee: true,
  feeTiming: 'beforeSubmit',
  preamble: [
    {
      en: 'Thank you for your interest in UCraft Bukhara Camp 2026.',
      uz: 'UCraft Bukhara Camp 2026 ga qiziqish bildirganingiz uchun rahmat.',
      ru: 'Благодарим за интерес к UCraft Bukhara Camp 2026.',
    },
    {
      en: 'This application is designed to help us get to know you beyond your achievements. We encourage you to answer every question honestly and thoughtfully. There are no perfect answers.',
      uz: "Ushbu ariza sizni yutuqlaringizdan tashqari tomondan tanishimizga yordam berish uchun tuzilgan. Har bir savolga samimiy va o'ylab javob berishingizni so'raymiz. Bu yerda mukammal javoblar yo'q.",
      ru: 'Эта анкета создана для того, чтобы узнать вас не только по достижениям. Мы просим отвечать на каждый вопрос честно и вдумчиво. Идеальных ответов здесь не существует.',
    },
    {
      en: 'Submitting an application does not guarantee an interview, admission, financial assistance, or participation in the Camp.',
      uz: 'Ariza yuborilishi suhbat, qabul, moliyaviy yordam yoki lagerdagi ishtirokni kafolatlamaydi.',
      ru: 'Подача заявки не гарантирует интервью, зачисление, финансовую поддержку или участие в лагере.',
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
          help: {
            en: '(Examples: IELTS, TOEFL, Duolingo English Test, Cambridge English, SAT, etc.)',
            uz: '(Masalan: IELTS, TOEFL, Duolingo English Test, Cambridge English, SAT va boshqalar)',
            ru: '(Например: IELTS, TOEFL, Duolingo English Test, Cambridge English, SAT и др.)',
          },
          required: false,
          width: 'half',
          maxLength: 120,
        },
        {
          kind: 'text',
          id: 'examScore',
          number: 14,
          label: {
            en: 'If yes, please provide your score(s).',
            uz: "Agar ha bo'lsa, natijalaringizni ko'rsating.",
            ru: 'Если да, укажите ваши баллы.',
          },
          required: false,
          width: 'half',
          maxLength: 120,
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
          number: 15,
          label: {
            en: 'Tell us about up to three activities, initiatives, volunteer experiences, clubs, projects, businesses, competitions, or responsibilities that are meaningful to you.',
            uz: "Siz uchun ahamiyatli bo'lgan uchtagacha faoliyat, tashabbus, ko'ngillilik tajribasi, to'garak, loyiha, tadbirkorlik, tanlov yoki mas'uliyat haqida so'zlab bering.",
            ru: 'Расскажите не более чем о трёх занятиях, инициативах, волонтёрских опытах, клубах, проектах, бизнесах, конкурсах или обязанностях, которые для вас значимы.',
          },
          help: {
            en: 'Maximum: 150 words',
            uz: "Ko'pi bilan: 150 so'z",
            ru: 'Максимум: 150 слов',
          },
          required: true,
          maxWords: 150,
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
            en: 'Essay 1 — Tell Us Your Story',
            uz: 'Insho 1 — Hikoyangizni aytib bering',
            ru: 'Эссе 1 — Расскажите свою историю',
          },
          help: {
            en: 'Word Limit: 250–350 words',
            uz: "So'z chegarasi: 250–350 so'z",
            ru: 'Объём: 250–350 слов',
          },
          prompt: [
            {
              en: 'Tell us about yourself beyond your achievements.',
              uz: "Yutuqlaringizdan tashqari o'zingiz haqingizda so'zlab bering.",
              ru: 'Расскажите о себе — не только о своих достижениях.',
            },
            {
              en: 'What experiences, challenges, or moments have shaped the person you are today?',
              uz: 'Qanday tajribalar, sinovlar yoki lahzalar sizni bugungi inson qilib shakllantirdi?',
              ru: 'Какой опыт, какие трудности или моменты сформировали вас таким человеком, какой вы сегодня?',
            },
          ],
          required: true,
          minWords: 250,
          maxWords: 350,
          rows: 14,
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
            en: 'Word Limit: 250–350 words',
            uz: "So'z chegarasi: 250–350 so'z",
            ru: 'Объём: 250–350 слов',
          },
          prompt: [
            {
              en: 'Why do you want to attend UCraft Bukhara Camp 2026?',
              uz: 'Nega UCraft Bukhara Camp 2026 da qatnashmoqchisiz?',
              ru: 'Почему вы хотите участвовать в UCraft Bukhara Camp 2026?',
            },
            {
              en: 'What do you hope to learn, contribute, and take away from this experience?',
              uz: "Ushbu tajribadan nimani o'rganishni, unga qanday hissa qo'shishni va o'zingiz bilan nimani olib ketishni umid qilasiz?",
              ru: 'Чему вы надеетесь научиться, какой вклад внести и что вынести из этого опыта?',
            },
          ],
          required: true,
          minWords: 250,
          maxWords: 350,
          rows: 14,
          width: 'full',
        },
        {
          kind: 'textarea',
          id: 'essay3',
          essay: true,
          label: {
            en: 'Essay 3 — Standing Up for What Is Right',
            uz: "Insho 3 — Haqiqat tarafida turish",
            ru: 'Эссе 3 — Отстоять то, что правильно',
          },
          help: {
            en: 'Word Limit: 250–350 words',
            uz: "So'z chegarasi: 250–350 so'z",
            ru: 'Объём: 250–350 слов',
          },
          prompt: [
            {
              en: 'Tell us about a time when you witnessed something unfair, unjust, or discriminatory.',
              uz: "Adolatsiz, nohaq yoki kamsituvchi biror holatga guvoh bo'lgan paytingiz haqida so'zlab bering.",
              ru: 'Расскажите о случае, когда вы стали свидетелем несправедливости или дискриминации.',
            },
            {
              en: 'How did you respond? What did you learn about yourself from that experience? If you faced the same situation again, would you do anything differently? Why or why not?',
              uz: "Siz qanday yo'l tutdingiz? Bu tajriba o'zingiz haqingizda nimani o'rgatdi? Xuddi shu vaziyat yana takrorlansa, biror narsani boshqacha qilarmidingiz? Nega?",
              ru: 'Как вы поступили? Что этот опыт открыл вам в себе? Если бы вы снова оказались в такой ситуации, поступили бы вы иначе? Почему да или почему нет?',
            },
          ],
          required: true,
          minWords: 250,
          maxWords: 350,
          rows: 14,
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
        en: 'Please answer Questions 17–19 in 50–100 words.',
        uz: "17–19-savollarga 50–100 so'z bilan javob bering.",
        ru: 'Пожалуйста, ответьте на вопросы 17–19 в объёме 50–100 слов.',
      },
      fields: [
        {
          // Single line, and no word range — see the file header. The 50–100
          // word rule in this section starts at question 17.
          kind: 'text',
          id: 'short1',
          number: 16,
          label: {
            en: 'What are the three words that best describe you?',
            uz: "Sizni eng yaxshi ta'riflaydigan uchta so'z qaysi?",
            ru: 'Какие три слова лучше всего описывают вас?',
          },
          required: true,
          maxLength: 120,
          width: 'full',
        },
        {
          kind: 'textarea',
          id: 'short2',
          number: 17,
          label: {
            en: 'Imagine UCraft asks every participant to leave behind one meaningful object for future campers.',
            uz: "Tasavvur qiling, UCraft har bir ishtirokchidan kelgusi lagerchilar uchun ma'noli bitta buyum qoldirishni so'radi.",
            ru: 'Представьте, что UCraft просит каждого участника оставить один значимый предмет для будущих участников лагеря.',
          },
          prompt: [
            {
              en: 'It can be something big or small, simple or unique.',
              uz: "Bu katta yoki kichik, oddiy yoki o'ziga xos narsa bo'lishi mumkin.",
              ru: 'Это может быть что-то большое или маленькое, простое или необычное.',
            },
            {
              en: 'What would you leave, and why?',
              uz: "Nimani qoldirgan bo'lardingiz va nega?",
              ru: 'Что бы вы оставили и почему?',
            },
          ],
          required: true,
          minWords: 50,
          maxWords: 100,
          rows: 6,
          width: 'full',
        },
        {
          kind: 'textarea',
          id: 'short3',
          number: 18,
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
          id: 'short4',
          number: 19,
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
        en: 'Preferences & logistics',
        uz: 'Afzalliklar va tashkiliy masalalar',
        ru: 'Предпочтения и организация',
      },
      sourceHeading: {
        en: 'SECTION VI. FUNDING PREFERENCES',
        uz: "VI BO'LIM. MOLIYALASHTIRISH BO'YICHA AFZALLIKLAR",
        ru: 'РАЗДЕЛ VI. ПРЕДПОЧТЕНИЯ ПО ФИНАНСИРОВАНИЮ',
      },
      intro: {
        en: 'This application is for a Fully Funded place.',
        uz: "Ushbu ariza to'liq moliyalashtirilgan o'rin uchun.",
        ru: 'Эта заявка подаётся на место с полным финансированием.',
      },
      fields: [
        {
          kind: 'radio',
          id: 'fundingFallback',
          number: 20,
          label: {
            en: 'If you are not selected for a Fully Funded place, would you like to be considered for another funding category?',
            uz: "Agar to'liq moliyalashtirilgan o'ringa tanlanmasangiz, boshqa moliyalashtirish toifasi bo'yicha ko'rib chiqilishini istaysizmi?",
            ru: 'Если вас не отберут на место с полным финансированием, хотите ли вы, чтобы вашу заявку рассмотрели по другой категории финансирования?',
          },
          required: true,
          width: 'full',
          options: [
            {
              en: 'Yes, I would like to be considered for a Partially Funded place.',
              uz: "Ha, qisman moliyalashtirilgan o'rin uchun ko'rib chiqilishini istayman.",
              ru: 'Да, я хотел(а) бы, чтобы меня рассмотрели на место с частичным финансированием.',
            },
            {
              en: 'Yes, I would like to be considered for a Self-Funded place.',
              uz: "Ha, o'z hisobidan o'rin uchun ko'rib chiqilishini istayman.",
              ru: 'Да, я хотел(а) бы, чтобы меня рассмотрели на место с самостоятельной оплатой.',
            },
            {
              en: 'Yes, I would like to be considered for both Partially Funded and Self-Funded places.',
              uz: "Ha, ham qisman moliyalashtirilgan, ham o'z hisobidan o'rinlar uchun ko'rib chiqilishini istayman.",
              ru: 'Да, я хотел(а) бы, чтобы меня рассмотрели и на частичное финансирование, и на самостоятельную оплату.',
            },
            {
              en: 'No. Please consider my application only for a Fully Funded place.',
              uz: "Yo'q. Arizamni faqat to'liq moliyalashtirilgan o'rin uchun ko'rib chiqing.",
              ru: 'Нет. Прошу рассматривать мою заявку только на место с полным финансированием.',
            },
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
        ...healthAndLogistics({ dietaryNumber: 21, emergencyNumber: 22, variant: 'accessibility' }),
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
          number: 23,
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
            en: 'I confirm that I have read and understood the UCraft Bukhara Camp 2026 Public Offer, application guidelines, and all other applicable policies.',
            uz: 'Men UCraft Bukhara Camp 2026 Ommaviy ofertasi, ariza berish qoidalari va boshqa barcha amaldagi siyosatlar bilan tanishganimni hamda ularni tushunganimni tasdiqlayman.',
            ru: 'Я подтверждаю, что прочитал(а) и понял(а) Публичную оферту UCraft Bukhara Camp 2026, правила подачи заявок и все прочие применимые положения.',
          },
          required: true,
          width: 'full',
        },
        {
          kind: 'consent',
          id: 'consentAccurate',
          label: {
            en: 'I confirm that all information provided in this application is true, accurate, complete, and belongs to me.',
            uz: "Men ushbu arizada keltirilgan barcha ma'lumotlar haqiqiy, to'g'ri, to'liq va menga tegishli ekanini tasdiqlayman.",
            ru: 'Я подтверждаю, что все сведения в этой заявке достоверны, точны, полны и относятся ко мне.',
          },
          required: true,
          width: 'full',
        },
        {
          kind: 'consent',
          id: 'consentNoGuarantee',
          label: {
            en: 'I understand that submitting an application does not guarantee an interview, admission, funding, or participation in UCraft Bukhara Camp 2026.',
            uz: 'Men ariza yuborilishi UCraft Bukhara Camp 2026 doirasida suhbat, qabul, moliyalashtirish yoki ishtirokni kafolatlamasligini tushunaman.',
            ru: 'Я понимаю, что подача заявки не гарантирует интервью, зачисление, финансирование или участие в UCraft Bukhara Camp 2026.',
          },
          required: true,
          width: 'full',
        },
        {
          kind: 'consent',
          id: 'consentFee',
          label: {
            en: 'I understand that the application fee is collected solely for the administration and review of applications and is generally non-refundable, except where otherwise required by applicable law or expressly decided by the Organizer.',
            uz: "Men ariza yig'imi faqat arizalarni qabul qilish va ko'rib chiqish uchun undirilishini hamda umumiy qoida sifatida qaytarilmasligini — qonun hujjatlarida boshqacha talab qilingan yoki Tashkilotchi tomonidan alohida hal qilingan hollar bundan mustasno — tushunaman.",
            ru: 'Я понимаю, что регистрационный взнос взимается исключительно за приём и рассмотрение заявок и по общему правилу не возвращается, за исключением случаев, предусмотренных применимым законодательством или прямо решённых Организатором.',
          },
          required: true,
          width: 'full',
        },
        {
          kind: 'consent',
          id: 'consentHolistic',
          label: {
            en: 'I understand that applications are reviewed holistically by an independent Selection Committee.',
            uz: "Men arizalar mustaqil Tanlov qo'mitasi tomonidan har tomonlama ko'rib chiqilishini tushunaman.",
            ru: 'Я понимаю, что заявки рассматриваются целостно независимой Отборочной комиссией.',
          },
          required: true,
          width: 'full',
        },
        {
          kind: 'consent',
          id: 'consentCommitteeFinal',
          label: {
            en: "I understand that the Selection Committee's decisions are final within the Camp's admissions process and that individual evaluation reports, scores, or reviewer comments may not be provided.",
            uz: "Men Tanlov qo'mitasining qarorlari lagerga qabul jarayoni doirasida yakuniy ekanini va alohida baholash hisobotlari, ballar yoki ko'rib chiquvchilarning izohlari taqdim etilmasligi mumkinligini tushunaman.",
            ru: 'Я понимаю, что решения Отборочной комиссии окончательны в рамках приёмного процесса лагеря и что индивидуальные оценочные отчёты, баллы или комментарии рецензентов могут не предоставляться.',
          },
          required: true,
          width: 'full',
        },
        {
          kind: 'consent',
          id: 'consentPlaces',
          label: {
            en: 'I understand that the number of Fully Funded, Partially Funded, and Self-Funded places depends on available funding and organizational capacity.',
            uz: "Men to'liq moliyalashtirilgan, qisman moliyalashtirilgan va o'z hisobidan o'rinlar soni mavjud mablag' va tashkiliy imkoniyatlarga bog'liqligini tushunaman.",
            ru: 'Я понимаю, что количество мест с полным финансированием, частичным финансированием и самостоятельной оплатой зависит от доступного финансирования и организационных возможностей.',
          },
          required: true,
          width: 'full',
        },
        {
          kind: 'consent',
          id: 'consentData',
          label: {
            en: 'I consent to the processing of my personal information for the purposes of administering my application and, if selected, my participation in the Camp.',
            uz: "Men shaxsiy ma'lumotlarim arizamni ko'rib chiqish va tanlanganim taqdirda lagerdagi ishtirokimni tashkil etish maqsadida qayta ishlanishiga rozilik beraman.",
            ru: 'Я даю согласие на обработку моих персональных данных в целях рассмотрения моей заявки и, в случае отбора, организации моего участия в лагере.',
          },
          required: true,
          width: 'full',
        },
        {
          kind: 'consent',
          id: 'consentFeeBeforeReview',
          label: {
            en: 'I understand that my application will not be reviewed until the application fee has been received and verified by the Organizer.',
            uz: "Men arizam ariza yig'imi Tashkilotchi tomonidan qabul qilinib, tasdiqlanmaguncha ko'rib chiqilmasligini tushunaman.",
            ru: 'Я понимаю, что моя заявка не будет рассмотрена до тех пор, пока Организатор не получит и не подтвердит регистрационный взнос.',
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
              en: 'SECTION XI. APPLICANT DECLARATION',
              uz: "XI BO'LIM. ARIZA BERUVCHINING TASDIG'I",
              ru: 'РАЗДЕЛ XI. ЗАЯВЛЕНИЕ ЗАЯВИТЕЛЯ',
            },
            {
              en: 'By signing below, I confirm that I have carefully read this application, that all information provided is accurate and complete to the best of my knowledge, and that I understand and accept the UCraft Bukhara Camp 2026 Public Offer and application guidelines.',
              uz: "Quyida imzo qo'yish orqali men ushbu arizani diqqat bilan o'qib chiqqanimni, keltirilgan barcha ma'lumotlar, menga ma'lum bo'lganicha, to'g'ri va to'liq ekanini hamda UCraft Bukhara Camp 2026 Ommaviy ofertasi va ariza berish qoidalarini tushunganimni va qabul qilishimni tasdiqlayman.",
              ru: 'Подписывая ниже, я подтверждаю, что внимательно прочитал(а) эту заявку, что все указанные сведения точны и полны, насколько мне известно, и что я понимаю и принимаю Публичную оферту UCraft Bukhara Camp 2026 и правила подачи заявок.',
            },
            {
              en: 'I understand that providing false or misleading information may result in the rejection of my application or, if discovered later, the withdrawal of an offer of admission.',
              uz: "Men yolg'on yoki chalg'ituvchi ma'lumot berish arizamning rad etilishiga yoki keyinchalik aniqlangan taqdirda qabul taklifining bekor qilinishiga olib kelishi mumkinligini tushunaman.",
              ru: 'Я понимаю, что предоставление ложной или вводящей в заблуждение информации может привести к отклонению моей заявки или, если это выяснится позже, к отзыву предложения о зачислении.',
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

    paymentStep({
      prefix: 'UCF',
      amount: { en: '70,000 UZS', uz: "70 000 so'm", ru: '70 000 сумов' },
    }),
  ],
};
