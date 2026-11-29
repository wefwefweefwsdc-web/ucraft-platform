"""Telegram'dan haqiqatni so'raydigan ikkita tekshiruv.

Butun tizim shu ikki funksiyaga suyanadi, shuning uchun ular alohida
faylda va imkon qadar aniq yozilgan.

1. `probe_subscription` — odam kanallarga a'zomi?
2. `probe_liveness`     — hisob umuman tirikmi?

Nega ikkitasi kerak? Chunki `getChatMember` o'chirilgan hisob uchun ham
`left` deb javob beradi — ya'ni "kanaldan chiqib ketgan" bilan "hisobi
o'chirilgan" bir xil ko'rinadi. Ularni ajratadigan yagona yo'l —
`sendChatAction`.
"""
from __future__ import annotations

import logging
from dataclasses import dataclass, field

from aiogram import Bot
from aiogram.enums import ChatAction, ChatMemberStatus
from aiogram.exceptions import (
    TelegramBadRequest,
    TelegramForbiddenError,
    TelegramNetworkError,
    TelegramNotFound,
    TelegramRetryAfter,
    TelegramServerError,
)
from aiogram.types import User as TgUser

import config

log = logging.getLogger(__name__)

MEMBER_STATUSES = {
    ChatMemberStatus.CREATOR,
    ChatMemberStatus.ADMINISTRATOR,
    ChatMemberStatus.MEMBER,
}

# Tiriklik holatlari
ALIVE = "alive"
BLOCKED = "blocked"
DEACTIVATED = "deactivated"
NOTFOUND = "notfound"
NEVER_STARTED = "never_started"
UNKNOWN = "unknown"


@dataclass
class SubResult:
    ok: bool
    missing: list[config.Channel] = field(default_factory=list)
    unchecked: list[config.Channel] = field(default_factory=list)
    fresh_user: TgUser | None = None
    rate_limited: bool = False
    # Telegram "shuncha soniya kutinglar" desa — o'sha son. 0 = aytmagan.
    retry_after: float = 0.0

    @property
    def missing_keys(self) -> list[str]:
        return [ch.key for ch in self.missing]


@dataclass
class LiveResult:
    state: str
    raw: str | None = None
    rate_limited: bool = False
    retry_after: float = 0.0

    @property
    def is_dead(self) -> bool:
        return self.state in (DEACTIVATED, NOTFOUND)


# ------------------------------------------------------------------- obuna
async def probe_subscription(bot: Bot, user_id: int) -> SubResult:
    """Foydalanuvchi barcha majburiy kanallarga a'zomi?

    Muhim tafsilotlar:

    • `restricted` holati — odam kanalda, lekin yozishi cheklangan.
      `is_member` rost bo'lsa, u HALI HAM a'zo. Eski kod bunday odamlarni
      "a'zo emas" deb rad etardi.

    • Bot kanalda admin bo'lmasa, tekshirib bo'lmaydi. Bunday holatda
      kanalni "a'zo emas" deb belgilamaymiz: aks holda odam allaqachon
      a'zo bo'lgan kanalga qayta-qayta "a'zo bo'ling" deb turaverardi va
      hech qachon o'tolmasdi. Buning o'rniga xato jurnalga yoziladi va
      bot ishga tushayotganda admin huquqi allaqachon tekshiriladi.
    """
    result = SubResult(ok=True)

    for ch in config.CHANNELS:
        try:
            cm = await bot.get_chat_member(chat_id=ch.check_id, user_id=user_id)
        except TelegramRetryAfter as exc:
            # Telegram aytgan kutish vaqtini SAQLAB qo'yamiz. Ilgari u
            # shu yerda yo'qolardi va tekshiruv 30 soniya o'rniga 2
            # soniyadan keyin qaytib kelib, yana 429 olardi.
            result.rate_limited = True
            result.retry_after = max(result.retry_after, float(exc.retry_after))
            result.unchecked.append(ch)
            continue
        except (TelegramServerError, TelegramNetworkError) as exc:
            log.warning("Kanal tekshiruvi vaqtincha ishlamadi (%s): %s", ch.key, exc)
            result.unchecked.append(ch)
            continue
        except TelegramForbiddenError as exc:
            # Bot kanaldan chiqarilgan yoki admin emas.
            log.error("BOT %s KANALIDA ADMIN EMAS: %s", ch.key, exc.message)
            result.unchecked.append(ch)
            continue
        except (TelegramBadRequest, TelegramNotFound) as exc:
            message = (exc.message or "").lower()
            if "user not found" in message:
                # Bunday foydalanuvchi yo'q — hisob o'chirilgan bo'lishi mumkin.
                result.missing.append(ch)
                result.ok = False
            else:
                log.error("Kanalni tekshirib bo'lmadi (%s): %s", ch.key, exc.message)
                result.unchecked.append(ch)
            continue

        if result.fresh_user is None and getattr(cm, "user", None):
            # Bepul bonus: profil ma'lumoti yangilanadi, qo'shimcha so'rovsiz.
            result.fresh_user = cm.user

        status = cm.status
        if status in MEMBER_STATUSES:
            continue
        if status == ChatMemberStatus.RESTRICTED and getattr(cm, "is_member", False):
            continue

        result.missing.append(ch)
        result.ok = False

    return result


# ----------------------------------------------------------------- tiriklik
async def probe_liveness(bot: Bot, user_id: int) -> LiveResult:
    """Hisob tirikmi? Foydalanuvchi hech narsa sezmaydi.

    `sendChatAction` xabar yubormaydi, bildirishnoma bermaydi va o'qilmagan
    belgisi qoldirmaydi — "yozmoqda..." yozuvi faqat suhbat ochiq turgan
    bo'lsa ko'rinadi va 5 soniyada o'chadi.

    Xato matnini `exc.message` dan olamiz, `str(exc)` dan emas: aiogram
    `str()` ga "Telegram server says - " degan qo'shimcha qo'shadi va
    matn taqqoslash buzilib ketadi.
    """
    try:
        await bot.send_chat_action(chat_id=user_id, action=ChatAction.TYPING)
        return LiveResult(ALIVE)

    except TelegramForbiddenError as exc:
        raw = exc.message or ""
        low = raw.lower()
        if "deactivated" in low:
            return LiveResult(DEACTIVATED, raw)          # <- soxta hisob belgisi
        if "blocked by the user" in low or "bot was blocked" in low:
            return LiveResult(BLOCKED, raw)              # <- bu qoidabuzarlik EMAS
        if "user is deleted" in low:
            return LiveResult(DEACTIVATED, raw)
        log.warning("Noma'lum 403 javobi (%s): %s", user_id, raw)
        return LiveResult(UNKNOWN, raw)

    except (TelegramBadRequest, TelegramNotFound) as exc:
        raw = exc.message or ""
        low = raw.lower()
        if "chat not found" in low:
            # Odam botni hech qachon ochmagan yoki suhbatni o'chirgan.
            return LiveResult(NEVER_STARTED, raw)
        if "user not found" in low or "peer_id_invalid" in low:
            return LiveResult(NOTFOUND, raw)
        log.warning("Noma'lum 400 javobi (%s): %s", user_id, raw)
        return LiveResult(UNKNOWN, raw)

    except TelegramRetryAfter as exc:
        return LiveResult(UNKNOWN, f"retry_after={exc.retry_after}",
                          rate_limited=True, retry_after=float(exc.retry_after))

    except (TelegramServerError, TelegramNetworkError) as exc:
        # Telegram tomonidagi nosozlik. Hech narsani o'zgartirmaymiz.
        return LiveResult(UNKNOWN, str(exc))


# ---------------------------------------------------- ishga tushishdagi tekshiruv
async def assert_channel_admin(bot: Bot) -> list[str]:
    """Bot har bir kanalda admin ekanini tekshiradi.

    Muammolar ro'yxatini qaytaradi. Bo'sh ro'yxat = hammasi joyida.

    Bu tekshiruvsiz bot jim turib noto'g'ri ishlaydi: hech kim obunadan
    o'ta olmaydi va sababi ko'rinmaydi.
    """
    problems: list[str] = []
    me = await bot.get_me()

    for ch in config.CHANNELS:
        try:
            cm = await bot.get_chat_member(chat_id=ch.check_id, user_id=me.id)
        except TelegramForbiddenError as exc:
            problems.append(f"{ch.key}: bot kanalga qo'shilmagan ({exc.message})")
            continue
        except (TelegramBadRequest, TelegramNotFound) as exc:
            problems.append(f"{ch.key}: kanal topilmadi ({exc.message})")
            continue
        except Exception as exc:  # noqa: BLE001 — ishga tushishda hamma xato muhim
            problems.append(f"{ch.key}: tekshirib bo'lmadi ({exc})")
            continue

        if cm.status != ChatMemberStatus.ADMINISTRATOR:
            problems.append(
                f"{ch.key}: bot admin emas (hozirgi holat: {cm.status}). "
                f"Kanalga kiring -> Administrators -> @{me.username} qo'shing."
            )

    return problems
