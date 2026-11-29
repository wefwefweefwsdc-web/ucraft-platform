"""Ishonch balli — barcha belgilarni bitta raqamga jamlaydi.

Boshlang'ich ball 50. Har bir belgi uni ko'taradi yoki tushiradi.
Natija 0 va 100 orasida bo'ladi.

Ikki qoida ataylab shunday qilingan:

1. **Bitta belgi hech qachon yetarli emas.** Eng katta jarima −35, eng
   past chegara esa 25 — ya'ni avtomatik rad etish uchun kamida uchta
   mustaqil belgi kerak. Yangi Telegram hisobining o'zi hech kimni
   tanlovdan chiqarmaydi.

2. **Ball past bo'lsa ham botdan foydalanish to'xtamaydi.** Faqat taklif
   uchun beriladigan ball tekshiruvda uzoqroq turadi yoki berilmaydi.

Har bir belgi `trust_detail` ustuniga JSON bo'lib yoziladi, shuning uchun
adminlar "nega bu odamga 32 ball berilgan?" degan savolga aniq javob
oladi — bu qaror qabul qilishda eng muhim narsa.
"""
from __future__ import annotations

import logging
from dataclasses import dataclass, field

from aiogram import Bot
from aiogram.exceptions import TelegramAPIError

import config
from db import core, users

from . import ids

log = logging.getLogger(__name__)

# DIQQAT: bu "yo'nalish"lar endi hech qanday qaror qabul qilmaydi.
# Ball hisoblanadi va saqlanadi, chunki admin ekranida ko'rsatiladi va
# yakuniy g'oliblarni qo'lda tekshirishda asqotadi — lekin u hech kimni
# to'smaydi, kutdirmaydi va rad etmaydi. Yagona to'siq — kanallarga obuna.
ROUTE_AUTO = "auto_confirm"
ROUTE_EXTENDED = "extended_escrow"
ROUTE_REVIEW = "admin_review"
ROUTE_REJECT = "auto_reject"

# Musbat belgilar
W_VETERAN = 20
W_ESTABLISHED = 12
W_RECENT = 5
W_PREMIUM = 12
W_PHOTO = 10
W_USERNAME = 8
W_RETURN = 10

# Manfiy belgilar
W_CAMPAIGN_BORN = -25
W_ADJACENT = -35
W_NEAR = -12
W_CLUSTER = -25
W_DEAD = -50

AGE_PENALTY_FLOOR = -25  # yosh uchun jarima shundan pastga tushmaydi
# ID yaqinligiga asoslangan JAMI jarima (adjacency + cluster) shundan
# pastga tushmaydi — ikkalasi bitta dalilni o'lchaydi, pastda batafsil.
ID_PENALTY_FLOOR = -35


@dataclass
class Score:
    value: int
    detail: dict[str, int] = field(default_factory=dict)

    @property
    def route(self) -> str:
        if self.value >= config.TRUST_AUTO_CONFIRM:
            return ROUTE_AUTO
        if self.value >= config.TRUST_EXTENDED_ESCROW:
            return ROUTE_EXTENDED
        if self.value >= config.TRUST_ADMIN_REVIEW:
            return ROUTE_REVIEW
        return ROUTE_REJECT

    def explain(self) -> str:
        """Admin ekrani uchun: qaysi belgi necha ball bergani."""
        lines = [f"<b>{self.value}</b> ball (boshlang'ich {config.TRUST_BASE})"]
        for key, delta in sorted(self.detail.items(), key=lambda kv: -abs(kv[1])):
            sign = "+" if delta > 0 else ""
            lines.append(f"  {sign}{delta} — {LABELS.get(key, key)}")
        return "\n".join(lines)


LABELS = {
    "age": "hisob yoshi",
    "premium": "Telegram Premium",
    "photo": "profil rasmi bor",
    "username": "foydalanuvchi nomi bor",
    "return": "keyin qaytib kelgan",
    "adjacency": "ID qo'shni hisoblarga yaqin",
    "cluster": "taklif qilinganlar bir guruhga o'xshaydi",
    "id_overlap": "ID belgilari bir-birini takrorlagani uchun tuzatish",
    "liveness": "hisob holati",
    "override": "admin qo'lda o'zgartirgan",
}


# ------------------------------------------------------------------ hisoblash
async def compute(user_id: int) -> Score:
    user = await users.get(user_id)
    if user is None:
        return Score(config.TRUST_BASE)

    if user["trust_override"]:
        return Score(int(user["trust_score"]), {"override": 0})

    detail: dict[str, int] = {}

    # --- hisob yoshi (jarima chegaralangan)
    bucket = user["account_age_bucket"]
    age_points = {
        ids.BUCKET_VETERAN: W_VETERAN,
        ids.BUCKET_ESTABLISHED: W_ESTABLISHED,
        ids.BUCKET_RECENT: W_RECENT,
        ids.BUCKET_NEW: 0,
        ids.BUCKET_CAMPAIGN_BORN: W_CAMPAIGN_BORN,
    }.get(bucket, 0)
    if age_points:
        detail["age"] = max(age_points, AGE_PENALTY_FLOOR)

    # --- profil
    if user["is_premium"]:
        detail["premium"] = W_PREMIUM
    if user["has_photo"]:
        detail["photo"] = W_PHOTO
    if user["username"]:
        detail["username"] = W_USERNAME

    # --- 24 soatdan keyin qaytib kelgan (dastur bunday qilmaydi)
    if user["heartbeat_at"]:
        detail["return"] = W_RETURN

    # --- hisob holati
    if user["liveness"] in ("deactivated", "notfound"):
        detail["liveness"] = W_DEAD

    # --- ID yaqinligi: shu odamni taklif qilgan kishining boshqa do'stlari
    inviter_id = await core.fetchval(
        "SELECT inviter_id FROM referrals WHERE invitee_id=?", (user_id,)
    )
    if inviter_id:
        neighbours = await core.fetchall(
            """SELECT invitee_id FROM referrals
                WHERE inviter_id=? AND invitee_id<>? AND status<>'revoked'
                ORDER BY ABS(invitee_id - ?) LIMIT 5""",
            (inviter_id, user_id, user_id),
        )
        worst = "far"
        for row in neighbours:
            rel = await ids.adjacency(user_id, int(row["invitee_id"]))
            if rel == "adjacent":
                worst = "adjacent"
                break
            if rel == "near":
                worst = "near"
        if worst == "adjacent":
            detail["adjacency"] = W_ADJACENT
        elif worst == "near":
            detail["adjacency"] = W_NEAR

        report = await ids.cluster_report(int(inviter_id))
        if report["verdict"] == "high":
            detail["cluster"] = W_CLUSTER
        elif report["verdict"] == "medium":
            detail["cluster"] = W_CLUSTER // 2

        # `adjacency` va `cluster` — BITTA dalilning ikki ko'rinishi.
        #
        # Ikkalasi ham ID lar orasidagi masofani o'lchaydi: birinchisi shu
        # odam bilan uning eng yaqin qo'shnisini, ikkinchisi esa o'sha
        # guruhning umumiy holatini. `cluster_report` da "high" bahoni
        # faqat yaqinlik belgilarining o'zi ham beradi (nisbat +3,
        # uchtadan ortiq yaqin juftlik +2 = 5). Ya'ni bitta kuzatuv
        # -35 va -25 bo'lib ikki marta hisoblanardi: jami -60. Boshlang'ich
        # 50 dan bu darrov 0 ga tushadi va odam avtomatik rad etiladi —
        # "bitta belgi hech qachon yetarli emas" degan qoidaga zid.
        #
        # Shuning uchun ID ga asoslangan jarimalarning YIG'INDISI eng katta
        # bitta jarimadan (-35) oshmaydi. Ikkala belgi ham jurnalda
        # ko'rinib turadi — admin nimaga qaraganini bilishi kerak — lekin
        # ballga ta'siri bir marta hisoblanadi.
        id_total = detail.get("adjacency", 0) + detail.get("cluster", 0)
        if id_total < ID_PENALTY_FLOOR:
            detail["id_overlap"] = ID_PENALTY_FLOOR - id_total

    value = max(0, min(100, config.TRUST_BASE + sum(detail.values())))
    return Score(value, detail)


async def compute_and_store(user_id: int) -> Score:
    score = await compute(user_id)
    await users.set_trust(user_id, score.value, score.detail)
    return score


# --------------------------------------------------------------- profil rasmi
async def refresh_photo(bot: Bot, user_id: int) -> bool | None:
    """Profil rasmi bormi? Soxta hisoblarda odatda bo'lmaydi."""
    try:
        photos = await bot.get_user_profile_photos(user_id=user_id, limit=1)
    except TelegramAPIError as exc:
        log.debug("Profil rasmini tekshirib bo'lmadi (%s): %s", user_id, exc)
        return None
    has = bool(photos.total_count)
    await core.write("UPDATE users SET has_photo=? WHERE user_id=?", (int(has), user_id))
    return has


# ------------------------------------------------------------------- yosh
async def refresh_age(user_id: int) -> str:
    created_lower, bucket, confidence = await ids.estimate(user_id)
    await users.set_age(user_id, created_at_lower=created_lower,
                        bucket=bucket, confidence=confidence)
    return bucket
