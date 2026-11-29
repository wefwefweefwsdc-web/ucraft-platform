"""Foydalanuvchilar jadvali bilan ishlash."""
from __future__ import annotations

import json
import logging
from typing import Any, Protocol

import aiosqlite

import config

from . import core, ledger

log = logging.getLogger(__name__)


class TgUser(Protocol):
    """aiogram'ning `types.User` obyektidan bizga kerak bo'lgan qismi."""
    id: int
    username: str | None
    first_name: str
    last_name: str | None
    language_code: str | None
    is_premium: bool | None


HEARTBEAT_GAP = 24 * 3600


# ----------------------------------------------------------------- yaratish
async def ensure(tg: TgUser, *, inviter_id: int | None = None) -> tuple[aiosqlite.Row, bool]:
    """Foydalanuvchini yaratadi yoki profil nusxasini yangilaydi.

    `(qator, yangi_mi)` juftligini qaytaradi.

    `inviter_id` faqat birinchi marta yoziladi — kim birinchi taklif qilgan
    bo'lsa, o'sha egasi bo'lib qoladi. Keyingi havolalar uni o'zgartirmaydi.
    """
    ts = config.now()
    async with core.transaction() as c:
        cur = await c.execute("SELECT 1 FROM users WHERE user_id=?", (tg.id,))
        is_new = (await cur.fetchone()) is None

        await c.execute(
            """
            INSERT INTO users (user_id, username, first_name, last_name, language_code,
                               is_premium, inviter_id, registered_at, last_seen_at,
                               profile_seen_at, liveness, liveness_checked_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'alive', ?)
            ON CONFLICT(user_id) DO UPDATE SET
                username        = excluded.username,
                first_name      = excluded.first_name,
                last_name       = excluded.last_name,
                language_code   = excluded.language_code,
                is_premium      = excluded.is_premium,
                last_seen_at    = excluded.last_seen_at,
                profile_seen_at = excluded.profile_seen_at,
                -- 24 soatdan keyin qaytib kelgani "tirik odam" belgisi
                heartbeat_at    = CASE
                    WHEN users.last_seen_at IS NOT NULL
                     AND excluded.last_seen_at - users.last_seen_at >= ?
                    THEN excluded.last_seen_at ELSE users.heartbeat_at END,
                liveness        = 'alive',
                liveness_checked_at = excluded.last_seen_at,
                liveness_fail_count = 0
            """,
            (
                tg.id,
                tg.username,
                tg.first_name or "",
                tg.last_name,
                tg.language_code,
                1 if getattr(tg, "is_premium", None) else 0,
                inviter_id,
                ts, ts, ts, ts,
                HEARTBEAT_GAP,
            ),
        )
        cur = await c.execute("SELECT * FROM users WHERE user_id=?", (tg.id,))
        row = await cur.fetchone()

    assert row is not None
    return row, is_new


async def touch(user_id: int) -> None:
    """Faqat oxirgi faollik vaqtini yangilaydi (arzon amal)."""
    await core.write(
        "UPDATE users SET last_seen_at=?, liveness='alive', liveness_fail_count=0 WHERE user_id=?",
        (config.now(), user_id),
    )


# -------------------------------------------------------------------- o'qish
async def get(user_id: int) -> aiosqlite.Row | None:
    return await core.fetchone("SELECT * FROM users WHERE user_id=?", (user_id,))


async def by_username(username: str) -> list[aiosqlite.Row]:
    """Shu nomdagi HAMMA hisob, eng yaqinda ko'ringani birinchi.

    Nega ro'yxat qaytadi: `username` ustuni — Telegram bergan oxirgi nom,
    va u YAGONA emas. Odam nomini o'zgartirsa, bizdagi eski qator eski
    nom bilan qolib ketadi; keyin boshqa birov o'sha nomni olishi mumkin.
    Shunda bitta `@nom` bo'yicha ikkita qator topiladi.

    Ilgari bu funksiya `fetchone` bilan bittasini olardi — qaysi biri
    kelishi SQLite ixtiyorida edi. `/ban @nom` bunda mutlaqo boshqa
    odamni bloklab qo'yishi mumkin edi va buni hech kim sezmasdi.
    Endi tanlash mas'uliyati chaqiruvchida.
    """
    return await core.fetchall(
        """SELECT * FROM users WHERE lower(username)=lower(?)
            ORDER BY COALESCE(last_seen_at, registered_at) DESC, user_id ASC""",
        (username.lstrip("@"),),
    )


async def get_by_username(username: str) -> aiosqlite.Row | None:
    rows = await by_username(username)
    return rows[0] if rows else None


async def resolve(ident: str) -> aiosqlite.Row | None:
    """`123456` yoki `@nom` — ikkalasini ham qabul qiladi.

    Nom bo'yicha bir nechta hisob topilsa — eng yaqinda ko'ringani.
    Bu ekranlarni ko'rish uchun yetarli, lekin `/ban` kabi qaytarib
    bo'lmaydigan buyruqlar `by_username` ni o'zi tekshirishi kerak.
    """
    ident = ident.strip()
    if ident.lstrip("-").isdigit():
        return await get(int(ident))
    return await get_by_username(ident)


async def exists(user_id: int) -> bool:
    return await core.fetchval("SELECT 1 FROM users WHERE user_id=?", (user_id,)) is not None


async def is_banned(user_id: int) -> bool:
    return await core.fetchval(
        "SELECT 1 FROM users WHERE user_id=? AND status='banned'", (user_id,)
    ) is not None


# --------------------------------------------------------- birinchi qadam
async def set_captcha_passed(user_id: int) -> None:
    """Odam botga kirdi va birinchi ekrandan o'tdi.

    Nomi captcha davridan qolgan va USTUN ham shunday nomlanadi. Ustunni
    qayta nomlash jonli bazada ko'chirishni talab qilardi, foydasi esa
    yo'q edi: bayroqning ma'nosi o'zgargani shu izoh bilan yozib qo'yildi.
    `captcha_ms` endi hech qachon yozilmaydi va NULL bo'lib qoladi —
    `scoring` uni o'qimaydi, admin ekrani esa "—" ko'rsatadi.
    """
    await core.write(
        """UPDATE users SET captcha_passed=1, captcha_locked_until=NULL
            WHERE user_id=?""",
        (user_id,),
    )


# -------------------------------------------------------------------- obuna
async def set_subscription(user_id: int, ok: bool, missing: list[str]) -> None:
    await core.write(
        "UPDATE users SET subs_ok=?, subs_missing=?, subs_checked_at=? WHERE user_id=?",
        (int(ok), json.dumps(missing, ensure_ascii=False), config.now(), user_id),
    )


# ------------------------------------------------------------------ tiriklik
async def set_liveness(user_id: int, state: str, *, reset_fails: bool = False) -> None:
    ts = config.now()
    if reset_fails or state == "alive":
        await core.write(
            """UPDATE users SET liveness=?, liveness_checked_at=?, liveness_fail_count=0
                WHERE user_id=?""",
            (state, ts, user_id),
        )
    else:
        await core.write(
            """UPDATE users SET liveness=?, liveness_checked_at=?,
                                liveness_fail_count = liveness_fail_count + 1
                WHERE user_id=?""",
            (state, ts, user_id),
        )


# ------------------------------------------------------------------- ishonch
async def set_trust(user_id: int, score: int, detail: dict[str, Any] | None = None) -> None:
    await core.write(
        "UPDATE users SET trust_score=?, trust_computed_at=?, trust_detail=? WHERE user_id=?",
        (max(0, min(100, score)), config.now(),
         json.dumps(detail, ensure_ascii=False) if detail else None, user_id),
    )


async def set_age(user_id: int, *, created_at_lower: int | None,
                  bucket: str, confidence: str) -> None:
    await core.write(
        """UPDATE users SET created_at_lower=?, account_age_bucket=?, age_confidence=?
            WHERE user_id=?""",
        (created_at_lower, bucket, confidence, user_id),
    )


# ---------------------------------------------------------------- moderatsiya
async def set_status(user_id: int, status: str, reason: str | None = None) -> None:
    await core.write(
        "UPDATE users SET status=?, status_reason=?, status_changed_at=? WHERE user_id=?",
        (status, reason, config.now(), user_id),
    )


async def adjust_points(user_id: int, delta: int, reason: str, actor: str) -> None:
    """Admin qo'lda ball qo'shadi/ayiradi. Har doim daftarga yoziladi."""
    async with core.transaction() as c:
        await ledger.append(
            c, user_id=user_id, delta=delta, kind=ledger.KIND_ADMIN,
            reason=reason, actor=actor,
        )
        await ledger.refresh_cache(c, user_id)


# --------------------------------------------------------------- fraud jurnal
async def log_fraud(kind: str, *, user_id: int | None = None, related_id: int | None = None,
                    referral_id: int | None = None, severity: int = 1,
                    detail: str | None = None) -> None:
    await core.write(
        """INSERT INTO fraud_events (user_id, related_id, referral_id, kind, severity,
                                     detail, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)""",
        (user_id, related_id, referral_id, kind, max(1, min(5, severity)),
         detail, config.now()),
    )
