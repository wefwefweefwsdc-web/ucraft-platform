"""Takliflar — holat mashinasi.

    yaratildi (start) -> subscribe -> escrow -> pending
                                                    |
                          tekshiruv — HECH KIM KUTMAYDI
                                                    v
                                               confirmed
                                                 /    \
                   obunadan chiqdi (qaytarsa bo'ladi)   hisob o'chdi
                               v                             v
                          suspended  --24 soat--------->  revoked

Ikkita qat'iy qoida bor va ular ikkalasi ham SHU YERDA amal qiladi:

1. Holat o'zgarishi HAR DOIM shartli UPDATE bilan qilinadi
   (`WHERE id=? AND status='confirmed'`). O'zgarish bo'lmasa —
   `rowcount == 0` — daftarga hech narsa yozilmaydi. Shu sabab bir
   taklif uchun ballni ikki marta qo'shib yoki ayirib bo'lmaydi.

2. Ball daftariga yozuv faqat holat haqiqatan o'zgargandan keyin qo'shiladi,
   va bu bitta tranzaksiya ichida bo'ladi. Yarim bajarilgan amal qolmaydi.
"""
from __future__ import annotations

import logging
import secrets

import aiosqlite

import config

from . import core, ledger

log = logging.getLogger(__name__)

# Onboarding bosqichlari.
#
# STAGE_CAPTCHA endi "qator yaratildi, onboarding tugamadi" degani —
# captcha botdan olib tashlangan. Nomi va qiymati o'zgartirilmadi,
# chunki `referrals.stage` ustunida CHECK cheklovi bor va jonli bazada
# shu qiymatdagi qatorlar yotibdi; qayta nomlash foydasiz ko'chirish
# bo'lardi.
STAGE_CAPTCHA = "captcha"
STAGE_SUBSCRIBE = "subscribe"
STAGE_PHONE = "phone"
STAGE_ESCROW = "escrow"
STAGE_SETTLED = "settled"
STAGE_ORDER = [STAGE_CAPTCHA, STAGE_SUBSCRIBE, STAGE_PHONE, STAGE_ESCROW, STAGE_SETTLED]

# Blok sababli bekor qilingan taklifning SABABI. Bu — mashina o'qiydigan
# belgi, odamga ko'rsatiladigan matn emas.
#
# `reopen_after_unban` aynan shu satrni qidiradi: blok olib tashlanganda
# faqat blok tufayli bekor qilinganlar qaytariladi, boshqalari emas.
# Shuning uchun blok sababli bekor qiladigan HAR BIR joy shu doimiyni
# ishlatishi shart. Ilgari sweeper o'z o'rniga `texts.REASON_BANNED`
# (odamga ko'rsatiladigan o'zbekcha jumla) yozardi — `/unban` uni topa
# olmasdi va o'sha ballar butunlay yo'qolib ketardi.
REASON_BAN_CASCADE = "ban_cascade"


# ------------------------------------------------------------ havola kodlari
def _new_code() -> str:
    body = "".join(secrets.choice(config.CODE_ALPHABET) for _ in range(config.CODE_LENGTH))
    return config.CODE_PREFIX + body


async def get_or_create_code(user_id: int) -> str:
    """Foydalanuvchining shaxsiy kodi. Bor bo'lsa — o'shani qaytaradi.

    Kod `user_id` emas, tasodifiy belgilar. Sababi jiddiy: agar havola
    `?start=<user_id>` bo'lsa, raqib sizning havolangizga ataylab soxta
    hisoblarni yuborib, sizni shu tizimning o'zi bilan bloklatib qo'yishi
    mumkin edi. Tasodifiy kod buni imkonsiz qiladi.
    """
    existing = await core.fetchval(
        "SELECT code FROM referral_codes WHERE owner_id=? AND active=1 ORDER BY created_at LIMIT 1",
        (user_id,),
    )
    if existing:
        return str(existing)

    for _ in range(12):
        code = _new_code()
        try:
            changed = await core.write(
                """INSERT INTO referral_codes (code, owner_id, created_at)
                   VALUES (?, ?, ?) ON CONFLICT DO NOTHING""",
                (code, user_id, config.now()),
            )
        except aiosqlite.IntegrityError:
            continue
        if changed:
            return code
    raise RuntimeError(f"Kod yaratib bo'lmadi: {user_id}")


async def code_owner(code: str) -> int | None:
    """Kod egasining ID'si. Kod noto'g'ri yoki o'chirilgan bo'lsa — None."""
    return await core.fetchval(
        "SELECT owner_id FROM referral_codes WHERE code=? AND active=1 AND killed=0",
        (code.strip().upper(),),
    )


async def kill_code(code: str) -> None:
    """Kodni ishdan chiqaradi (kod tarqalib ketgan bo'lsa)."""
    await core.write(
        "UPDATE referral_codes SET active=0, killed=1 WHERE code=?", (code.strip().upper(),)
    )


# --------------------------------------------------------------- yaratish
async def create(inviter_id: int, invitee_id: int, code: str | None) -> aiosqlite.Row | None:
    """Taklif qatorini yaratadi. Qator ONBOARDINGDAN OLDIN yoziladi.

    Shunday qilinishining sababi: bot qayta ishga tushsa yoki odam ikki kun
    yo'qolib ketsa ham, kim kimni taklif qilgani yozilib qolgan bo'ladi.

    Qaytaradi:
        yangi qator  — muvaffaqiyatli
        None         — bu odam allaqachon boshqa (yoki shu) havola bilan
                       kelgan, yoki o'zini o'zi taklif qilmoqchi.
    """
    if inviter_id == invitee_id:
        return None
    try:
        async with core.transaction() as c:
            cur = await c.execute(
                """INSERT INTO referrals (inviter_id, invitee_id, code_used, created_at)
                   VALUES (?, ?, ?, ?)
                   ON CONFLICT DO NOTHING""",
                (inviter_id, invitee_id, code, config.now()),
            )
            if cur.rowcount == 0:
                return None
            if code:
                await c.execute(
                    "UPDATE referral_codes SET uses = uses + 1 WHERE code=?", (code,)
                )
            cur = await c.execute("SELECT * FROM referrals WHERE invitee_id=?", (invitee_id,))
            return await cur.fetchone()
    except aiosqlite.IntegrityError as exc:
        # CHECK (inviter_id <> invitee_id) yoki tashqi kalit
        log.warning("Taklif yaratilmadi %s -> %s: %s", inviter_id, invitee_id, exc)
        return None


# ----------------------------------------------------------------- o'qish
async def get(ref_id: int) -> aiosqlite.Row | None:
    return await core.fetchone("SELECT * FROM referrals WHERE id=?", (ref_id,))


async def by_invitee(invitee_id: int) -> aiosqlite.Row | None:
    return await core.fetchone("SELECT * FROM referrals WHERE invitee_id=?", (invitee_id,))


async def _get_in(c: aiosqlite.Connection, ref_id: int) -> aiosqlite.Row:
    cur = await c.execute("SELECT * FROM referrals WHERE id=?", (ref_id,))
    row = await cur.fetchone()
    assert row is not None, f"Taklif topilmadi: {ref_id}"
    return row


_FOR_INVITER = """
    SELECT r.*, u.username, u.first_name, u.last_name, u.liveness, u.trust_score,
           u.account_age_bucket, u.has_photo, u.is_premium,
           u.status AS user_status,
           (SELECT COUNT(*) FROM referrals r2
             WHERE r2.inviter_id = r.invitee_id
               AND r2.status = 'confirmed')            AS own_confirmed
      FROM referrals r JOIN users u ON u.user_id = r.invitee_id
     WHERE r.inviter_id=?"""

# `own_confirmed` — bu odamning O'ZI nechta odamni olib kelgani. "Qanday
# odamlar qo'shilyapti" degan savolga eng aniq javob shu: haqiqiy
# ishtirokchi o'zi ham taklif qiladi, bir martalik soxta hisob esa
# hech kimni olib kelmaydi. Boshqa hech qayerda ko'rsatilmaydi.


async def for_inviter(inviter_id: int, statuses: tuple[str, ...] | None = None,
                      limit: int | None = None, offset: int = 0,
                      ) -> list[aiosqlite.Row]:
    """Bitta odam taklif qilganlar, eng eskisidan boshlab.

    `limit` berilmasa — hammasi (`/cluster` shunday ishlatadi). Berilsa,
    sahifalab beradi: admin panelidagi ro'yxat bitta xabarga sig'ishi kerak.
    """
    sql, params = _FOR_INVITER, [inviter_id]
    if statuses:
        sql += f" AND r.status IN ({','.join('?' * len(statuses))})"
        params += list(statuses)
    sql += " ORDER BY r.created_at"
    if limit is not None:
        sql += " LIMIT ? OFFSET ?"
        params += [limit, offset]
    return await core.fetchall(sql, tuple(params))


async def counts(inviter_id: int) -> dict[str, int]:
    """{'pending': 2, 'confirmed': 7, ...} — hamma holat bo'yicha son."""
    rows = await core.fetchall(
        "SELECT status, COUNT(*) n FROM referrals WHERE inviter_id=? GROUP BY status",
        (inviter_id,),
    )
    out = {"pending": 0, "confirmed": 0, "suspended": 0, "revoked": 0}
    for r in rows:
        out[r["status"]] = int(r["n"])
    return out


async def recent_count(inviter_id: int, since: int) -> int:
    """Berilgan vaqtdan keyin nechta taklif kelgan (tezlik nazorati uchun)."""
    return int(await core.fetchval(
        """SELECT COUNT(*) FROM referrals
            WHERE inviter_id=? AND created_at >= ? AND status <> 'revoked'""",
        (inviter_id, since), 0,
    ))


# ---------------------------------------------------------------- bosqichlar
async def set_stage(ref_id: int, stage: str) -> None:
    """Bosqichni belgilaydi. Faqat oldinga siljiydi, orqaga qaytmaydi."""
    if stage not in STAGE_ORDER:
        raise ValueError(f"Noma'lum bosqich: {stage}")
    order = STAGE_ORDER.index(stage)
    cases = " ".join(
        f"WHEN '{s}' THEN {i}" for i, s in enumerate(STAGE_ORDER)
    )
    await core.write(
        f"""UPDATE referrals SET stage=?
             WHERE id=? AND status='pending'
               AND (CASE stage {cases} ELSE -1 END) < ?""",
        (stage, ref_id, order),
    )


async def enter_escrow(ref_id: int, hold_seconds: int) -> int | None:
    """Onboarding tugadi — taklif kutish davriga o'tadi.

    Kutish muddati onboarding TUGAGAN paytdan boshlanadi, havola bosilgan
    paytdan emas: shunda uzaytirilgan kutish rostdan ham to'liq kuzatiladi.
    Tanlov tugash vaqtidan oshib ketmaydi.

    `hold_seconds=0` — oddiy taklif uchun odatdagi holat. Unda `hold_until`
    hozirgi vaqtga teng bo'ladi va qator A bosqichi uchun DARROV tayyor
    bo'ladi. `hold_until` ni NULL qilib qo'yish MUMKIN EMAS: sweeper
    `hold_until IS NOT NULL` shartini talab qiladi (`due_for_settlement`)
    va bunday qator tekshiruvchiga umuman ko'rinmay, abadiy osilib qolardi.
    """
    hold_until = min(config.now() + hold_seconds, config.CONTEST_END)
    # `stage NOT IN ('escrow','settled')` — ya'ni FAQAT bir marta o'tadi.
    # Ilgari shart `stage <> 'settled'` edi va allaqachon kutishdagi qator
    # ham unga to'g'ri kelardi: odam oxirgi tugmani ikki marta bossa,
    # taklif qiluvchiga ikkita "+50 ball yo'lda" xabari ketardi va kutish
    # muddati har bosishda qaytadan boshlanardi.
    changed = await core.write(
        """UPDATE referrals SET stage='escrow', hold_until=?
            WHERE id=? AND status='pending' AND stage NOT IN ('escrow','settled')""",
        (hold_until, ref_id),
    )
    if not changed:
        return None
    ref = await get(ref_id)
    if ref:
        async with core.transaction() as c:
            await ledger.refresh_cache(c, ref["inviter_id"])
    return hold_until


def hold_ceiling() -> int:
    """Kutish muddatini eng ko'pi bilan qachongacha uzaytirish mumkin.

    Tanlov davom etayotganda — tanlov tugash vaqti. Sababi oddiy: kutish
    muddati tanlovdan oshib ketsa, o'sha taklif hech qachon hal
    qilinmaydi va odam balini ololmaydi.

    Tanlov TUGAGANDAN keyin esa aynan shu chegara zarar keltiradi.
    `min(hozir + 1 soat, CONTEST_END)` allaqachon o'tib ketgan vaqtni
    beradi, ya'ni "keyinroq qayta ko'r" degan buyruq "hoziroq qayta ko'r"
    ga aylanadi. `due_for_settlement` o'sha qatorni darrov qaytadan
    beradi va `tier_settle` ularni har 60 soniyada qayta tekshiraveradi —
    yakuniy hisob-kitobdan oldingi ikki soatda Telegram so'rovlar
    limitini behuda yeb qo'yadi. Aynan o'sha limit sovrin kimga tegishini
    hal qiladigan yurishga kerak.

    Shuning uchun tanlovdan keyin chegara hisob-kitob vaqtiga suriladi:
    bu qatorlarni yakuniy tekshiruv baribir to'liq ko'rib chiqadi.
    """
    now = config.now()
    if now < config.CONTEST_END:
        return config.CONTEST_END
    return max(config.SETTLEMENT_AT, now + 3600)


async def extend_hold(ref_id: int, until: int, reason: str) -> None:
    await core.write(
        """UPDATE referrals SET hold_until = MAX(COALESCE(hold_until, 0), ?),
                                suspend_reason=?
            WHERE id=? AND status='pending'""",
        (min(until, hold_ceiling()), reason, ref_id),
    )


async def clear_hold(ref_id: int, reason: str | None = None) -> None:
    """Kutish muddatini HOZIRGI vaqtga tushiradi — `extend_hold` qila olmaydi.

    `extend_hold` ataylab MAX() bilan yozadi: parallel ishlayotgan ikki
    tekshiruv bir-birining muddatini qisqartirib yubormasligi kerak.
    Lekin bitta holat bor — odam kanaldan chiqib ketgani uchun qator 24
    soatga surilgan, keyin esa obunani QAYTA TIKLAGAN. Uni yana bir kun
    kutdirishning ma'nosi yo'q.

    `hold_until` NULL QILINMAYDI: `due_for_settlement` uni `IS NOT NULL`
    deb talab qiladi, ya'ni NULL qator hisob-kitobdan butunlay tushib
    qolardi va ball hech qachon berilmasdi.
    """
    await core.write(
        "UPDATE referrals SET hold_until=?, suspend_reason=? "
        "WHERE id=? AND status='pending'",
        (config.now(), reason, ref_id),
    )


# ------------------------------------------------------------- holat o'zgarishi
async def confirm(ref_id: int, *, trust: int | None = None, actor: str = "system") -> bool:
    """Kutish tugadi va hamma tekshiruv o'tdi — ball beriladi."""
    async with core.transaction() as c:
        cur = await c.execute(
            """UPDATE referrals
                  SET status='confirmed', stage='escrow', confirmed_at=?,
                      trust_at_confirm=?, checks_passed = checks_passed + 1,
                      last_check_at=?, suspended_at=NULL, suspend_reason=NULL
                WHERE id=? AND status='pending'""",
            (config.now(), trust, config.now(), ref_id),
        )
        if cur.rowcount == 0:
            return False
        ref = await _get_in(c, ref_id)
        await ledger.append(
            c, user_id=ref["inviter_id"], delta=ref["points"],
            kind=ledger.KIND_CONFIRM, referral_id=ref_id, epoch=ref["epoch"], actor=actor,
        )
        await ledger.refresh_cache(c, ref["inviter_id"])
    return True


async def suspend(ref_id: int, reason: str, *, actor: str = "system") -> bool:
    """Ball vaqtincha olib qo'yiladi (masalan, do'st kanaldan chiqdi).

    Bu `revoked` emas — obunani tiklasa, ball qaytadi.
    """
    async with core.transaction() as c:
        cur = await c.execute(
            """UPDATE referrals
                  SET status='suspended', suspended_at=?, suspend_reason=?, last_check_at=?
                WHERE id=? AND status='confirmed'""",
            (config.now(), reason, config.now(), ref_id),
        )
        if cur.rowcount == 0:
            return False
        ref = await _get_in(c, ref_id)
        await ledger.append(
            c, user_id=ref["inviter_id"], delta=-ref["points"],
            kind=ledger.KIND_REVOKE, referral_id=ref_id, epoch=ref["epoch"],
            reason=reason, actor=actor,
        )
        await ledger.refresh_cache(c, ref["inviter_id"])
    return True


async def restore(ref_id: int, *, actor: str = "system") -> bool:
    """Olib qo'yilgan taklif qaytariladi.

    Ikkala holatni ham qabul qiladi:

    · `suspended` — vaqtincha olingan (do'st kanaldan chiqib ketgan).
    · `revoked` — butunlay bekor qilingan. Admin `/revoke` ni xato bosishi
      mumkin, yoki tekshiruv noto'g'ri ishlagani keyin aniqlanadi.

    Ilgari bu funksiya faqat `suspended` ni qidirardi. Ya'ni `/revoke` ni
    QAYTARIB BO'LMASDI: `/restore` jimgina "bu holatda emas" deb javob
    berardi va odam balini qaytarishning yagona yo'li bazaga qo'lda
    kirish bo'lib qolardi.

    Muhim farq: hech qachon tasdiqlanmagan yozuv (`confirmed_at` bo'sh)
    `confirmed` ga EMAS, `pending` ga qaytadi. Unga ball hech qachon
    berilmagan — uni to'g'ridan to'g'ri tasdiqlash tekshiruvni butunlay
    chetlab o'tish bo'lardi. U navbatga tushadi va odatdagi tekshiruvdan
    o'tib, haqiqatan loyiq bo'lsa ballni sweeper beradi.

    `epoch` bir pog'ona oshadi — shunda daftarga yangi `+50` yozuvi
    sig'adi va tarixda `-50` ham, `+50` ham ko'rinib turadi.
    """
    async with core.transaction() as c:
        cur = await c.execute(
            "SELECT * FROM referrals WHERE id=? AND status IN ('suspended','revoked')",
            (ref_id,),
        )
        before = await cur.fetchone()
        if before is None:
            return False

        if not before["confirmed_at"]:
            # Ball berilmagan edi — daftarga hech narsa yozilmaydi.
            # `hold_until = hozir` qilib qo'yamiz: keyingi tekshiruv
            # (har 60 soniyada) uni darrov qo'lga oladi.
            cur = await c.execute(
                """UPDATE referrals
                      SET epoch = epoch + 1, status='pending', stage='escrow',
                          hold_until=?, suspended_at=NULL, suspend_reason=NULL,
                          revoked_at=NULL, revoke_reason=NULL, last_check_at=?
                    WHERE id=? AND status IN ('suspended','revoked')""",
                (config.now(), config.now(), ref_id),
            )
            if cur.rowcount == 0:
                return False
            # Daftarga yozilmasa ham, KESH yangilanishi shart: yozuv yana
            # "kutishda" holatiga qaytdi, ya'ni `points_pending` o'zgardi.
            # Busiz odam profilida "tekshiruvda +50" ko'rinmay qolardi va
            # buni faqat `/recount` ochib berardi.
            await ledger.refresh_cache(c, before["inviter_id"])
            return True

        cur = await c.execute(
            """UPDATE referrals
                  SET epoch = epoch + 1, status='confirmed', confirmed_at=?,
                      suspended_at=NULL, suspend_reason=NULL,
                      revoked_at=NULL, revoke_reason=NULL,
                      checks_passed = checks_passed + 1, last_check_at=?
                WHERE id=? AND status IN ('suspended','revoked')""",
            (config.now(), config.now(), ref_id),
        )
        if cur.rowcount == 0:
            return False
        ref = await _get_in(c, ref_id)
        await ledger.append(
            c, user_id=ref["inviter_id"], delta=ref["points"],
            kind=ledger.KIND_CONFIRM, referral_id=ref_id, epoch=ref["epoch"],
            reason="qayta tiklandi", actor=actor,
        )
        await ledger.refresh_cache(c, ref["inviter_id"])
    return True


async def revoke(ref_id: int, reason: str, *, actor: str = "system",
                 kind: str = ledger.KIND_REVOKE) -> bool:
    """Taklif butunlay bekor qilinadi.

    Ball faqat `confirmed` holatdan bekor qilinganda ayiriladi:
    `pending` da ball hali berilmagan, `suspended` da esa allaqachon
    ayirilgan. Shu sabab ball ikki marta ayirilmaydi.
    """
    async with core.transaction() as c:
        cur = await c.execute("SELECT * FROM referrals WHERE id=?", (ref_id,))
        before = await cur.fetchone()
        if before is None or before["status"] == "revoked":
            return False

        cur = await c.execute(
            """UPDATE referrals SET status='revoked', revoked_at=?, revoke_reason=?
                WHERE id=? AND status <> 'revoked'""",
            (config.now(), reason, ref_id),
        )
        if cur.rowcount == 0:
            return False

        if before["status"] == "confirmed":
            await ledger.append(
                c, user_id=before["inviter_id"], delta=-before["points"],
                kind=kind, referral_id=ref_id, epoch=before["epoch"],
                reason=reason, actor=actor,
            )
        await ledger.refresh_cache(c, before["inviter_id"])
    return True


async def mark_checked(ref_id: int) -> None:
    await core.write(
        "UPDATE referrals SET last_check_at=?, checks_passed = checks_passed + 1 WHERE id=?",
        (config.now(), ref_id),
    )


# --------------------------------------------------------------- ban / unban
async def revoke_all_for_ban(user_id: int, actor: str) -> list[int]:
    """Bloklangan foydalanuvchi bilan bog'liq hamma taklifni bekor qiladi.

    Ikki yo'nalish ham: bu odam TAKLIF QILGANLARI ham, bu odamni KIM taklif
    qilgan bo'lsa o'sha ham. Ikkinchisi — soxta hisoblar hujumini to'xtatadigan
    yo'nalish.

    Ballari o'zgargan foydalanuvchilar ro'yxatini qaytaradi (xabar berish uchun).
    """
    rows = await core.fetchall(
        """SELECT id, inviter_id FROM referrals
            WHERE (inviter_id=? OR invitee_id=?) AND status <> 'revoked'""",
        (user_id, user_id),
    )
    touched: set[int] = set()
    for r in rows:
        if await revoke(r["id"], REASON_BAN_CASCADE, actor=actor, kind=ledger.KIND_BAN):
            touched.add(int(r["inviter_id"]))
    return sorted(touched)


async def reopen_after_unban(user_id: int) -> int:
    """Blok olib tashlandi — takliflar qayta tekshiruvga qo'yiladi.

    Ko'r-ko'rona qaytarilmaydi: `pending` ga tushadi va odatdagi tekshiruvdan
    qayta o'tadi. Blok davomida taklif qilinganlar o'chib ketgan bo'lishi mumkin.
    """
    changed = await core.write(
        """UPDATE referrals
              SET status='pending', epoch = epoch + 1, revoked_at=NULL, revoke_reason=NULL,
                  confirmed_at=NULL, suspended_at=NULL, suspend_reason=NULL,
                  hold_until=?
            WHERE (inviter_id=? OR invitee_id=?)
              AND status='revoked' AND revoke_reason=?""",
        (config.now(), user_id, user_id, REASON_BAN_CASCADE),
    )
    if changed:
        rows = await core.fetchall(
            "SELECT DISTINCT inviter_id FROM referrals WHERE inviter_id=? OR invitee_id=?",
            (user_id, user_id),
        )
        async with core.transaction() as c:
            for r in rows:
                await ledger.refresh_cache(c, int(r["inviter_id"]))
    return changed


# ------------------------------------------------------------- sweeper uchun
async def due_for_settlement(limit: int = 200) -> list[aiosqlite.Row]:
    """Kutish muddati tugagan takliflar (A bosqichi)."""
    return await core.fetchall(
        """SELECT * FROM referrals
            WHERE status='pending' AND stage='escrow'
              AND hold_until IS NOT NULL AND hold_until <= ?
            ORDER BY hold_until LIMIT ?""",
        (config.now(), limit),
    )


async def all_escrow_ids() -> list[int]:
    """Kutishdagi HAMMA taklif id'si — yakuniy hisob-kitob uchun.

    `due_for_settlement` muddat bo'yicha ishlaydi va bir qator yakunlanmasa
    uni qayta-qayta qaytaraveradi. Yakuniy hisob-kitobda ro'yxat BIR MARTA
    olinadi, shunda aylanma albatta tugaydi.
    """
    rows = await core.fetchall(
        "SELECT id FROM referrals WHERE status='pending' AND stage='escrow' ORDER BY id"
    )
    return [int(r["id"]) for r in rows]


async def get_many(ids: list[int]) -> list[aiosqlite.Row]:
    if not ids:
        return []
    marks = ",".join("?" * len(ids))
    return await core.fetchall(
        f"SELECT * FROM referrals WHERE id IN ({marks}) ORDER BY id", tuple(ids)
    )


async def suspended_past_grace(limit: int = 200) -> list[aiosqlite.Row]:
    """Muhlati o'tib ketgan `suspended` takliflar — bekor qilinadi."""
    return await core.fetchall(
        """SELECT * FROM referrals
            WHERE status='suspended' AND suspended_at <= ?
            ORDER BY suspended_at LIMIT ?""",
        (config.now() - config.SUSPEND_GRACE_SECONDS, limit),
    )


async def confirmed_batch(after_id: int = 0, limit: int = 200) -> list[aiosqlite.Row]:
    """Tasdiqlangan takliflarni bo'lak-bo'lak o'qish (C va E bosqichlari)."""
    return await core.fetchall(
        """SELECT * FROM referrals
            WHERE status IN ('confirmed','suspended') AND id > ?
            ORDER BY id LIMIT ?""",
        (after_id, limit),
    )


