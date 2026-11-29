"""Har bir yangilanishda foydalanuvchi ma'lumotini yangilab turadi.

Handler'lar `data["user"]` orqali tayyor qatorni oladi — hech qaysi
handler bazadan o'zi o'qishi shart emas.

Bloklangan foydalanuvchi shu yerda to'xtatiladi, har bir handler ichida
`if banned:` yozib chiqilmaydi.
"""
from __future__ import annotations

import logging
from typing import Any, Awaitable, Callable

from aiogram import BaseMiddleware
from aiogram.types import CallbackQuery, Message, TelegramObject, User

import config
import texts
from db import users

log = logging.getLogger(__name__)


class UserMiddleware(BaseMiddleware):
    async def __call__(
        self,
        handler: Callable[[TelegramObject, dict[str, Any]], Awaitable[Any]],
        event: TelegramObject,
        data: dict[str, Any],
    ) -> Any:
        tg: User | None = data.get("event_from_user")
        if tg is None or tg.is_bot:
            return await handler(event, data)

        try:
            row, is_new = await users.ensure(tg)
        except Exception:
            log.exception("Foydalanuvchini saqlab bo'lmadi: %s", tg.id)
            return await handler(event, data)

        data["user"] = row
        data["is_new_user"] = is_new

        if row["status"] == "banned":
            await self._tell_banned(event, row["status_reason"])
            return None

        return await handler(event, data)

    @staticmethod
    async def _tell_banned(event: TelegramObject, reason: str | None) -> None:
        text = texts.BANNED.format(
            reason=reason or "qoidabuzarlik",
            support=config.SUPPORT_CONTACT,
        )
        try:
            if isinstance(event, CallbackQuery):
                await event.answer("🚫 Hisobingiz chetlatilgan.", show_alert=True)
            elif isinstance(event, Message):
                await event.answer(text)
        except Exception:
            log.debug("Bloklangan foydalanuvchiga xabar yetmadi", exc_info=True)
