"""Tugmani tez-tez bosishdan himoya.

Bu faqat qulaylik uchun emas: eski botda "Tekshirish" tugmasini ketma-ket
bosish ballni ikki marta qo'shib yuborishi mumkin edi. Endi bunday xato
ma'lumotlar bazasi darajasida ham to'sib qo'yilgan, bu qatlam esa
Telegram'ning so'rov chegarasiga urilib qolmaslik uchun.
"""
from __future__ import annotations

import logging
import time
from typing import Any, Awaitable, Callable

from aiogram import BaseMiddleware
from aiogram.types import CallbackQuery, Message, TelegramObject

log = logging.getLogger(__name__)

CALLBACK_INTERVAL = 0.5   # sekund
MESSAGE_INTERVAL = 0.7
CLEAN_EVERY = 600
MAX_ENTRIES = 50_000


class ThrottleMiddleware(BaseMiddleware):
    def __init__(self) -> None:
        self._last: dict[tuple[int, str], float] = {}
        self._cleaned_at = time.monotonic()

    async def __call__(
        self,
        handler: Callable[[TelegramObject, dict[str, Any]], Awaitable[Any]],
        event: TelegramObject,
        data: dict[str, Any],
    ) -> Any:
        tg = data.get("event_from_user")
        if tg is None:
            return await handler(event, data)

        if isinstance(event, CallbackQuery):
            kind, interval = "cb", CALLBACK_INTERVAL
        elif isinstance(event, Message):
            kind, interval = "msg", MESSAGE_INTERVAL
        else:
            return await handler(event, data)

        now = time.monotonic()
        self._maybe_clean(now)

        key = (tg.id, kind)
        last = self._last.get(key, 0.0)
        if now - last < interval:
            if isinstance(event, CallbackQuery):
                # Javob berish shart, aks holda tugmada "soat" aylanib turadi.
                try:
                    await event.answer("⏳ Sekinroq...")
                except Exception:
                    pass
            return None

        self._last[key] = now
        return await handler(event, data)

    def _maybe_clean(self, now: float) -> None:
        if now - self._cleaned_at < CLEAN_EVERY and len(self._last) < MAX_ENTRIES:
            return
        cutoff = now - CLEAN_EVERY
        for key in [k for k, v in self._last.items() if v < cutoff]:
            self._last.pop(key, None)
        self._cleaned_at = now
