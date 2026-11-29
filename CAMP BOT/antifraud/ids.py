"""Telegram ID'sidan hisob yoshini aniqlash.

Telegram foydalanuvchi ID'lari o'sib boradi: kim keyin ro'yxatdan o'tgan
bo'lsa, ID'si katta. Bu tasodif emas, balki tizimning ishlash tartibi.

Bizda esa o'tgan tanlovdan **11 918 ta haqiqiy ID** bor (RISE UP4/users.db),
eng kattasi `8 999 989 537`, oxirgi faollik ~2026-yil 11-iyul. Ya'ni:

    ID > 9 000 000 000  ->  hisob 2026-yil iyulidan KEYIN ochilgan.

Bu taxmin emas, o'lchov. `tools/import_frontier.py` shu ma'lumotni
`id_frontier` jadvaliga ko'chiradi, keyin bot har kuni yangi ID'larni
ko'rib egri chiziqni o'zi aniqlashtirib boradi.

MUHIM: yangi ID — bu AYB EMAS. Telegram'ga endi kirgan o'quvchi ham
haqiqiy ishtirokchi. Shuning uchun yosh uchun jarima chegaralangan va
faqat boshqa belgilar bilan birga ishlaydi.
"""
from __future__ import annotations

import logging
from datetime import datetime, timezone

import config
from db import core

log = logging.getLogger(__name__)

KV_CAMPAIGN_FRONTIER = "campaign_frontier"
KV_CAMPAIGN_FRONTIER_AT = "campaign_frontier_at"
KV_DAY_SCALE = "day_scale"
KV_DAY_SCALE_AT = "day_scale_measured_at"

BUCKET_VETERAN = "veteran"          # 2 yildan eski
BUCKET_ESTABLISHED = "established"  # 6 oy - 2 yil
BUCKET_RECENT = "recent"            # 1 - 6 oy
BUCKET_NEW = "new"                  # 1 oydan yangi
BUCKET_CAMPAIGN_BORN = "campaign_born"  # tanlov boshlangandan keyin ochilgan
BUCKET_UNKNOWN = "unknown"

_day_scale_cache: int | None = None
_day_scale_day: str | None = None


def _day_epoch(day: str) -> int:
    return int(datetime.strptime(day, "%Y-%m-%d")
               .replace(tzinfo=timezone.utc).timestamp())


# ------------------------------------------------------------- kalibrlash
async def day_scale(force: bool = False) -> int:
    """Bir kunda taxminan nechta yangi ID beriladi.

    O'lchanadi, taxmin qilinmaydi: eng ERTA kundagi ID chegarasi bilan eng
    KEYINGI kundagi ID chegarasi orasidagi farqni kunlar soniga bo'lamiz.

    Ikkita nozik joy bor, ikkalasi ham aniq sabab bilan shunday:

    1. Ikkala uchda ham `max_user_id` olinadi, `min_user_id` EMAS.
       `min_user_id` — o'sha kuni ko'rilgan eng KICHIK ID, ya'ni eng eski
       foydalanuvchi. Botga 2015-yilda ochilgan hisob kirsa, u ~1 600 000
       bo'ladi va o'lchov (9 000 000 000 - 1 600 000) / 40 kun = 225 mln/kun
       bo'lib ketardi — mantiqsiz, va natijada har doim boshlang'ich
       qiymatga qaytardi. Chegarani chegara bilan solishtiramiz.

    2. Natija `hi_day` bilan birga saqlanadi. Yangi kun paydo bo'lganda
       qayta o'lchanadi — shuning uchun egri chiziq haqiqatan ham har kuni
       aniqroq bo'lib boradi. Ilgari qiymat bir marta yozilib, keyin
       hech qachon yangilanmasdi.
    """
    global _day_scale_cache, _day_scale_day

    row = await core.fetchone(
        """SELECT
             (SELECT day         FROM id_frontier ORDER BY day ASC  LIMIT 1) lo_day,
             (SELECT max_user_id FROM id_frontier ORDER BY day ASC  LIMIT 1) lo_id,
             (SELECT day         FROM id_frontier ORDER BY day DESC LIMIT 1) hi_day,
             (SELECT max_user_id FROM id_frontier ORDER BY day DESC LIMIT 1) hi_id"""
    )
    hi_day = row["hi_day"] if row else None

    if not force and _day_scale_cache is not None and _day_scale_day == hi_day:
        return _day_scale_cache

    if not force and _day_scale_cache is None:
        saved = await core.kv_get_int(KV_DAY_SCALE)
        saved_day = await core.kv_get(KV_DAY_SCALE_AT)
        if saved and saved_day == hi_day:
            _day_scale_cache, _day_scale_day = saved, hi_day
            return saved

    scale = config.DAY_SCALE_SEED
    if row and row["lo_day"] and hi_day and row["lo_day"] != hi_day:
        days = max(1, (_day_epoch(hi_day) - _day_epoch(row["lo_day"])) // 86400)
        measured = (int(row["hi_id"]) - int(row["lo_id"])) // days
        if 100_000 <= measured <= 50_000_000:
            scale = measured
        else:
            log.warning("O'lchangan DAY_SCALE mantiqsiz (%s ID/kun, %s kun ichida), "
                        "boshlang'ich qiymat olinadi", measured, days)

    _day_scale_cache, _day_scale_day = scale, hi_day
    await core.kv_set(KV_DAY_SCALE, scale)
    if hi_day:
        await core.kv_set(KV_DAY_SCALE_AT, hi_day)
    log.info("DAY_SCALE = %s ID/kun (%s gacha o'lchandi)", scale, hi_day or "—")
    return scale


async def record_sighting(user_id: int, ts: int | None = None) -> None:
    """Bugungi kun uchun ID chegarasini yangilaydi.

    JADVALNING MA'NOSI — BITTA VA O'SIB BORADIGAN CHEGARA
    ----------------------------------------------------
    `max_user_id` = "shu kunga kelib Telegram ID lari shu yergacha yetgan".
    Bu qiymat hech qachon kamaymaydi. `tools/import_frontier.py` ham aynan
    shu ma'noda yozadi.

    Ilgari bu funksiya boshqa ma'noda yozardi: "bugun ko'rilgan eng katta
    ID". Ikkalasi bitta ustunda turgani uchun jadval bir vaqtning o'zida
    ikki xil narsani anglatardi va bu jimgina xato beradi:

      · Sokin kunda botga faqat eski hisoblar kirsa, o'sha kunning
        `max_user_id` si kechagidan PAST bo'lib qolardi. Keyin `estimate()`
        "ID si shu chegaradan yuqori" degan qidiruvda aynan o'sha past
        qatorni topib, 2015-yilda ochilgan hisobni "bugun ochilgan"
        (`new`) deb belgilardi — ya'ni haqiqiy veteranga yangi hisob
        jarimasi tushardi.
      · `day_scale()` esa eng oxirgi kun bilan eng birinchi kun orasidagi
        farqni oladi. Chegara pasayib qolsa, farq manfiy chiqib, o'lchov
        jimgina boshlang'ich qiymatga qaytardi.

    Yechim oddiy: bugungi chegara hech qachon kechagidan past bo'lmaydi.
    `min_user_id` esa faqat ma'lumot uchun — hech qanday qarorda
    ishlatilmaydi.
    """
    day = datetime.fromtimestamp(ts or config.now(), timezone.utc).strftime("%Y-%m-%d")
    prior = int(await core.fetchval(
        "SELECT COALESCE(MAX(max_user_id), 0) FROM id_frontier WHERE day < ?",
        (day,), 0,
    ))
    ceiling = max(int(user_id), prior)
    await core.write(
        """INSERT INTO id_frontier (day, min_user_id, max_user_id, n_seen)
           VALUES (?, ?, ?, 1)
           ON CONFLICT(day) DO UPDATE SET
               min_user_id = MIN(min_user_id, excluded.min_user_id),
               max_user_id = MAX(max_user_id, excluded.max_user_id),
               n_seen      = n_seen + 1""",
        (day, user_id, ceiling),
    )


async def freeze_campaign_frontier() -> int:
    """Tanlov boshlangandagi eng katta ID'ni yozib qo'yadi.

    Shu chiziqdan yuqoridagi har qanday ID — tanlov boshlangandan keyin
    ochilgan hisob. Aynan shu ommaviy soxta ro'yxatdan o'tishning izi.
    Bir marta yoziladi va keyin o'zgarmaydi.
    """
    existing = await core.kv_get_int(KV_CAMPAIGN_FRONTIER)
    if existing:
        return existing

    highest = int(await core.fetchval(
        "SELECT COALESCE(MAX(max_user_id), 0) FROM id_frontier", (), 0
    ))
    if highest <= 0:
        highest = int(await core.fetchval(
            "SELECT COALESCE(MAX(user_id), 0) FROM users", (), 0
        ))
    if highest <= 0:
        # Hech qanday ma'lumot yo'q: `tools/import_frontier.py` ishga
        # tushirilmagan va hali birorta foydalanuvchi ham yo'q. Chegarani
        # to'qib chiqarmaymiz — yolg'on chegara har bir haqiqiy odamni
        # "tanlov paytida ochilgan" deb belgilab qo'yardi.
        log.error(
            "Tanlov ID chegarasi belgilanmadi — id_frontier ham, users ham bo'sh. "
            "E'londan OLDIN `python tools/import_frontier.py` ni ishga tushiring."
        )
        return 0

    # Chegara BIR MARTA muzlatiladi va keyin o'zgarmaydi. Shuning uchun uni
    # qachon muzlatgan bo'lsak, o'sha payt muhim: bot e'londan keyin birinchi
    # marta ishga tushirilsa, chegara allaqachon kelib bo'lgan soxta
    # hisoblarning ustidan o'tadi va ular "eski hisob" bo'lib qoladi.
    # Bu jimgina yuz beradi, shuning uchun ochiq aytamiz.
    known_users = int(await core.fetchval("SELECT COUNT(*) FROM users", (), 0))
    if known_users > 50:
        log.error(
            "DIQQAT: tanlov ID chegarasi KECH belgilanyapti — bazada allaqachon "
            "%s ta foydalanuvchi bor. Ulardan keyin kelganlargina 'yangi hisob' "
            "deb belgilanadi, ilgarigilari esa belgilanmaydi. Guruh tahlili "
            "(/cluster) va boshqa belgilar ishlashda davom etadi.",
            known_users,
        )

    await core.kv_set(KV_CAMPAIGN_FRONTIER, highest)
    await core.kv_set(KV_CAMPAIGN_FRONTIER_AT, config.now())
    log.info("Tanlov chegarasi belgilandi: ID > %s = yangi hisob", highest)
    return highest


async def campaign_frontier() -> int:
    return await core.kv_get_int(KV_CAMPAIGN_FRONTIER, 0) or 0


# ----------------------------------------------------------------- baholash
async def estimate(user_id: int) -> tuple[int | None, str, str]:
    """`(ochilgan_sana_eng_erta, guruh, ishonchlilik)` qaytaradi."""
    frontier = await campaign_frontier()
    if frontier and user_id > frontier:
        return config.now(), BUCKET_CAMPAIGN_BORN, "frontier"

    # `day ASC` — teng chegarali kunlar orasidan eng ERTASI olinadi.
    # Chegara bir necha kun o'zgarmay turishi mumkin (masalan bir kun
    # birorta yangi ID kelmasa). Bunda "keyingi kun" ni olish hisobning
    # yoshini yo'q qilib yuborardi: 25 kunlik hisob "bugun ochilgan"
    # bo'lib chiqardi. Bizda faqat quyi chegara bor, shuning uchun eng
    # erta kun — yagona to'g'ri javob.
    lower = await core.fetchone(
        """SELECT day FROM id_frontier WHERE max_user_id <= ?
            ORDER BY max_user_id DESC, day ASC LIMIT 1""",
        (user_id,),
    )
    if lower is None:
        # ID biz bilgan eng eski chegaradan ham past — ya'ni hisob o'sha
        # sanadan OLDIN ochilgan. Sana o'rniga None qaytariladi: bizda
        # yuqori chegara bor, quyi chegara esa yo'q. Eng eski kunni
        # yozib qo'yish "shu kuni ochilgan" degan noto'g'ri ma'no berardi.
        oldest = await core.fetchone("SELECT MIN(day) d FROM id_frontier")
        if oldest and oldest["d"]:
            return None, BUCKET_VETERAN, "frontier"
        return None, BUCKET_UNKNOWN, "none"

    created_lower = _day_epoch(lower["day"])
    age_days = max(0, (config.now() - created_lower) // 86400)
    if age_days >= 730:
        bucket = BUCKET_VETERAN
    elif age_days >= 180:
        bucket = BUCKET_ESTABLISHED
    elif age_days >= 30:
        bucket = BUCKET_RECENT
    else:
        bucket = BUCKET_NEW
    return created_lower, bucket, "frontier"


# --------------------------------------------------------------- yaqinlik
async def adjacency(id_a: int, id_b: int) -> str:
    """Ikki ID bir-biriga qanchalik yaqin.

    `adjacent` — ikkalasi taxminan 7 daqiqa ichida ochilgan. Ikki notanish
    odam uchun bu deyarli imkonsiz; ketma-ket ochilgan soxta hisoblar uchun
    esa odatiy hol.
    """
    scale = await day_scale()
    gap = abs(int(id_a) - int(id_b))
    if gap <= scale // config.ADJACENT_DIVISOR:
        return "adjacent"
    if gap <= scale // config.NEAR_DIVISOR:
        return "near"
    return "far"


async def cluster_report(inviter_id: int) -> dict:
    """Bitta odam taklif qilganlarni ID bo'yicha tahlil qiladi.

    Butunlay SQL — Telegram'ga bitta ham so'rov yuborilmaydi, shuning uchun
    bu tekshiruvni istagancha tez-tez ishlatsa bo'ladi.
    """
    rows = await core.fetchall(
        """SELECT r.invitee_id, r.created_at, r.status,
                  u.account_age_bucket, u.trust_score
             FROM referrals r JOIN users u ON u.user_id = r.invitee_id
            WHERE r.inviter_id=? AND r.status <> 'revoked'
            ORDER BY r.invitee_id""",
        (inviter_id,),
    )
    n = len(rows)
    report: dict = {
        "inviter_id": inviter_id, "n": n, "adjacent_pairs": 0, "near_pairs": 0,
        "adjacent_ratio": 0.0, "campaign_born": 0,
        "min_gap": None, "median_gap": None, "suspicion": 0, "verdict": "clean",
    }
    if n < 2:
        return report

    scale = await day_scale()
    adj_limit = scale // config.ADJACENT_DIVISOR
    near_limit = scale // config.NEAR_DIVISOR

    ids = [int(r["invitee_id"]) for r in rows]
    gaps = [ids[i + 1] - ids[i] for i in range(len(ids) - 1)]
    report["min_gap"] = min(gaps)
    report["median_gap"] = sorted(gaps)[len(gaps) // 2]
    report["adjacent_pairs"] = sum(1 for g in gaps if g <= adj_limit)
    report["near_pairs"] = sum(1 for g in gaps if g <= near_limit)
    report["adjacent_ratio"] = round(report["adjacent_pairs"] / len(gaps), 3)
    report["campaign_born"] = sum(
        1 for r in rows if r["account_age_bucket"] == BUCKET_CAMPAIGN_BORN
    )

    if n >= config.CLUSTER_MIN_N:
        score = 0
        if report["adjacent_ratio"] >= config.CLUSTER_ADJ_RATIO:
            score += 3
        if report["campaign_born"] / n >= 0.5:
            score += 2
        if report["adjacent_pairs"] >= 3:
            score += 2
        report["suspicion"] = score
        report["verdict"] = (
            "high" if score >= 5 else "medium" if score >= 3 else "low" if score else "clean"
        )
    return report
