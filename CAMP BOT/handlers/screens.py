"""Ekranlarni tayyorlaydigan funksiyalar.

Bu yerda router yo'q — faqat "matn + tugmalar" tayyorlanadi. Shu sababli
`menu.py` ham, `onboarding.py` ham bir xil ekranni ko'rsata oladi va
fayllar bir-birini aylanma import qilmaydi.
"""
from __future__ import annotations

import logging

import aiosqlite
from aiogram.exceptions import TelegramAPIError, TelegramBadRequest
from aiogram.types import CallbackQuery, Message

import config
import keyboards as kb
import texts
from db import referrals, stats

log = logging.getLogger(__name__)

MEDALS = ["🥇", "🥈", "🥉"]


def _rank_text(rank: int | None) -> str:
    return str(rank) if rank else "—"


# ----------------------------------------------------------------- ekranlar
async def main_screen(user_id: int) -> tuple[str, object]:
    return texts.MAIN, kb.main_menu()


async def participate_screen(user_id: int) -> tuple[str, object]:
    code = await referrals.get_or_create_code(user_id)
    link = config.ref_link(code)
    return texts.PARTICIPATE.format(link=link), kb.participate(link, code)


async def profile_screen(user_id: int, user: aiosqlite.Row) -> tuple[str, object]:
    code = await referrals.get_or_create_code(user_id)
    link = config.ref_link(code)
    summary = await stats.user_summary(user_id)

    pending_line = ""
    if summary["pending"]:
        pending_line = texts.PROFILE_PENDING_LINE.format(
            count=summary["in_review"]
        )

    text = texts.PROFILE.format(
        name=stats.safe(stats.display_name(user)),
        pending_line=pending_line,
        referrals=summary["confirmed"],
        rank=_rank_text(summary["rank"]),
        link=link,
    )
    return text, kb.profile(link, code)


async def stats_screen(user_id: int) -> tuple[str, object]:
    # Kod bu ekranda ko'rinmaydi, lekin "Liderlar" tugmasi uni saytga
    # olib boradi — sayt shu kod orqali odamning o'z o'rnini ko'rsatadi.
    # Bu chaqiruv kod bo'lmasa uni YARATADI, shuning uchun ekran faqat
    # ro'yxatdan o'tgan odamga ochilishi shart (menu.py dagi `_gate`).
    code = await referrals.get_or_create_code(user_id)
    totals = await stats.totals()
    summary = await stats.user_summary(user_id)
    rank = summary["rank"]

    if rank and rank <= config.PRIZE_PLACES:
        motivation = texts.STATS_TOP.format(places=config.PRIZE_PLACES)
    elif rank and rank <= config.PRIZE_PLACES * 3:
        motivation = texts.STATS_CLOSE.format(places=config.PRIZE_PLACES)
    else:
        motivation = texts.STATS_FAR.format(places=config.PRIZE_PLACES)

    text = texts.STATS.format(
        participants=totals["participants"],
        referrals=totals["confirmed"],
        days=config.days_left(),
        deadline=config.fmt_dt(config.CONTEST_END),
        rank=_rank_text(rank),
        my_referrals=summary["confirmed"],
        motivation=motivation,
    )
    return text, kb.stats(code)


async def board_screen(user_id: int) -> tuple[str, object]:
    """Sayt tayyor bo'lmaganda bot ichida ko'rsatiladigan reyting."""
    rows = await stats.leaderboard(config.INBOT_LEADERBOARD_SIZE)
    if not rows:
        return texts.BOARD_EMPTY, kb.board()

    lines = [texts.BOARD_HEADER.format(n=len(rows))]
    for i, row in enumerate(rows, start=1):
        medal = MEDALS[i - 1] if i <= 3 else f"<b>{i}.</b>"
        lines.append(texts.BOARD_ROW.format(
            medal=medal,
            name=stats.safe(stats.display_name(row, mask=True)),
            referrals=row["referrals"],
        ))

    rank = await stats.rank_of(user_id)
    if rank and rank > len(rows):
        summary = await stats.user_summary(user_id)
        lines.append(texts.BOARD_YOU.format(rank=rank, referrals=summary["confirmed"]))

    return "\n".join(lines), kb.board()


# ------------------------------------------------------------- yuborish
async def _send_new(query: CallbackQuery, text: str, markup: object) -> None:
    """Eski xabarni tahrirlab bo'lmaganda — yangi xabar yuboradi.

    `query.message` o'rniga to'g'ridan-to'g'ri `bot.send_message` ishlatiladi,
    chunki bu funksiya aynan xabar obyekti yaroqsiz bo'lgan holat uchun.
    """
    bot = query.bot
    if bot is None or query.message is None:
        return
    try:
        await bot.send_message(query.message.chat.id, text, reply_markup=markup,
                               disable_web_page_preview=True)
    except TelegramAPIError as exc:
        # Odam botni bloklagan yoki hisobini o'chirgan bo'lishi mumkin.
        # Bu yerda qiladigan ish yo'q — sweeper buni o'zi aniqlaydi.
        log.warning("Yangi xabar yuborilmadi (%s): %s", query.from_user.id, exc)


async def ack(query: CallbackQuery, text: str | None = None,
              show_alert: bool = False) -> None:
    """Tugma bosilganini tasdiqlaydi — tasdiqlay olmasa ham yiqilmaydi.

    Nega kerak: 21-avgust kuni noutbukning interneti olti daqiqaga uzilib
    qoldi. Aloqa tiklanganda Telegram navbatda turgan bosishni yubordi,
    lekin `callback_query` ning umri qisqa va u eskirgan edi. Natijada
    `query.answer()` "query is too old" xatosini otdi — VA HANDLER
    O'SHA YERDA TO'XTADI. Har bir ekranda tasdiq ishning boshida turadi,
    ya'ni `screens.show` gacha yetib bormadi: odam tugmani bosdi, xato
    logga tushdi, ekranda esa hech narsa o'zgarmadi.

    Bu ayniqsa "✅ Tekshirish" tugmasi uchun yomon: avtomatik tasdiqlash
    ishlamagan holatlar uchun aynan o'sha tugma zaxira yo'l bo'lib turadi
    (`onboarding.on_channel_membership` izohiga qarang), va zaxira yo'l
    tarmoq uzilganidan keyin ishlamay qolardi.

    Tasdiqning o'zi bezak: u faqat tugmadagi aylanuvchi belgini o'chiradi.
    Shuning uchun uni yutib yuborish xavfsiz, ishni to'xtatish esa emas.
    `TelegramAPIError` — eng keng sinf ataylab: eskirgan so'rov ham,
    tarmoq uzilishi ham, flood-wait ham bir xil natija berishi kerak —
    ish davom etsin.
    """
    try:
        await query.answer(text, show_alert=show_alert)
    except TelegramAPIError as exc:
        log.info("Tugma tasdig'i o'tmadi (%s): %s", query.from_user.id, exc)


async def show(event: Message | CallbackQuery, text: str, markup: object) -> None:
    """Callback bo'lsa — shu xabarni tahrirlaydi, aks holda yangisini yuboradi.

    Suhbat xabarlarga to'lib ketmasligi uchun bitta xabar ustida ishlaymiz.
    """
    if isinstance(event, CallbackQuery):
        message = event.message
        if message is None:
            return

        # `InaccessibleMessage` — bot endi ko'ra olmaydigan xabar (o'chirilgan
        # yoki 48 soatdan eski). Telegram callback'ni baribir yuboradi.
        #
        # aiogram'da `InaccessibleMessage` `Message` ning avlodi EMAS: ikkalasi
        # ham `MaybeInaccessibleMessage` dan keladi, lekin unda `edit_text`,
        # `answer`, `delete` metodlari umuman yo'q. Ya'ni quyidagi
        # `message.edit_text(...)` `AttributeError` bilan yiqilardi va uni
        # `TelegramBadRequest` ushlay olmasdi. Tanlov 5 kun davom etadi —
        # odam uch kun oldingi xabardagi tugmani bosishi mutlaqo oddiy hol.
        if not isinstance(message, Message):
            await _send_new(event, text, markup)
            return

        try:
            await message.edit_text(text, reply_markup=markup,
                                    disable_web_page_preview=True)
            return
        except TelegramBadRequest as exc:
            low = (exc.message or "").lower()
            if "message is not modified" in low:
                return
            if "no text in the message" in low or "message can't be edited" in low:
                # Oldingi xabar rasm edi — tahrirlab bo'lmaydi, yangisini yuboramiz.
                try:
                    await message.delete()
                except TelegramBadRequest:
                    pass
                await message.answer(text, reply_markup=markup,
                                     disable_web_page_preview=True)
                return
            log.warning("Xabarni tahrirlab bo'lmadi: %s", exc.message)
            await message.answer(text, reply_markup=markup,
                                 disable_web_page_preview=True)
            return

    await event.answer(text, reply_markup=markup, disable_web_page_preview=True)
