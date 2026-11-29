"""Foydalanuvchiga xabar yuborishning xavfsiz yo'li.

Eski botda xabar yetmasa `failed += 1` deb qo'yilardi va sabab tashlab
yuborilardi. Aynan o'sha sabab — "user is deactivated" — butun tizim
qidirayotgan belgi edi. Bu yerda har bir muvaffaqiyatsiz yuborish
`users.liveness` ustuniga yoziladi.
"""
from __future__ import annotations

import asyncio
import logging

from aiogram import Bot
from aiogram.exceptions import (
    TelegramBadRequest,
    TelegramForbiddenError,
    TelegramNetworkError,
    TelegramNotFound,
    TelegramRetryAfter,
    TelegramServerError,
)

from antifraud import probes
from db import users

log = logging.getLogger(__name__)


# Telegram "kuting" desa — necha marta qayta uriniladi va eng ko'pi bilan
# qancha kutiladi. Ikkalasi ham chegara: chegarasiz qoldirsak, bitta xabar
# butun bir vazifani soatlab ushlab turishi mumkin.
RETRY_LIMIT = 3
RETRY_WAIT_MAX = 60


async def send(bot: Bot, user_id: int, text: str, markup=None, *,
               silent: bool = False, _attempt: int = 1) -> bool:
    """Xabar yuboradi. Yetib bormasa — sababini bazaga yozadi.

    `True` — yetdi, `False` — yetmadi.

    `_attempt` — ichki hisoblagich, tashqaridan berilmaydi.
    """
    try:
        await bot.send_message(
            chat_id=user_id, text=text, reply_markup=markup,
            disable_web_page_preview=True, disable_notification=silent,
        )
        await users.set_liveness(user_id, probes.ALIVE)
        return True

    except TelegramForbiddenError as exc:
        raw = (exc.message or "").lower()
        if "deactivated" in raw or "user is deleted" in raw:
            await users.set_liveness(user_id, probes.DEACTIVATED)
        elif "blocked" in raw:
            # Bot bloklangan — bu qoidabuzarlik emas, ball olinmaydi.
            await users.set_liveness(user_id, probes.BLOCKED)
        else:
            log.warning("Noma'lum 403 (%s): %s", user_id, exc.message)
        return False

    except (TelegramBadRequest, TelegramNotFound) as exc:
        raw = (exc.message or "").lower()
        if "chat not found" in raw:
            await users.set_liveness(user_id, probes.NEVER_STARTED)
        elif "user not found" in raw:
            await users.set_liveness(user_id, probes.NOTFOUND)
        else:
            log.warning("Xabar yuborilmadi (%s): %s", user_id, exc.message)
        return False

    except TelegramRetryAfter as exc:
        # Ilgari bu yerda hisoblagich yo'q edi: 429 to'xtovsiz kelaversa,
        # funksiya o'zini cheksiz chaqirar va vazifa hech qachon
        # tugamasdi. Ommaviy xabar paytida bu butun navbatni to'xtatib
        # qo'yishi mumkin — bittagina yetib bormagan xabar uchun.
        wait = float(exc.retry_after)
        if _attempt >= RETRY_LIMIT or wait > RETRY_WAIT_MAX:
            log.warning(
                "Xabar yuborilmadi (%s): Telegram %.0fs kutishni so'radi, "
                "urinish %s/%s — voz kechildi",
                user_id, wait, _attempt, RETRY_LIMIT,
            )
            return False
        await asyncio.sleep(wait + 1)
        return await send(bot, user_id, text, markup,
                          silent=silent, _attempt=_attempt + 1)

    except (TelegramServerError, TelegramNetworkError) as exc:
        # Telegram tomonidagi nosozlik — hisob holatiga tegilmaydi.
        log.warning("Telegram javob bermadi (%s): %s", user_id, exc)
        return False
