"""Ekranlar orasida yurish: Ishtirok etish, Profilim, Statistika, Orqaga.

Hamma ekran BITTA xabar ustida almashadi (`edit_message_text`), shuning
uchun suhbat o'nlab xabarga to'lib ketmaydi.

Har bir tugma bosilganda avval ro'yxatdan o'tish tugaganligi tekshiriladi.
Aks holda kanallarga a'zo bo'lmagan odam eski xabardagi tugmani bosib
ichkariga kirib qolishi mumkin edi.
"""
from __future__ import annotations

import logging

from aiogram import Bot, F, Router
from aiogram.filters import Command
from aiogram.types import CallbackQuery, Message

import config
import keyboards as kb
import texts
from db import referrals, users

from . import onboarding, screens

log = logging.getLogger(__name__)

router = Router(name="menu")


async def _gate(query: CallbackQuery, bot: Bot, user) -> bool:
    """Ro'yxatdan o'tish tugamagan bo'lsa — o'sha qadamga qaytaradi."""
    if user is None:
        await screens.ack(query)
        await onboarding.advance(bot, query, query.from_user.id)
        return False
    if not user["captcha_passed"] or not user["subs_ok"]:
        await screens.ack(query)
        await onboarding.advance(bot, query, query.from_user.id)
        return False
    return True


async def _gate_msg(message: Message, bot: Bot, user) -> bool:
    """`_gate` ning buyruqlar uchun ko'rinishi.

    Buni unutish oson va oqibati jiddiy: `/havola` buyrug'i
    `participate_screen` ni chaqiradi, u esa taklif KODINI yaratadi.
    Tekshiruvsiz bu — kanallarga a'zo bo'lmagan odam ham botga kirgan
    zahoti ishlaydigan taklif havolasini olishi demakdir. Butun ro'yxatdan o'tish yo'li chetlab o'tilardi.
    """
    if user is None or not user["captcha_passed"] or not user["subs_ok"]:
        await onboarding.advance(bot, message, message.from_user.id)
        return False
    return True


# ====================================================================== nav
@router.callback_query(F.data == kb.NAV_MAIN)
async def nav_main(query: CallbackQuery, bot: Bot, **data) -> None:
    if not await _gate(query, bot, data.get("user")):
        return
    await screens.ack(query)
    text, markup = await screens.main_screen(query.from_user.id)
    await screens.show(query, text, markup)


@router.callback_query(F.data == kb.NAV_PARTICIPATE)
async def nav_participate(query: CallbackQuery, bot: Bot, **data) -> None:
    if not await _gate(query, bot, data.get("user")):
        return
    await screens.ack(query)
    text, markup = await screens.participate_screen(query.from_user.id)
    await screens.show(query, text, markup)


@router.callback_query(F.data == kb.NAV_PROFILE)
async def nav_profile(query: CallbackQuery, bot: Bot, **data) -> None:
    user = data.get("user")
    if not await _gate(query, bot, user):
        return
    await screens.ack(query)
    # Profil ballari o'zgargan bo'lishi mumkin — eng yangi qatorni olamiz.
    fresh = await users.get(query.from_user.id) or user
    text, markup = await screens.profile_screen(query.from_user.id, fresh)
    await screens.show(query, text, markup)


@router.callback_query(F.data == kb.NAV_STATS)
async def nav_stats(query: CallbackQuery, bot: Bot, **data) -> None:
    if not await _gate(query, bot, data.get("user")):
        return
    await screens.ack(query)
    text, markup = await screens.stats_screen(query.from_user.id)
    await screens.show(query, text, markup)


@router.callback_query(F.data == kb.NAV_BOARD)
async def nav_board(query: CallbackQuery, bot: Bot, **data) -> None:
    """Sayt havolasi .env da bo'lmasa shu ekran ishlaydi."""
    if not await _gate(query, bot, data.get("user")):
        return
    await screens.ack(query)
    text, markup = await screens.board_screen(query.from_user.id)
    await screens.show(query, text, markup)


@router.callback_query(F.data == kb.NAV_RULES)
async def nav_rules_legacy(query: CallbackQuery, bot: Bot, **data) -> None:
    """Qoidalar ekrani olib tashlandi — bu tugma faqat ESKI xabarlarda qoldi.

    Ushlab qolinmasa, Telegram javobsiz callback ustida abadiy
    kutish belgisini aylantiraveradi va odam bot qotib qolgan deb
    o'ylaydi. Shuning uchun jim bosh sahifaga qaytariladi.
    """
    if not await _gate(query, bot, data.get("user")):
        return
    await screens.ack(query)
    text, markup = await screens.main_screen(query.from_user.id)
    await screens.show(query, text, markup)


# ================================================================= buyruqlar
@router.message(Command("menu", "help"))
async def cmd_menu(message: Message, bot: Bot, **data) -> None:
    await onboarding.advance(bot, message, message.from_user.id)


@router.message(Command("havola", "link"))
async def cmd_link(message: Message, bot: Bot, **data) -> None:
    """Tez yo'l: havolani darrov olish. Faqat ro'yxatdan o'tganlar uchun."""
    if not await _gate_msg(message, bot, data.get("user")):
        return
    text, markup = await screens.participate_screen(message.from_user.id)
    await message.answer(text, reply_markup=markup, disable_web_page_preview=True)


@router.message(Command("profil", "profile"))
async def cmd_profile(message: Message, bot: Bot, **data) -> None:
    if not await _gate_msg(message, bot, data.get("user")):
        return
    # Ballar o'zgargan bo'lishi mumkin — eng yangi qatorni olamiz.
    user = await users.get(message.from_user.id)
    if user is None:
        await message.answer(texts.NOT_STARTED)
        return
    text, markup = await screens.profile_screen(message.from_user.id, user)
    await message.answer(text, reply_markup=markup, disable_web_page_preview=True)


@router.message(Command("reyting", "top"))
async def cmd_top(message: Message, bot: Bot, **data) -> None:
    if not await _gate_msg(message, bot, data.get("user")):
        return
    if config.WEBSITE_URL:
        # Havolaga taklif kodi qo'shiladi — sayt shu kod orqali odamga
        # o'z o'rnini ko'rsatadi. "Liderlar" tugmasidagi havola bilan
        # bir xil bo'lishi shart, aks holda buyruq bilan kirgan odam
        # uzun ro'yxatdan o'zini qidirib o'tirardi.
        #
        # Kod shu yerda YARATILISHI mumkin, shuning uchun `WEBSITE_URL`
        # avval tekshiriladi: sayt yo'q bo'lsa, keraksiz kod ham
        # yaratilmaydi.
        code = await referrals.get_or_create_code(message.from_user.id)
        await message.answer(texts.BOARD_LINK.format(url=config.leaderboard_url(code)))
        return
    text, markup = await screens.board_screen(message.from_user.id)
    await message.answer(text, reply_markup=markup, disable_web_page_preview=True)


# ============================================================== oxirgi to'siq
@router.message(F.text)
async def fallback(message: Message, bot: Bot, **data) -> None:
    """Bot suhbatlashmaydi. Har qanday matnga asosiy ekranni ko'rsatamiz.

    Bu handler ENG OXIRIDA turishi shart — aks holda admin
    buyruqlarini yutib yuboradi.
    """
    await onboarding.advance(bot, message, message.from_user.id)


@router.message()
async def fallback_media(message: Message, **data) -> None:
    """Rasm, stiker, ovozli xabar — javob bermaymiz, faqat yo'l ko'rsatamiz."""
    await message.answer(texts.NOT_STARTED)
