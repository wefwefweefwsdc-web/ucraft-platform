"""Taklif tezligini kuzatish.

Muhim tamoyil: **tez ishlash jazolanmaydi.** TikTok'da bitta post viral
bo'lsa, bir soatda 50 ta do'st kelishi mumkin — bu sizning eng yaxshi
ishtirokchingiz, firibgar emas.

Shuning uchun tezlik chegarasi hech qachon bloklamaydi. Ilgari u
tekshiruv muddatini uzaytirardi; endi buni ham qilmaydi, chunki
`config.HOLD_EXTENDED_SECONDS` nolga tushirildi. Qolgani — admin
jurnaliga yozuv va taklif qiluvchiga "vau, tez ketyapsiz" xabari.

`hold_seconds` maydoni ataylab QOLDIRILDI: kutishni qaytarish kerak
bo'lsa, config'dagi bitta qatorni o'zgartirish yetadi.
"""
from __future__ import annotations

import logging
from dataclasses import dataclass

import config
from db import core, referrals

log = logging.getLogger(__name__)

LEVEL_OK = "ok"
LEVEL_FAST = "fast"        # soatlik chegara oshdi
LEVEL_BURST = "burst"      # bir necha taklif ketma-ket, bir necha soniyada
LEVEL_EXTREME = "extreme"  # kunlik yoki umumiy chegara oshdi


@dataclass
class Verdict:
    level: str
    per_hour: int
    per_day: int
    total: int
    min_interarrival: int | None
    hold_seconds: int
    trust_delta: int
    notify: bool

    @property
    def is_clean(self) -> bool:
        return self.level == LEVEL_OK


async def check(inviter_id: int) -> Verdict:
    now = config.now()
    per_hour = await referrals.recent_count(inviter_id, now - 3600)
    per_day = await referrals.recent_count(inviter_id, now - 86400)
    total = await referrals.recent_count(inviter_id, 0)

    gap = await core.fetchval(
        """SELECT MIN(diff) FROM (
               SELECT created_at - LAG(created_at) OVER (ORDER BY created_at) AS diff
                 FROM referrals
                WHERE inviter_id=? AND status <> 'revoked' AND created_at >= ?
           ) WHERE diff IS NOT NULL""",
        (inviter_id, now - 3600),
    )
    min_gap = int(gap) if gap is not None else None

    level = LEVEL_OK
    hold = config.HOLD_SECONDS
    trust_delta = 0
    notify = False

    if per_day > config.VELOCITY_DAY or total > config.VELOCITY_CAMPAIGN:
        level, hold, trust_delta, notify = (
            LEVEL_EXTREME, config.HOLD_EXTENDED_SECONDS, -10, True)
    elif min_gap is not None and per_hour >= 3 and min_gap <= config.BURST_INTERARRIVAL_S:
        # Uch kishi 15 soniyada kelishi — odamlar shunday harakat qilmaydi.
        level, hold, trust_delta, notify = (
            LEVEL_BURST, config.HOLD_EXTENDED_SECONDS, -15, True)
    elif per_hour > config.VELOCITY_HOUR:
        level, hold, trust_delta, notify = (
            LEVEL_FAST, config.HOLD_EXTENDED_SECONDS, 0, True)

    return Verdict(
        level=level, per_hour=per_hour, per_day=per_day, total=total,
        min_interarrival=min_gap, hold_seconds=hold,
        trust_delta=trust_delta, notify=notify,
    )
