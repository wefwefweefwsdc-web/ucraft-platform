import { gfLongDateTime, grantFest } from '@/config/grantfest';
import type { Locale } from '@/i18n/routing';
import { groupDigits } from '@/lib/num';

/**
 * Every word the Grant Fest bot says, in the three site languages.
 *
 * TypeScript rather than the JSON catalogue: the bot runs inside a route
 * handler with no request locale and no next-intl, and its texts are
 * functions of a link and a date rather than ICU messages. The catalogue's
 * rules still apply, and bot.test.ts enforces them here: Uzbek writes o‘ and
 * g‘ with U+2018 and never an ASCII apostrophe, Russian and Uzbek quote with
 * « », amounts keep their number and unit together with U+00A0, and nothing
 * names a duration — a link's expiry is always a date and an hour in
 * Tashkent, from `gfLongDateTime`.
 *
 * Plain text with inline keyboards, no parse_mode: a full name or a username
 * with an underscore can never break the markup because there is none.
 *
 * The only contact the bot ever gives is the support handle from config.
 */

const SUPPORT = `@${grantFest.support.handle}`;

/** `callback_data` values. Short, stable, and never carrying a token or an id. */
export const CALLBACK = {
  /** "Get a new link": revoke the current invite and mint another. */
  renew: 'gf:renew',
  /** "Try again" after a failure: the same as sending /link. */
  link: 'gf:link',
} as const;

export type BotText = {
  /** Payment confirmed + the personal invite. `expires` comes from `expiryText`. */
  access: (link: string, expires: string) => string;
  joinButton: string;
  renewButton: string;
  /** Their linked account is already inside the channel. */
  alreadyMember: string;
  /** Linked through the status page's token, not paid yet, payment still open. */
  awaitingPayment: (amount: string) => string;
  statusButton: string;
  /** Linked by username, not paid yet. Never paired with a status-page link. */
  connectedWaiting: string;
  /** Linked, not paid, and the payment window has closed for this registration. */
  paymentClosed: string;
  /** `/start <token>` with a token we do not know. */
  tokenUnknown: string;
  /** A username with no registration behind it. */
  notRegistered: (handle: string) => string;
  /** No username, so nothing to match a registration by. */
  noUsername: string;
  registerButton: string;
  /** `ensureInvite` said `too_many`. */
  tooMany: string;
  /** Telegram or the store failed; the person did nothing wrong. */
  tempError: string;
  retryButton: string;
  help: string;
};

const en: BotText = {
  access: (link, expires) =>
    'Payment confirmed — thank you for registering for UCraft Grant Fest!\n\n' +
    `Here is your personal link to the private group:\n${link}\n\n` +
    `It admits one person and expires on ${expires} (Tashkent time). ` +
    'If it stops working, tap “Get a new link” or send /link.',
  joinButton: 'Join the group',
  renewButton: 'Get a new link',
  alreadyMember:
    'You are already in the UCraft Grant Fest group, so you do not need a new link — ' +
    'look for it among your Telegram chats. ' +
    `If you joined from another account or cannot find the group, write to ${SUPPORT}.`,
  awaitingPayment: (amount) =>
    'Your Telegram is now connected to your UCraft Grant Fest registration.\n\n' +
    `Next step: pay the ${amount} fee through Click on your status page. ` +
    'As soon as Click confirms the payment, your personal link to the private group will arrive here.',
  statusButton: 'Open my status page',
  connectedWaiting:
    'Telegram connected — we will send your personal link to the private group here ' +
    'as soon as Click confirms your payment. ' +
    'To pay, open the status page you received when you registered.',
  paymentClosed:
    'Your Telegram is connected, but registration and payment for UCraft Grant Fest have closed, ' +
    'so this registration can no longer be paid. ' +
    `If you have a question, write to ${SUPPORT}.`,
  tokenUnknown:
    'We could not recognise this link — it may have been copied incompletely. ' +
    'Open it again from your status page. ' +
    'If you have not registered yet, use the button below.',
  notRegistered: (handle) =>
    `We could not find a registration for @${handle}.\n\n` +
    'If you registered with a different username, open your status page and use “Connect Telegram” there. ' +
    'If you have not registered yet, use the button below.',
  noUsername:
    'Your Telegram account has no username, so we cannot find your registration by it. ' +
    'Open your status page and use “Connect Telegram” there — it connects this chat to your registration directly.',
  registerButton: 'Registration page',
  tooMany: `You have asked for too many new links. Please write to ${SUPPORT} for help.`,
  tempError:
    'Something went wrong on our side. Please try again in a few minutes. ' +
    `If it keeps happening, write to ${SUPPORT}.`,
  retryButton: 'Try again',
  help:
    'This is the UCraft Grant Fest bot. Once Click confirms your payment, ' +
    'it sends you a personal link to the private group.\n\n' +
    '/link — get your link to the group\n' +
    '/help — show this message\n\n' +
    `Questions: ${SUPPORT}`,
};

const uz: BotText = {
  access: (link, expires) =>
    'To‘lov tasdiqlandi — UCraft Grant Fest dasturiga ro‘yxatdan o‘tganingiz uchun rahmat!\n\n' +
    `Mana, yopiq guruhga shaxsiy havolangiz:\n${link}\n\n` +
    `Havola faqat bir kishi uchun. Amal qilish muddati: ${expires} (Toshkent vaqti). ` +
    'Agar havola ishlamay qolsa, «Yangi havola olish» tugmasini bosing yoki /link buyrug‘ini yuboring.',
  joinButton: 'Guruhga qo‘shilish',
  renewButton: 'Yangi havola olish',
  alreadyMember:
    'Siz allaqachon UCraft Grant Fest guruhidasiz, shuning uchun yangi havola kerak emas — ' +
    'guruhni Telegramdagi chatlaringiz orasidan toping. ' +
    `Agar boshqa akkaunt orqali qo‘shilgan bo‘lsangiz yoki guruhni topa olmasangiz, ${SUPPORT} ga yozing.`,
  awaitingPayment: (amount) =>
    'Telegram akkauntingiz UCraft Grant Fest uchun ro‘yxatdan o‘tishingizga ulandi.\n\n' +
    `Keyingi qadam — holat sahifangizda Click orqali ${amount} to‘lang. ` +
    'Click to‘lovni tasdiqlashi bilanoq yopiq guruhga shaxsiy havolangiz shu yerga keladi.',
  statusButton: 'Holat sahifasini ochish',
  connectedWaiting:
    'Telegram ulandi — Click to‘lovingizni tasdiqlashi bilanoq yopiq guruhga shaxsiy havolangizni ' +
    'shu yerga yuboramiz. ' +
    'To‘lash uchun ro‘yxatdan o‘tganingizda berilgan holat sahifasini oching.',
  paymentClosed:
    'Telegram akkauntingiz ulandi, biroq UCraft Grant Fest uchun ro‘yxatdan o‘tish va to‘lov yopilgan, ' +
    'shu sababli bu ro‘yxatdan o‘tish uchun endi to‘lov qilib bo‘lmaydi. ' +
    `Savollaringiz bo‘lsa, ${SUPPORT} ga yozing.`,
  tokenUnknown:
    'Bu havolani taniy olmadik — ehtimol, u to‘liq nusxalanmagan. ' +
    'Uni holat sahifangizdan qayta oching. ' +
    'Hali ro‘yxatdan o‘tmagan bo‘lsangiz, quyidagi tugmadan foydalaning.',
  notRegistered: (handle) =>
    `@${handle} uchun ro‘yxatdan o‘tish topilmadi.\n\n` +
    'Agar boshqa foydalanuvchi nomi bilan ro‘yxatdan o‘tgan bo‘lsangiz, holat sahifangizni oching ' +
    'va Telegramni ulash tugmasini bosing. ' +
    'Hali ro‘yxatdan o‘tmagan bo‘lsangiz, quyidagi tugmadan foydalaning.',
  noUsername:
    'Telegram akkauntingizda foydalanuvchi nomi (username) yo‘q, shuning uchun ro‘yxatdan ' +
    'o‘tishingizni u orqali topa olmaymiz. Holat sahifangizni oching va Telegramni ulash tugmasini ' +
    'bosing — u bu chatni ro‘yxatdan o‘tishingizga to‘g‘ridan to‘g‘ri bog‘laydi.',
  registerButton: 'Ro‘yxatdan o‘tish sahifasi',
  tooMany: `Siz juda ko‘p yangi havola so‘radingiz. Iltimos, yordam uchun ${SUPPORT} ga yozing.`,
  tempError:
    'Bizda nimadir xato ketdi. Iltimos, bir necha daqiqadan so‘ng qayta urinib ko‘ring. ' +
    `Muammo takrorlansa, ${SUPPORT} ga yozing.`,
  retryButton: 'Qayta urinish',
  help:
    'Bu — UCraft Grant Fest boti. Click to‘lovingizni tasdiqlagach, ' +
    'u sizga yopiq guruhga shaxsiy havola yuboradi.\n\n' +
    '/link — guruhga havolani olish\n' +
    '/help — shu xabarni ko‘rsatish\n\n' +
    `Savollar bo‘yicha: ${SUPPORT}`,
};

const ru: BotText = {
  access: (link, expires) =>
    'Оплата подтверждена — спасибо за регистрацию на UCraft Grant Fest!\n\n' +
    `Вот ваша личная ссылка на закрытую группу:\n${link}\n\n` +
    `Ссылка рассчитана на одного человека и действует до ${expires} (по ташкентскому времени). ` +
    'Если она перестала работать, нажмите «Получить новую ссылку» или отправьте /link.',
  joinButton: 'Вступить в группу',
  renewButton: 'Получить новую ссылку',
  alreadyMember:
    'Вы уже состоите в группе UCraft Grant Fest, так что новая ссылка не нужна — ' +
    'найдите группу в списке чатов Telegram. ' +
    `Если вы вступили с другого аккаунта или не можете найти группу, напишите ${SUPPORT}.`,
  awaitingPayment: (amount) =>
    'Ваш Telegram подключён к регистрации на UCraft Grant Fest.\n\n' +
    `Следующий шаг — оплатите участие (${amount}) через Click на странице статуса. ` +
    'Как только Click подтвердит оплату, личная ссылка на закрытую группу придёт сюда.',
  statusButton: 'Открыть страницу статуса',
  connectedWaiting:
    'Telegram подключён — как только Click подтвердит оплату, мы пришлём сюда вашу личную ссылку ' +
    'на закрытую группу. ' +
    'Оплатить участие можно на странице статуса, которую вы получили при регистрации.',
  paymentClosed:
    'Ваш Telegram подключён, но регистрация и оплата UCraft Grant Fest уже закрыты, ' +
    'поэтому эту регистрацию больше нельзя оплатить. ' +
    `Если у вас есть вопрос, напишите ${SUPPORT}.`,
  tokenUnknown:
    'Не удалось распознать эту ссылку — возможно, она скопирована не полностью. ' +
    'Откройте её заново со страницы статуса. ' +
    'Если вы ещё не зарегистрировались, воспользуйтесь кнопкой ниже.',
  notRegistered: (handle) =>
    `Мы не нашли регистрацию для @${handle}.\n\n` +
    'Если вы регистрировались с другим именем пользователя, откройте страницу статуса ' +
    'и нажмите кнопку подключения Telegram. ' +
    'Если вы ещё не зарегистрировались, воспользуйтесь кнопкой ниже.',
  noUsername:
    'У вашего аккаунта Telegram нет имени пользователя, поэтому мы не можем найти по нему регистрацию. ' +
    'Откройте страницу статуса и нажмите кнопку подключения Telegram — ' +
    'она напрямую свяжет этот чат с вашей регистрацией.',
  registerButton: 'Страница регистрации',
  tooMany: `Вы запросили слишком много новых ссылок. Пожалуйста, напишите ${SUPPORT} — вам помогут.`,
  tempError:
    'Что-то пошло не так на нашей стороне. Попробуйте ещё раз через несколько минут. ' +
    `Если ошибка повторяется, напишите ${SUPPORT}.`,
  retryButton: 'Попробовать ещё раз',
  help:
    'Это бот UCraft Grant Fest. Как только Click подтвердит вашу оплату, ' +
    'он пришлёт личную ссылку на закрытую группу.\n\n' +
    '/link — получить ссылку на группу\n' +
    '/help — показать это сообщение\n\n' +
    `Вопросы: ${SUPPORT}`,
};

export const BOT_TEXT: Record<Locale, BotText> = { en, uz, ru };

/** The texts for a stored locale, English for anything unexpected in an old record. */
export function textFor(locale: string | null | undefined): BotText {
  return (locale && BOT_TEXT[locale as Locale]) || en;
}

/**
 * The bot's language for somebody with no registration to read it from.
 * Telegram's `language_code` is the app's language, an IETF tag such as
 * `ru` or `pt-br`. Russian-reading neighbours get Russian rather than English.
 */
export function localeFromTelegram(languageCode: string | null | undefined): Locale {
  const base = (languageCode ?? '').toLowerCase().split(/[-_]/)[0];
  if (base === 'uz') return 'uz';
  if (base === 'ru' || base === 'uk' || base === 'be' || base === 'kk' || base === 'ky') return 'ru';
  return 'en';
}

/** "49,000 UZS" · "49 000 so‘m" · "49 000 сум" — number and unit joined by U+00A0. */
export function moneyText(locale: string, amount: number): string {
  const grouped = groupDigits(amount);
  if (locale === 'uz') return `${grouped}\u00A0so‘m`;
  if (locale === 'ru') return `${grouped}\u00A0сум`;
  return `${grouped.replace(/\u00A0/g, ',')}\u00A0UZS`;
}

/** An invite's expiry as the bot prints it: a date and an hour, Tashkent time. */
export function expiryText(locale: string, expiresAt: string): string {
  return gfLongDateTime(locale, new Date(expiresAt));
}
