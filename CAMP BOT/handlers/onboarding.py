"""Ro'yxatdan o'tish yo'li: obuna -> asosiy ekran.

Bitta muhim qaror: **taklif qatori onboardingdan OLDIN yoziladi.** Odam
havolani bosgan zahoti kim kimni taklif qilgani bazaga tushadi. Shu
sababli bot qayta ishga tushsa ham, odam ikki kun yo'qolib ketib keyin
qaytsa ham, taklif yo'qolmaydi.

Har bir qadam `advance()` funksiyasidan o'tadi. Foydalanuvchi qayerda
to'xtagan bo'lsa, o'sha yerdan davom etadi — hech qanday "sehrli holat"
saqlanmaydi.
"""
from __future__ import annotations

import logging

from aiogram import Bot, F, Router
from aiogram.enums import ChatMemberStatus
from aiogram.filters import CommandObject, CommandStart
from aiogram.types import CallbackQuery, ChatMember, Chat, ChatMemberUpdated, Message

import config
import keyboards as kb
import notify
import texts
from antifraud import ids, probes, scoring, sweeper, velocity
from db import referrals, stats, users

from . import screens

log = logging.getLogger(__name__)

router = Router(name="onboarding")


# ======================================================================
#  /start
# ======================================================================
@router.message(CommandStart(deep_link=True))
async def start_with_link(message: Message, command: CommandObject,
                          bot: Bot, **data) -> None:
    await _start(message, (command.args or "").strip(), bot, data)


@router.message(CommandStart())
async def start_plain(message: Message, bot: Bot, **data) -> None:
    await _start(message, "", bot, data)


async def _start(message: Message, payload: str, bot: Bot, data: dict) -> None:
    uid = message.from_user.id
    user = data.get("user") or await users.get(uid)
    is_new = bool(data.get("is_new_user"))

    await ids.record_sighting(uid)

    if payload:
        await _attach_referral(message, payload, uid, user, is_new, bot)

    await advance(bot, message, uid)


async def _attach_referral(message: Message, payload: str, uid: int,
                           user, is_new: bool, bot: Bot) -> None:
    """Havolani egasiga bog'laydi va taklif qatorini yaratadi."""
    code = payload.strip().upper()

    # Eski uslubdagi `?start=<user_id>` havolalar qabul qilinmaydi.
    # Ular bilan raqib sizning havolangizga ataylab soxta hisoblarni
    # yuborib, sizni bloklatib qo'yishi mumkin edi.
    if code.isdigit():
        await message.answer(texts.LINK_EXPIRED)
        return

    inviter_id = await referrals.code_owner(code)
    if inviter_id is None:
        await message.answer(texts.LINK_INVALID)
        return

    if inviter_id == uid:
        await message.answer(texts.SELF_REFERRAL)
        return

    if not config.contest_is_open():
        await message.answer(texts.CONTEST_CLOSED)
        return

    if await users.is_banned(inviter_id):
        await message.answer(texts.LINK_INVALID)
        return

    existing = await referrals.by_invitee(uid)
    if existing is not None:
        await message.answer(texts.ALREADY_REFERRED)
        return

    # Botdan allaqachon to'liq foydalanayotgan odam keyin havola bossa,
    # bu taklif hisoblanmaydi — aks holda mavjud foydalanuvchilarni
    # o'z havolangizga yuborib ball yig'ish mumkin bo'lardi.
    fresh = is_new or not user["captcha_passed"]
    if not fresh:
        await message.answer(texts.ALREADY_REFERRED)
        return

    row = await referrals.create(inviter_id, uid, code)
    if row is None:
        await message.answer(texts.ALREADY_REFERRED)
        return
    log.info("Taklif yaratildi: %s -> %s (%s)", inviter_id, uid, code)


# ======================================================================
#  Yo'l boshqaruvchisi
# ======================================================================
async def _render(bot: Bot, event: Message | CallbackQuery | None, uid: int,
                  text: str, markup: object) -> None:
    """Ekranni ko'rsatadi.

    `event` bo'lsa — o'sha xabar tahrirlanadi yoki javob beriladi, ya'ni
    suhbat bitta xabar ustida qoladi. `None` bo'lsa — foydalanuvchi hech
    narsa bosmagan, bot uni o'zi qidirib topgan (kanalga qo'shilganini
    ko'rgan), shuning uchun yangi xabar yuboriladi.

    `notify.send` ataylab: u yetib bormagan xabarni jimgina yutmaydi,
    sababini `users.liveness` ga yozadi — o'chirilgan yoki botni bloklagan
    hisob shu yerdan bilinadi.
    """
    if event is None:
        await notify.send(bot, uid, text, markup)
        return
    await screens.show(event, text, markup)


async def advance(bot: Bot, event: Message | CallbackQuery | None, uid: int) -> None:
    """Foydalanuvchini keyingi qadamga o'tkazadi.

    `event=None` — chaqiruv foydalanuvchining harakatidan emas, kanaldagi
    a'zolik o'zgarishidan kelgan. Bunda tahrirlanadigan xabar yo'q.
    """
    user = await users.get(uid)
    if user is None:
        return

    # --- 1-qadam: birinchi ko'rishni belgilaymiz
    #
    # Ilgari bu yerda matematik captcha turardi. U OLIB TASHLANDI. Bot
    # baribir uch kanalga obunani talab qiladi, har bir taklifni tanlov
    # oxirigacha qayta-qayta tekshiradi va o'chirilgan yoki obunadan
    # chiqqan hisob uchun ballni qaytarib oladi — captcha esa faqat
    # haqiqiy odamni bir qadam sekinlashtirardi.
    #
    # `captcha_passed` ustuni ATAYLAB saqlanib qoldi va endi "birinchi
    # qadamdan o'tdi" degan ma'noni bildiradi. Uni olib tashlab
    # bo'lmasdi: `_attach_referral` aynan shu bayroq orqali botdan
    # ALLAQACHON foydalanayotgan odamni yangi kelganidan ajratadi, aks
    # holda mavjud foydalanuvchilarni o'z havolangizga yuborib ball
    # yig'sa bo'lardi. Shuning uchun u referal bog'langandan KEYIN —
    # ya'ni aynan shu yerda — qo'yiladi.
    first_time = not user["captcha_passed"]
    if first_time:
        await users.set_captcha_passed(uid)

    # --- 2-qadam: majburiy obuna
    if not user["subs_ok"]:
        result = await probes.probe_subscription(bot, uid)
        await users.set_subscription(uid, result.ok, result.missing_keys)
        if result.unchecked:
            log.error("Tekshirib bo'lmagan kanallar: %s",
                      [ch.key for ch in result.unchecked])
        if not result.ok:
            # Salomlashish faqat BIRINCHI ekranga qo'shiladi. Ilgari uni
            # captcha xabari aytardi; captcha ketgach, odam botni ochishi
            # bilan ko'radigan birinchi matn shu bo'lib qoldi.
            body = f"{texts.WELCOME}\n\n{texts.SUBSCRIBE}" if first_time else texts.SUBSCRIBE
            await _render(bot, event, uid, body, kb.subscribe(result.missing))
            return

    # --- tayyor
    await _finish(bot, uid)
    text, markup = await screens.main_screen(uid)
    await _render(bot, event, uid, text, markup)


# ======================================================================
#  1. Majburiy obuna — botning yagona to'sig'i
# ======================================================================
@router.callback_query(F.data.in_({kb.SUBS_CHECK, kb.REF_RECHECK}))
async def on_check_subscription(query: CallbackQuery, bot: Bot, **data) -> None:
    uid = query.from_user.id
    result = await probes.probe_subscription(bot, uid)
    await users.set_subscription(uid, result.ok, result.missing_keys)

    if not result.ok:
        await screens.ack(query, "❌ Hali hamma kanalga a'zo bo'lmadingiz", show_alert=True)
        channels = "\n".join(f"• {ch.label}" for ch in result.missing)
        await screens.show(query, texts.SUBSCRIBE_MISSING.format(channels=channels),
                           kb.subscribe(result.missing))
        return

    await screens.ack(query, "✅")

    # Obunani tiklagan bo'lsa — to'xtatilgan ballarni qaytaramiz.
    if query.data == kb.REF_RECHECK:
        await resettle(bot, uid)

    await advance(bot, query, uid)


async def resettle(bot: Bot, uid: int) -> None:
    """Obuna tiklandi — to'xtatilgan yoki kutishda qolgan ballni qaytaramiz.

    Ikkalasi ham chaqiriladi, chunki qatorning qaysi holatda ekani
    oldindan ma'lum emas; ikkalasi ham o'z holatidan boshqasida jimgina
    qaytadi, shuning uchun keraksiz chaqiruv zarar qilmaydi.
    """
    await _restore_after_resubscribe(bot, uid)
    await _settle_after_resubscribe(bot, uid)


async def _restore_after_resubscribe(bot: Bot, uid: int) -> None:
    ref = await referrals.by_invitee(uid)
    if ref is None or ref["status"] != "suspended":
        return
    if not await referrals.restore(int(ref["id"])):
        return
    total = (await referrals.counts(int(ref["inviter_id"])))["confirmed"]
    await notify.send(bot, uid, texts.REF_RESTORED)
    await notify.send(
        bot, int(ref["inviter_id"]),
        texts.REF_CONFIRMED.format(total=total),
    )


# ======================================================================
async def _settle_after_resubscribe(bot: Bot, uid: int) -> None:
    """Obunani tikladi, lekin ball hali BERILMAGAN edi.

    Kanaldan chiqib ketgan odamning kutishdagi taklifini sweeper 24
    soatga suradi (`SUSPEND_GRACE_SECONDS`) — bu ball OLIB QO'YISHNI
    kechiktirish uchun, ya'ni odamning foydasiga. Lekin u obunani
    tiklagandan keyin o'sha bir kunni kutib o'tirishi mantiqsiz:
    shart bajarildi, ball hozir berilishi kerak.

    `_restore_after_resubscribe` dan farqi shu: u ALLAQACHON BERILGAN
    va keyin to'xtatilgan ballni qaytaradi (`status='suspended'`), bu
    esa hali berilmaganini beradi (`status='pending'`). Ikkalasi ham
    chaqiriladi, chunki qaysi holat ekani oldindan ma'lum emas.
    """
    ref = await referrals.by_invitee(uid)
    if ref is None or ref["status"] != "pending":
        return
    if ref["stage"] != referrals.STAGE_ESCROW:
        return
    await referrals.clear_hold(int(ref["id"]), "qayta obuna bo'ldi")
    await sweeper.settle_now(bot, int(ref["id"]))


# ======================================================================
#  Yakuniy qadam — taklifni kutish davriga qo'yish
# ======================================================================
async def _finish(bot: Bot, uid: int) -> None:
    """Onboarding tugadi. Taklif bo'lsa — uni tekshiruvga qo'yamiz."""
    ref = await referrals.by_invitee(uid)
    if ref is None or ref["status"] != "pending" or ref["stage"] == referrals.STAGE_ESCROW:
        return

    inviter_id = int(ref["inviter_id"])

    # Belgilarni yig'amiz
    await scoring.refresh_photo(bot, uid)
    await scoring.refresh_age(uid)
    score = await scoring.compute_and_store(uid)
    speed = await velocity.check(inviter_id)

    log.info("Onboarding tugadi: %s (ishonch=%s, yo'nalish=%s, tezlik=%s)",
             uid, score.value, score.route, speed.level)

    # Ishonch balli ham, tezlik ham HECH KIMNI TO'SMAYDI va HECH KIMNI
    # KUTDIRMAYDI — ikkalasi ham faqat jurnalga yoziladi va admin
    # ekranida ko'rinadi. Yagona to'siq — kanallarga obuna, u shu
    # yergacha o'tildi. `speed.hold_seconds` ham nol, chunki
    # `HOLD_EXTENDED_SECONDS` nolga tushirilgan.
    hold = config.HOLD_SECONDS

    if await referrals.enter_escrow(int(ref["id"]), hold) is None:
        return  # boshqa oqim allaqachon o'tkazib yuborgan — ikki marta xabar bermaymiz

    if score.route == scoring.ROUTE_REJECT:
        # Ball baribir beriladi — bu faqat admin uchun belgi.
        await users.log_fraud("low_trust", user_id=uid, related_id=inviter_id,
                              referral_id=int(ref["id"]), severity=3,
                              detail=score.explain())
    if not speed.is_clean:
        await users.log_fraud(f"velocity_{speed.level}", user_id=inviter_id, severity=2,
                              detail=f"soatiga {speed.per_hour}, kuniga {speed.per_day}")

    invitee = await users.get(uid)
    await notify.send(
        bot, inviter_id,
        texts.REF_NEW.format(
            name=stats.safe(stats.display_name(invitee)) if invitee else "Yangi do'st",
            points=ref["points"],
        ),
    )
    if speed.notify:
        await notify.send(bot, inviter_id,
                          texts.VELOCITY_WARN.format(count=speed.per_hour))

    if hold == 0:
        # Qator allaqachon tekshiruvga tayyor, lekin fon aylanmasi har 60
        # soniyada bir marta ishlaydi. O'sha bir daqiqani kutmaymiz.
        #
        # Joyi bejiz emas — bu chaqiruv barcha xabarlardan KEYIN turadi.
        # `settle_now` tekshiruvdan o'tsa darrov "tasdiqlandi" xabarini
        # yuboradi; yuqoriroqqa qo'yilsa, odam "ball tasdiqlandi" ni
        # "yangi do'st qo'shildi" dan OLDIN o'qib, voqealarni teskari
        # tartibda ko'rgan bo'lardi.
        #
        # Javobi ataylab tekshirilmaydi: `False` — bu xato emas, shunchaki
        # "hozir hal bo'lmadi" degani, va bunday qator kutishda qolib,
        # keyingi aylanmada odatdagidek ko'riladi.
        await sweeper.settle_now(bot, int(ref["id"]))


# ======================================================================
#  Kanalga qo'shilishni AVTOMATIK ushlash
# ======================================================================
# Ilgari bu yerda hech narsa yo'q edi va oqim ko'pincha shunday tugardi:
# odam kanalga a'zo bo'ladi, lekin botga qaytib "✅ Tekshirish" tugmasini
# bosmaydi — chunki bosish kerakligini bilmaydi. Shart bajarilgan, ball
# esa berilmagan; taklif qilgan odam "balim qo'shilmadi" deb yuradi. Eng
# ko'p kelgan shikoyat shu edi va u kutish muddatiga aloqador emas —
# kutish allaqachon nolga tushirilgan (`config.HOLD_SECONDS`). Sabab
# aynan bosilmagan tugma edi.
#
# Bot majburiy kanallarning hammasida ADMIN — `bot.preflight` shusiz ishga tushirmaydi —
# shuning uchun Telegram unga har bir a'zolik o'zgarishini `chat_member`
# yangilanishi qilib yuboradi. Endi tugma shart emas: odam oxirgi kanalga
# qo'shilgan zahoti bot buni o'zi ko'radi, obunani tekshiradi va taklifni
# tasdiqlaydi.
#
# Tugma OLIB TASHLANMADI, chunki bu yo'l hamma holatni qoplamaydi:
#   • bot o'chib turgan paytdagi qo'shilishlar — Telegram `chat_member`
#     navbatini saqlamaydi, ya'ni o'sha yangilanishlar yo'qoladi;
#   • odam kanalga botni ochishdan OLDIN qo'shilgan bo'lsa — yangilanish
#     kelganda bazada uning qatori hali yo'q.
# Ya'ni bu qo'shimcha yo'l, almashtirish emas.
#
# MIDDLEWARE YO'Q. `bot.build_dispatcher` throttle va user middleware'ni
# faqat `message` va `callback_query` kuzatuvchilariga qo'yadi, `chat_member`
# ga emas — va bu ATAYLAB: `UserMiddleware` har bir yangilanishda
# `users.ensure` chaqiradi, ya'ni kanalga qo'shilgan HAR BIR odam uchun
# baza qatori yaratardi. Shunda kanalga kirgan mingta odam botni ochmasdan
# turib "ishtirokchi" bo'lib hisoblanardi va statistika yolg'on ko'rsatardi.
# Shu sababli quyida `data["user"]` yo'q va qator o'zimiz o'qiymiz.
_REQUIRED_CHAT_KEYS = {str(ch.check_id).lower().lstrip("@") for ch in config.CHANNELS}


def _is_required_chat(chat: Chat) -> bool:
    """Yangilanish bizning majburiy kanalimizdan keldimi?

    .env da kanal ikki xil yozilishi mumkin: `@nom` yoki `-100...` raqami.
    Telegram esa yangilanishda ikkalasini ham beradi. Shuning uchun har
    ikkalasi solishtiriladi — aks holda `@nom` bilan sozlangan kanalning
    yangilanishi (unda `chat.id` raqam bo'ladi) e'tiborsiz qolardi va
    avtomatik tasdiqlash o'sha kanal uchun jimgina ishlamasdi.
    """
    ident = {str(chat.id)}
    if chat.username:
        ident.add(chat.username.lower())
    return bool(ident & _REQUIRED_CHAT_KEYS)


def _is_member(member: ChatMember) -> bool:
    """A'zolikning ta'rifi — `probes.probe_subscription` dagi bilan bir xil.

    Ikkinchi ta'rif yozilmaydi: `restricted` holatidagi odam ham `is_member`
    rost bo'lsa kanalda hisoblanadi, va bu qoida bir joyda o'zgarib,
    ikkinchisida qolib ketmasligi kerak.
    """
    if member.status in probes.MEMBER_STATUSES:
        return True
    return (member.status == ChatMemberStatus.RESTRICTED
            and bool(getattr(member, "is_member", False)))


@router.chat_member()
async def on_channel_membership(event: ChatMemberUpdated, bot: Bot) -> None:
    """Odam majburiy kanalga qo'shildi — obunani o'zimiz tekshiramiz."""
    if not _is_required_chat(event.chat):
        return
    # Faqat "a'zo bo'ldi" o'tishi. Chiqib ketish sweeper ishi, holatning
    # ichki o'zgarishi (masalan a'zo -> admin) esa yangi ma'lumot bermaydi.
    if _is_member(event.old_chat_member) or not _is_member(event.new_chat_member):
        return

    tg = event.new_chat_member.user
    if tg.is_bot:
        return

    user = await users.get(tg.id)
    if user is None:
        return  # botni hali ochmagan — yuqoridagi izohga qarang
    if user["status"] == "banned":
        return
    if user["subs_ok"]:
        return  # allaqachon o'tgan; qolgan ikki kanal uchun so'rov sarflamaymiz

    result = await probes.probe_subscription(bot, tg.id)
    if result.unchecked:
        # Kamida bitta kanalni tekshirib bo'lmadi (Telegram 429 berdi yoki
        # bot o'sha kanalda admin emas). Bunday paytda `ok` rost bo'lib
        # ko'rinishi mumkin — tekshirilmagan kanal "yetishmayotgan" deb
        # belgilanmaydi — va biz odamni "hammasiga a'zo" deb yozib
        # qo'yardik. Hech narsa qilmaymiz: tugma ham, sweeper ham joyida.
        log.info("Avtomatik tekshiruv to'liq bo'lmadi (%s): %s",
                 tg.id, [ch.key for ch in result.unchecked])
        return

    await users.set_subscription(tg.id, result.ok, result.missing_keys)
    if not result.ok:
        return  # boshqa kanallar qoldi — u yerga qo'shilganda yana kelamiz

    log.info("Obuna avtomatik tasdiqlandi: %s (kanal %s)", tg.id, event.chat.id)
    await notify.send(bot, tg.id, texts.SUBSCRIBE_OK)
    # Tugma bosilganidagi bilan bir xil ikki qadam. Ikkalasi ham o'z
    # holatidan boshqasida jim qaytadi, shuning uchun shartsiz chaqiriladi:
    # bu yerda odam yangi kelganmi yoki obunasini tiklaganmi — bilinmaydi.
    await resettle(bot, tg.id)
    # Tugma bilan bir vaqtda ishlashi xavfsiz: `_finish` ichidagi
    # `referrals.enter_escrow` bitta shartli UPDATE, ikkinchi urinish
    # `None` qaytaradi va xabar takrorlanmaydi. Eng yomoni — asosiy ekran
    # ikki marta yuboriladi.
    await advance(bot, None, tg.id)


# ======================================================================
@router.my_chat_member()
async def on_bot_membership(event: ChatMemberUpdated) -> None:
    """Botning O'ZI qayergadir qo'shildi yoki olindi — chat raqamini yozadi.

    Ikkita ish qiladi.

    1. Yopiq kanalni majburiy qilishga imkon beradi. Bunday kanalning
       `@username` i yo'q, `.env` ga esa `-100...` raqami kerak. Raqamni
       taklif havolasidan olib bo'lmaydi: Bot API `t.me/+hash` ni chat
       nomi sifatida qabul qilmaydi, bot esa havola orqali o'zi qo'shila
       olmaydi. Bot admin qilingan paytda Telegram aynan shu yangilanishni
       yuboradi — raqam logga tushadi va uni `.env` ga ko'chirish kifoya.

    2. Bot majburiy kanaldan chiqarib yuborilsa yoki adminlikdan
       tushirilsa — buni KO'RSATADI. Bunday paytda `get_chat_member`
       xato qaytaradi, `probes.probe_subscription` kanalni
       "tekshirilmagan" deb belgilaydi va hech kim obuna qadamidan
       o'ta olmaydi. Bu jimgina sodir bo'lardi: odamlar "a'zo bo'ldim,
       lekin bot ko'rmayapti" deb yozguncha bilinmasdi.

    Faqat yozadi, hech narsani o'zgartirmaydi.
    """
    status = event.new_chat_member.status
    admin = status in (ChatMemberStatus.ADMINISTRATOR, ChatMemberStatus.CREATOR)
    required = _is_required_chat(event.chat)

    line = ("Bot holati o'zgardi: chat_id=%s nomi=%r turi=%s holat=%s "
            "majburiy_kanal=%s")
    args = (event.chat.id, event.chat.title, event.chat.type, status, required)

    if required and not admin:
        # Eng xavfli holat: majburiy kanalda adminlik yo'qoldi.
        log.error(line + "  <-- OBUNA TEKSHIRUVI ISHLAMAYDI", *args)
    else:
        log.warning(line, *args)
