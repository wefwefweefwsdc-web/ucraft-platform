"""Promo post — rasm + matn, ichida foydalanuvchining shaxsiy havolasi.

Foydalanuvchi shu postni do'stlariga, guruhlarga yoki storyga yuboradi.
Post ALOHIDA xabar bo'lib keladi (menyu xabari tahrirlanmaydi), chunki
uni forward qilish kerak.

Rasm har safar diskdan yuklanmaydi: Telegram birinchi yuborishdan keyin
`file_id` beradi, keyingi safar shu id yuboriladi. 10 000 ta foydalanuvchi
bo'lsa, bu 10 000 ta fayl yuklashning oldini oladi.
"""
from __future__ import annotations

import logging

from aiogram import Bot, F, Router
from aiogram.exceptions import TelegramBadRequest
from aiogram.types import CallbackQuery, FSInputFile

import config
import keyboards as kb
import texts
from db import core, referrals

from . import screens

log = logging.getLogger(__name__)

router = Router(name="promo")

KV_FILE_ID = "promo_file_id"
CAPTION_LIMIT = 1024

_file_id: str | None = None


async def _cached_file_id() -> str | None:
    global _file_id
    if _file_id is None:
        _file_id = await core.kv_get(KV_FILE_ID)
    return _file_id


async def _remember(file_id: str) -> None:
    global _file_id
    if file_id and file_id != _file_id:
        _file_id = file_id
        await core.kv_set(KV_FILE_ID, file_id)


async def _forget() -> None:
    """Kesh eskirgan bo'lsa tozalaymiz (masalan, bot tokeni almashgan)."""
    global _file_id
    _file_id = None
    await core.write("DELETE FROM kv WHERE k=?", (KV_FILE_ID,))


def _photo_source(file_id: str | None):
    """Kesh bo'lsa — file_id, bo'lmasa diskdagi fayl."""
    if file_id:
        return file_id
    if config.PROMO_PHOTO.exists():
        return FSInputFile(config.PROMO_PHOTO)
    return None


@router.callback_query(F.data == kb.NAV_PROMO)
async def send_promo(query: CallbackQuery, bot: Bot, **data) -> None:
    uid = query.from_user.id
    await screens.ack(query)

    code = await referrals.get_or_create_code(uid)
    link = config.ref_link(code)
    caption = texts.PROMO.format(link=link)

    photo = _photo_source(await _cached_file_id())

    if photo is None:
        # Rasm yo'q — post baribir ketadi, faqat matn ko'rinishida.
        log.error("Promo rasm topilmadi: %s", config.PROMO_PHOTO)
        # `query.message.answer` emas, `bot.send_message`: tugma eski xabarda
        # bosilgan bo'lsa Telegram `InaccessibleMessage` yuboradi va unda
        # `answer` metodi yo'q (`AttributeError`). uid bilan yuborish
        # har doim ishlaydi.
        await bot.send_message(uid, caption, disable_web_page_preview=True)
        await bot.send_message(uid, texts.PROMO_HINT, reply_markup=kb.promo_sent(link))
        return

    try:
        sent = await _send(bot, uid, photo, caption)
    except TelegramBadRequest as exc:
        low = (exc.message or "").lower()
        if "wrong file identifier" in low or "wrong remote file" in low:
            log.warning("Promo file_id eskirgan, fayl qaytadan yuklanadi")
            await _forget()
            source = _photo_source(None)
            if source is None:
                raise
            sent = await _send(bot, uid, source, caption)
        else:
            raise

    if sent and sent.photo:
        await _remember(sent.photo[-1].file_id)

    await bot.send_message(uid, texts.PROMO_HINT, reply_markup=kb.promo_sent(link),
                           disable_web_page_preview=True)


async def _send(bot: Bot, uid: int, photo, caption: str):
    """Matn 1024 belgidan uzun bo'lsa, rasm va matn alohida ketadi."""
    if len(caption) <= CAPTION_LIMIT:
        return await bot.send_photo(chat_id=uid, photo=photo, caption=caption)
    sent = await bot.send_photo(chat_id=uid, photo=photo)
    await bot.send_message(uid, caption, disable_web_page_preview=True)
    return sent


async def warm_cache(bot: Bot) -> None:
    """Ixtiyoriy: birinchi foydalanuvchi kutib qolmasligi uchun oldindan
    yuborib, `file_id` ni olib qo'yamiz. Faqat admin bo'lsa ishlaydi."""
    if await _cached_file_id() or not config.ADMIN_IDS:
        return
    if not config.PROMO_PHOTO.exists():
        log.error("Promo rasm topilmadi: %s", config.PROMO_PHOTO)
        return
    admin = next(iter(config.ADMIN_IDS))
    try:
        sent = await bot.send_photo(
            chat_id=admin, photo=FSInputFile(config.PROMO_PHOTO),
            caption="🖼 Promo rasm keshga olindi (bu xabarni o'chirsangiz bo'ladi).",
            disable_notification=True,
        )
    except Exception as exc:  # noqa: BLE001 — kesh ishlamasa ham bot ishlayveradi
        log.warning("Promo keshini tayyorlab bo'lmadi: %s", exc)
        return
    if sent.photo:
        await _remember(sent.photo[-1].file_id)
        log.info("Promo rasm keshga olindi")
