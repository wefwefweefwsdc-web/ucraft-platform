"""Ball daftari — faqat qo'shiladi, hech qachon o'zgartirilmaydi.

Eski botda ball `invites = invites + 1` shaklida saqlanardi. Soxta hisoblar
o'chib ketganda qaysi ball qayerdan kelganini bilishning iloji yo'q edi —
shuning uchun hech narsani qaytarib olib bo'lmasdi.

Bu yerda har bir ball harakati alohida qator. Ballni qaytarib olish =
"-50 yozuv qo'shish", "qayta hisoblab ko'rish" emas.

Barcha funksiyalar OCHIQ TRANZAKSIYA ichida chaqiriladi (birinchi argument —
ulanish), chunki daftarga yozish va holatni o'zgartirish bir butun amal.
"""
from __future__ import annotations

import logging

import aiosqlite

import config

log = logging.getLogger(__name__)

KIND_CONFIRM = "referral_confirm"
KIND_REVOKE = "referral_revoke"
KIND_ADMIN = "admin_adjust"
KIND_BAN = "ban_cascade"
KIND_UNBAN = "unban_restore"
KIND_BONUS = "bonus"


async def append(
    c: aiosqlite.Connection,
    *,
    user_id: int,
    delta: int,
    kind: str,
    referral_id: int | None = None,
    epoch: int = 0,
    reason: str | None = None,
    actor: str = "system",
    ts: int | None = None,
) -> bool:
    """Daftarga yozadi. Ayni yozuv allaqachon bor bo'lsa — False qaytaradi.

    `ux_ledger_once(referral_id, kind, epoch)` tufayli bitta taklif uchun
    bitta bosqichda ikki marta ball yozib bo'lmaydi: `/ban` ni ikki marta
    bossangiz ham ball ikki marta ayirilmaydi.
    """
    cur = await c.execute(
        """
        INSERT INTO points_ledger
            (user_id, delta, kind, referral_id, epoch, reason, actor, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT DO NOTHING
        """,
        (user_id, delta, kind, referral_id, epoch, reason, actor, ts or config.now()),
    )
    if cur.rowcount == 0:
        log.warning(
            "Daftar yozuvi takrorlandi, e'tiborsiz qoldirildi: user=%s kind=%s ref=%s epoch=%s",
            user_id, kind, referral_id, epoch,
        )
        return False
    return True


# Kesh ustunlarini hisoblaydigan YAGONA ifoda. Ikkala joyda ham shu
# ishlatiladi. Ilgari `refresh_cache` va `recount_all` bir-biridan mustaqil
# yozilgan edi va ikkinchisida `stage='escrow'` sharti tushib qolgandi:
# /recount keshni tiklash o'rniga uni buzardi, keyin o'zi buzgan farqni
# "kesh farqi" deb adminga xabar qilardi. Bo'lakni ikkiga bo'lish shu
# xatoning qaytadan tug'ilishiga yo'l qo'ymaydi.
_CACHE_SET = """
    points_confirmed = COALESCE(
        (SELECT SUM(delta) FROM points_ledger WHERE user_id = users.user_id), 0),
    points_pending = COALESCE(
        (SELECT SUM(points) FROM referrals
          WHERE inviter_id = users.user_id
            AND status = 'pending' AND stage = 'escrow'), 0)
"""


async def refresh_cache(c: aiosqlite.Connection, user_id: int) -> None:
    """`users` jadvalidagi ball keshlarini qayta hisoblaydi.

    Haqiqat manbai — daftar va `referrals`. Kesh faqat tezlik uchun,
    shuning uchun uni oshirib-kamaytirmaymiz, balki har safar boshidan
    hisoblaymiz. Shunda kesh hech qachon haqiqatdan ajralib qolmaydi.
    """
    await c.execute(f"UPDATE users SET {_CACHE_SET} WHERE user_id = ?", (user_id,))


async def balance(user_id: int) -> int:
    from . import core
    return int(await core.fetchval(
        "SELECT COALESCE(SUM(delta), 0) FROM points_ledger WHERE user_id=?", (user_id,), 0
    ))


async def history(user_id: int, limit: int = 30) -> list[aiosqlite.Row]:
    from . import core
    return await core.fetchall(
        """
        SELECT delta, kind, referral_id, reason, actor, created_at
          FROM points_ledger WHERE user_id=?
         ORDER BY id DESC LIMIT ?
        """,
        (user_id, limit),
    )


async def recount_all() -> tuple[int, int]:
    """Hamma foydalanuvchi keshini qayta hisoblaydi.

    (nechta foydalanuvchi, nechtasida farq bor edi) juftligini qaytaradi.
    Farq noldan katta bo'lsa — kodda xato bor, jurnalga yoziladi.
    """
    from . import core

    before = {
        r["user_id"]: (r["points_confirmed"], r["points_pending"])
        for r in await core.fetchall(
            "SELECT user_id, points_confirmed, points_pending FROM users"
        )
    }
    async with core.transaction() as c:
        await c.execute(f"UPDATE users SET {_CACHE_SET}")
    after = {
        r["user_id"]: (r["points_confirmed"], r["points_pending"])
        for r in await core.fetchall(
            "SELECT user_id, points_confirmed, points_pending FROM users"
        )
    }
    drift = 0
    for uid, old in before.items():
        new = after.get(uid)
        if new is not None and new != old:
            drift += 1
            log.error("Kesh farqi: user=%s %s -> %s", uid, old, new)
    return len(after), drift
