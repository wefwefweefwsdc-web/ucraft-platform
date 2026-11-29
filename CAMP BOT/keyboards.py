"""Barcha tugmalar shu yerda.

Callback nomlari qisqa va bir xil ko'rinishda:
    nav:<ekran>     — ekranlar orasida yurish
    subs:check      — obunani tekshirish
    ref:recheck     — obunani tiklagandan keyin qayta tekshirish
"""
from __future__ import annotations

from urllib.parse import quote

from aiogram.types import (
    InlineKeyboardButton,
    InlineKeyboardMarkup,
    ReplyKeyboardRemove,
)

import config
import texts

# ---------------------------------------------------------------- callbacks
NAV_MAIN = "nav:main"
NAV_PARTICIPATE = "nav:participate"
NAV_PROFILE = "nav:profile"
NAV_STATS = "nav:stats"
NAV_PROMO = "nav:promo"
NAV_BOARD = "nav:board"
NAV_RULES = "nav:rules"   # eski xabarlar uchun; ekran endi yo'q
SUBS_CHECK = "subs:check"
REF_RECHECK = "ref:recheck"


def _btn(text: str, data: str) -> InlineKeyboardButton:
    return InlineKeyboardButton(text=text, callback_data=data)


def _url(text: str, url: str) -> InlineKeyboardButton:
    return InlineKeyboardButton(text=text, url=url)


def _leaders_button(code: str | None = None) -> InlineKeyboardButton:
    """Sayt havolasi bo'lsa — saytga, bo'lmasa — bot ichidagi reytingga.

    WEBSITE_URL ni .env ga keyinroq qo'ysangiz, kodga tegish shart emas.

    `code` — foydalanuvchining taklif kodi. Havolaga qo'shilsa, sayt
    o'sha odamning O'Z o'rnini topib ko'rsatadi. Kodsiz ham tugma
    ishlayveradi: sayt shunchaki umumiy reytingni ochadi. Shuning uchun
    kodni ololmagan joyda tugmani butunlay yo'qotgandan ko'ra, kodsiz
    havola qo'ygan ma'qul.
    """
    url = config.leaderboard_url(code)
    if url:
        return _url(texts.BTN_LEADERS + " ↗", url)
    return _btn(texts.BTN_LEADERS, NAV_BOARD)


def _share_button(link: str) -> InlineKeyboardButton:
    url = (
        "https://t.me/share/url?"
        f"url={quote(link, safe='')}&text={quote(texts.SHARE_TEXT, safe='')}"
    )
    return _url(texts.BTN_SHARE + " ↗", url)


# ------------------------------------------------------------------ ekranlar
def main_menu() -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(inline_keyboard=[
        [_btn(texts.BTN_PARTICIPATE, NAV_PARTICIPATE), _btn(texts.BTN_PROFILE, NAV_PROFILE)],
        [_btn(texts.BTN_STATS, NAV_STATS)],
    ])


def participate(link: str, code: str | None = None) -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(inline_keyboard=[
        [_share_button(link), _leaders_button(code)],
        [_btn(texts.BTN_PROMO, NAV_PROMO)],
        [_btn(texts.BTN_BACK, NAV_MAIN)],
    ])


def profile(link: str, code: str | None = None) -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(inline_keyboard=[
        [_share_button(link), _leaders_button(code)],
        [_btn(texts.BTN_BACK, NAV_MAIN)],
    ])


def stats(code: str | None = None) -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(inline_keyboard=[
        [_leaders_button(code)],
        [_btn(texts.BTN_BACK, NAV_MAIN)],
    ])


def board() -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(inline_keyboard=[
        [_btn(texts.BTN_PARTICIPATE, NAV_PARTICIPATE)],
        [_btn(texts.BTN_BACK, NAV_MAIN)],
    ])


def promo_sent(link: str) -> InlineKeyboardMarkup:
    """Promo post yuborilgandan keyingi tugmalar (alohida xabarda)."""
    return InlineKeyboardMarkup(inline_keyboard=[
        [_share_button(link)],
        [_btn(texts.BTN_BACK, NAV_PARTICIPATE)],
    ])


# ------------------------------------------------------------------- obuna
def subscribe(missing: list[config.Channel] | None = None) -> InlineKeyboardMarkup:
    rows = [
        [_url(texts.BTN_SUBSCRIBE.format(label=ch.label), ch.url)]
        for ch in (missing if missing is not None else config.CHANNELS)
    ]
    rows.append([_btn(texts.BTN_CHECK, SUBS_CHECK)])
    return InlineKeyboardMarkup(inline_keyboard=rows)


def recheck() -> InlineKeyboardMarkup:
    """Obunani bekor qilgan foydalanuvchiga yuboriladi."""
    rows = [[_url(texts.BTN_SUBSCRIBE.format(label=ch.label), ch.url)]
            for ch in config.CHANNELS]
    rows.append([_btn(texts.BTN_CHECK, REF_RECHECK)])
    return InlineKeyboardMarkup(inline_keyboard=rows)


remove_keyboard = ReplyKeyboardRemove
