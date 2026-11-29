"""Reyting va umumiy raqamlar.

Reyting FAQAT tasdiqlangan ball bo'yicha tuziladi. Kutish davridagi ball
reytingga qo'shilmaydi — shuning uchun soxta hisob yig'ayotgan odam hech
qachon saytda birinchi o'rinda turmaydi.

Teng ball bo'lsa — kim oldin qo'shilgan bo'lsa, o'sha yuqorida turadi.
Bu qoida oldindan e'lon qilinadi.
"""
from __future__ import annotations

import html

import aiosqlite

import config

from . import core

# Reyting tartibi — bir joyda yozilgan, hamma so'rovda shu ishlatiladi.
_ORDER = "u.points_confirmed DESC, u.registered_at ASC, u.user_id ASC"
_ELIGIBLE = "u.status <> 'banned' AND u.points_confirmed > 0"

# Faqat `standings()` uchun — balli ham, ballsiz ham kiradi. Ro'yxatga
# ballsiz odam CHIQMAYDI (buning uchun `_ELIGIBLE` bor), lekin saytga
# "sizning kodingiz" jadvalida u BO'LISHI SHART: aks holda hali hech kimni
# taklif qilmagan odam o'z tugmasidan saytga kirganda "bunday kod yo'q"
# degan javob olardi — ya'ni hozir, tanlov boshida, deyarli hamma.
_ELIGIBLE_ALL = "u.status <> 'banned'"


def display_name(row: aiosqlite.Row, *, mask: bool = False) -> str:
    """Ko'rsatiladigan ism. `mask=True` — familiya faqat bosh harf bilan."""
    first = (row["first_name"] or "").strip()
    last = (row["last_name"] or "").strip() if "last_name" in row.keys() else ""
    if not first and not last:
        username = row["username"] if "username" in row.keys() else None
        first = f"@{username}" if username else "Ishtirokchi"
    if last:
        name = f"{first} {last[0]}." if mask else f"{first} {last}"
    else:
        name = first
    name = " ".join(name.split())
    return name[:40]


def safe(text: str) -> str:
    """HTML uchun xavfsiz qilish (ism ichidagi < > & belgilaridan)."""
    return html.escape(text, quote=False)


# ----------------------------------------------------------------- reyting
async def leaderboard(limit: int = 20, offset: int = 0) -> list[aiosqlite.Row]:
    return await core.fetchall(
        f"""SELECT u.user_id, u.username, u.first_name, u.last_name,
                   u.points_confirmed AS points, u.registered_at,
                   (SELECT COUNT(*) FROM referrals r
                     WHERE r.inviter_id = u.user_id AND r.status='confirmed') AS referrals
              FROM users u
             WHERE {_ELIGIBLE}
             ORDER BY {_ORDER}
             LIMIT ? OFFSET ?""",
        (limit, offset),
    )


async def standings(limit: int) -> list[aiosqlite.Row]:
    """Saytdagi "sizning o'rningiz" uchun: HAR BIR ishtirokchi + kodi.

    `leaderboard()` faqat yuqoridagi 100 tani beradi. Bu esa hammani
    beradi, chunki odam saytga o'z tugmasidan kirganda o'z o'rnini
    ko'rishi kerak — u 3-o'rinda ham, 300-o'rinda ham bo'lishi mumkin.

    TARTIB AYNAN `leaderboard()` NIKI — `_ORDER` shu yerda ham, u yerda
    ham bir xil, shuning uchun ro'yxatdagi 3-qator bilan bu yerdagi
    3-o'rin doim bitta odam bo'ladi. Boshqa tartib yozilsa, sayt "siz
    5-o'rindasiz" deb yozib turib, ro'yxatda o'sha odamni 4-qatorda
    ko'rsatib qo'yardi.

    SARALASH bir xil, lekin TANLASH sharti kengroq: bu yerda
    `_ELIGIBLE_ALL` ishlatiladi, ya'ni ballsiz odam ham qatorga tushadi.
    Bu o'rinlarni buzmaydi — `_ORDER` ball bo'yicha kamayish tartibida
    bo'lgani uchun ballsizlarning hammasi balli odamlardan KEYIN turadi,
    demak balli odamning nechanchi qatorda ekani o'zgarmaydi. Ballsiz
    qatorga `leaderboard.py` `rank: None` yozadi: "ro'yxatda yo'qsiz",
    "bunday kod yo'q" emas. Ikkalasi sayt uchun butunlay boshqa gap.

    `LIMIT` ham shu sababdan xavfsiz: chegaradan oshib ketilsa, birinchi
    bo'lib ballsizlar tushib qoladi, ro'yxatdagilar emas.

    Bitta odam — bitta qator. Kodlar `GROUP_CONCAT` bilan bitta ustunga
    yig'iladi, chunki:

    1. `LIMIT` odamlarga tegishli bo'lishi kerak, kodlarga emas. Oddiy
       JOIN da ikkita kodli odam chegaradan ikkita joy olib ketardi.
    2. Odamda bir nechta faol kod bo'lib qolsa, havoladagi kod qaysi
       biri ekanini ANIQ bilib bo'lmaydi: `get_or_create_code` eng eski
       kodni oladi, lekin ikkalasi bir soniyada yaratilgan bo'lsa SQLite
       qaysi birini qaytarishi kafolatlanmagan. Taxmin qilish o'rniga
       HAMMA faol kodni beramiz — ular baribir bitta o'rinni ko'rsatadi,
       shuning uchun odam qaysi tugmani bosmasin o'z qatoriga tushadi.

    Kod tanlash sharti `code_owner` nikiga qarab yozilgan
    (`active=1 AND killed=0`) — o'chirilgan kod saytda ham ishlamasin.

    Kodsiz odam ham qatorda qoladi (`codes` bo'sh bo'ladi): u o'rinni
    egallab turadi, uni tashlab yuborsak quyidagilarning o'rni bir
    pog'ona surilib, ro'yxat bilan chalkashib ketardi.
    """
    return await core.fetchall(
        f"""SELECT u.user_id, u.username, u.first_name, u.last_name,
                   u.points_confirmed AS points, u.registered_at,
                   (SELECT COUNT(*) FROM referrals r
                     WHERE r.inviter_id = u.user_id AND r.status='confirmed') AS referrals,
                   (SELECT GROUP_CONCAT(c.code) FROM referral_codes c
                     WHERE c.owner_id = u.user_id AND c.active=1 AND c.killed=0) AS codes
              FROM users u
             WHERE {_ELIGIBLE_ALL}
             ORDER BY {_ORDER}
             LIMIT ?""",
        (limit,),
    )


async def rank_of(user_id: int) -> int | None:
    """Foydalanuvchining o'rni. Ball nol bo'lsa — None."""
    me = await core.fetchone(
        "SELECT points_confirmed, registered_at, status FROM users WHERE user_id=?",
        (user_id,),
    )
    if me is None or me["status"] == "banned" or me["points_confirmed"] <= 0:
        return None
    # Uchinchi shart — `user_id` — `_ORDER` dagi uchinchi darajali tartib.
    # Usiz bir xil ballga ega va bir soniyada ro'yxatdan o'tgan ikki odam
    # bu yerda BIR XIL raqam olardi, ro'yxatda esa baribir ketma-ket
    # turardi. Endi bu ikkitasi bir tanlovni ikki xil talqin qilmaydi:
    # botdagi "Profil" nima desa, saytdagi "Sizning o'rningiz" ham
    # o'shani deydi. Ikkalasi bir-biridan bitta tugma narida.
    ahead = await core.fetchval(
        """SELECT COUNT(*) FROM users u
            WHERE u.status <> 'banned' AND u.points_confirmed > 0
              AND (u.points_confirmed > ?
                   OR (u.points_confirmed = ? AND u.registered_at < ?)
                   OR (u.points_confirmed = ? AND u.registered_at = ?
                       AND u.user_id < ?))""",
        (me["points_confirmed"], me["points_confirmed"], me["registered_at"],
         me["points_confirmed"], me["registered_at"], user_id),
        0,
    )
    return int(ahead) + 1


async def points_to_next(user_id: int) -> int | None:
    """Bir pog'ona yuqoriga chiqish uchun necha ball yetishmayapti."""
    rank = await rank_of(user_id)
    if rank is None or rank == 1:
        return None
    above = await core.fetchall(
        f"""SELECT u.points_confirmed AS points FROM users u
             WHERE {_ELIGIBLE} ORDER BY {_ORDER} LIMIT 1 OFFSET ?""",
        (rank - 2,),
    )
    if not above:
        return None
    me = await core.fetchval(
        "SELECT points_confirmed FROM users WHERE user_id=?", (user_id,), 0
    )
    return max(1, int(above[0]["points"]) - int(me) + 1)


async def board_size() -> int:
    return int(await core.fetchval(
        "SELECT COUNT(*) FROM users u WHERE u.status <> 'banned' AND u.points_confirmed > 0",
        (), 0,
    ))


# ------------------------------------------------------------ umumiy raqamlar
async def totals() -> dict[str, int]:
    row = await core.fetchone(
        """SELECT
             (SELECT COUNT(*) FROM users WHERE status <> 'banned')            AS participants,
             (SELECT COUNT(*) FROM referrals WHERE status='confirmed')        AS confirmed,
             (SELECT COUNT(*) FROM referrals
               WHERE status='pending' AND stage='escrow')                     AS pending,
             (SELECT COUNT(*) FROM referrals WHERE status='suspended')        AS suspended,
             (SELECT COUNT(*) FROM referrals WHERE status='revoked')          AS revoked,
             (SELECT COUNT(*) FROM users WHERE status='banned')               AS banned,
             (SELECT COUNT(*) FROM users WHERE status='flagged')              AS flagged,
             (SELECT COUNT(*) FROM users WHERE liveness='deactivated')        AS dead,
             -- Havolani ochgan, lekin ro'yxatdan o'tmaganlar. Bu firibgarlik
             -- belgisi EMAS — bu voronka raqami: qancha odam yo'lda
             -- to'xtab qolgan. Bu qatorlar ataylab o'chirilmaydi:
             -- taklif egasi birinchi havolani bosgan paytda belgilanadi
             -- va shundayligicha qoladi. Ularni muddati bilan bo'shatsak,
             -- "havolani ochib tashlab ket, keyin boshqasidan kir" degan
             -- teshik ochilardi.
             (SELECT COUNT(*) FROM referrals
               WHERE status='pending' AND stage <> 'escrow')                  AS abandoned"""
    )
    assert row is not None
    return {k: int(row[k] or 0) for k in row.keys()}


async def user_summary(user_id: int) -> dict[str, int | None]:
    """Profil ekrani uchun kerak bo'lgan hamma raqam — bitta so'rovda."""
    row = await core.fetchone(
        """SELECT u.points_confirmed AS points,
                  u.points_pending  AS pending,
                  (SELECT COUNT(*) FROM referrals r
                    WHERE r.inviter_id=u.user_id AND r.status='confirmed')  AS confirmed,
                  (SELECT COUNT(*) FROM referrals r
                    WHERE r.inviter_id=u.user_id
                      AND r.status='pending' AND r.stage='escrow')          AS in_review,
                  (SELECT COUNT(*) FROM referrals r
                    WHERE r.inviter_id=u.user_id AND r.status='suspended')  AS suspended
             FROM users u WHERE u.user_id=?""",
        (user_id,),
    )
    if row is None:
        return {"points": 0, "pending": 0, "confirmed": 0, "in_review": 0,
                "suspended": 0, "rank": None}
    out: dict[str, int | None] = {k: int(row[k] or 0) for k in row.keys()}
    out["rank"] = await rank_of(user_id)
    return out


async def prize_line() -> list[aiosqlite.Row]:
    """Sovrinli o'rinlar chegarasi (TOP-8)."""
    return await leaderboard(limit=config.PRIZE_PLACES)
