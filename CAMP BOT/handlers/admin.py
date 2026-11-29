"""Admin paneli.

Kirish huquqi `.env` dagi `ADMIN_IDS` bilan beriladi va router'ga filtr
sifatida qo'yiladi — xabarlarga ham, TUGMALARGA ham (ikkalasi alohida
yoziladi, pastga qarang). Eski botdagidek parol ham, xotirada turadigan
"sessiya" ham yo'q — bot qayta ishga tushsa ham hech narsa yo'qolmaydi va
har bir handler ichida `if admin:` yozib chiqilmaydi.

Eng ko'p ishlatiladigan ekran — /leaders. U bitta savolga javob beradi:
reyting boshidagi odamlar QANDAY hisoblarni qo'shyapti? Reyting o'ntadan
ko'rsatiladi, qahramonni bossangiz — u taklif qilganlar o'ntadan, ularning
birini bossangiz — to'liq kartochka. Hammasi bitta xabar ichida.

/cluster esa o'sha ro'yxatning sahifalanmagan, to'liq ko'rinishi: ID farqi,
hisob yoshi, rasm, tiriklik. Soxta guruh shu ro'yxatda darrov ko'rinadi.
"""
from __future__ import annotations

import asyncio
import csv
import io
import logging

from aiogram import Bot, F, Router
from aiogram.filters import BaseFilter, Command, CommandObject
from aiogram.types import (BufferedInputFile, CallbackQuery, InlineKeyboardButton,
                           InlineKeyboardMarkup, Message)

import config
import notify
import texts
from antifraud import ids as id_tools
from antifraud import probes, scoring, sweeper
from db import core, ledger, referrals, stats, users

from . import screens

log = logging.getLogger(__name__)


class IsAdmin(BaseFilter):
    async def __call__(self, event: Message | CallbackQuery) -> bool:
        return event.from_user is not None and event.from_user.id in config.ADMIN_IDS


router = Router(name="admin")
router.message.filter(IsAdmin())
# Tugmalar uchun ALOHIDA filtr kerak: `router.message.filter(...)` faqat
# xabarlarga tegishli. Ilgari bu qator yo'q edi va e'tiborga tushmasdi,
# chunki admin router'ida birorta tugma handler'i yo'q edi. Endi bor —
# va ular voyaga yetmagan odamlarning shaxsiy ma'lumotini ko'rsatadi.
router.callback_query.filter(IsAdmin())

# /myid hamma uchun ochiq — `.env` ni to'ldirish uchun kerak.
public = Router(name="admin_public")

MAX_LEN = 3800  # Telegram chegarasi 4096; sarlavhaga joy qoldiramiz

# --- Sahifalangan panel --------------------------------------------------
# Tugma ma'lumoti (`callback_data`) — 64 baytdan oshmasligi kerak. Eng
# uzun holat `adm:usr:<10>:<10>:<4>` ≈ 34 bayt, ya'ni joy yetarli.
#
# QAYERGA QAYTISH kerakligi ham SHU yerda saqlanadi (`back_id`,
# `back_offset`). Shuning uchun hech qanday FSM ham, xotiradagi "sessiya"
# ham kerak emas: bot qayta ishga tushsa ham eski tugma ishlayveradi.
PAGE = 10
CB_LB = "adm:lb:"    # adm:lb:<offset>
CB_INV = "adm:inv:"  # adm:inv:<user_id>:<offset>:<filtr>
CB_USR = "adm:usr:"  # adm:usr:<user_id>:<back_id>:<back_offset>:<filtr>
CB_NOOP = "adm:noop"  # "3/25" ko'rsatkichi — bosilsa hech narsa qilmaydi

# Uzoq davom etadigan vazifalar (ommaviy xabar, yakuniy hisob-kitob).
# Havolani saqlab turmasak, asyncio ularni yig'ishtirib yuborishi mumkin.
_tasks: set[asyncio.Task] = set()


def _spawn(coro) -> None:
    task = asyncio.create_task(coro)
    _tasks.add(task)
    task.add_done_callback(_tasks.discard)


async def shutdown(timeout: float = 30.0) -> None:
    """To'xtashdan oldin fon vazifalari tugashini kutadi.

    `bot.py` to'xtayotganda bazani yopadi (`core.close()`). Ilgari bu yerda
    hech qanday kutish yo'q edi: o'sha paytda ommaviy xabar yoki yakuniy
    hisob-kitob ishlab turgan bo'lsa, baza ular ostidan yopilib ketardi.
    Ommaviy xabar uchun bu shunchaki xato, yakuniy hisob-kitob uchun esa —
    yarim tekshirilgan holat.

    Belgilangan vaqtda tugamasa majburan to'xtatiladi. Bu xavfsiz: yakuniy
    hisob-kitob "tugadi" belgisini faqat eng oxirida yozadi, shuning uchun
    to'xtatilgan tekshiruv keyingi ishga tushishda boshidan qaytariladi.
    """
    if not _tasks:
        return
    pending = list(_tasks)
    log.info("Admin fon vazifalari tugashini kutamiz: %s ta", len(pending))
    _, still = await asyncio.wait(pending, timeout=timeout)
    for task in still:
        task.cancel()
    if still:
        await asyncio.gather(*still, return_exceptions=True)
        log.warning("Tugamagan admin vazifalari to'xtatildi: %s ta", len(still))


async def _resolve_strict(message: Message, ident: str):
    """Qaytarib bo'lmaydigan buyruqlar uchun hisobni topadi.

    Farqi: `@nom` bo'yicha bir nechta hisob topilsa — HECH NARSA
    QILMAYDI, ro'yxatni ko'rsatadi va ID so'raydi.

    Sababi: `username` yagona emas. Odam nomini o'zgartirsa, bizdagi eski
    qatorda eski nom qolib ketadi, keyin o'sha nomni boshqa birov olishi
    mumkin. `/ban @nom` bunda butunlay boshqa odamni bloklab qo'yardi —
    va hech qanday xato xabari chiqmasdi, chunki bazada ikkala qator ham
    bor. Bloklash esa taklif ballarini ikki yo'nalishda ham o'chiradi.

    Ko'rish buyruqlari (`/user`, `/cluster`, `/probe`) uchun bu shart
    emas: ular hech narsani o'zgartirmaydi.
    """
    ident = ident.strip()
    if ident.lstrip("-").isdigit():
        row = await users.get(int(ident))
        if row is None:
            await message.answer("❌ Topilmadi.")
        return row

    rows = await users.by_username(ident)
    if not rows:
        await message.answer("❌ Topilmadi.")
        return None
    if len(rows) == 1:
        return rows[0]

    lines = [
        f"⚠️ <b>Shu nom {len(rows)} ta hisobda uchraydi.</b> Hech narsa qilinmadi.",
        "",
        "Telegram nomlari o'zgaradi va qaytadan band qilinadi — qaysi biri "
        "kerakligini men taxmin qilmayman. ID bilan qaytadan yuboring:",
        "",
    ]
    for r in rows:
        lines.append(
            f"<code>{int(r['user_id'])}</code> — {stats.safe(stats.display_name(r))} · "
            f"{r['points_confirmed']} ball · {r['status']}"
        )
    await message.answer("\n".join(lines))
    return None


@public.message(Command("myid"))
async def cmd_myid(message: Message) -> None:
    await message.answer(
        f"🆔 Sizning Telegram ID'ingiz: <code>{message.from_user.id}</code>\n\n"
        f"Uni <code>.env</code> faylidagi <code>ADMIN_IDS</code> ga qo'ying."
    )


async def _reply_long(message: Message, text: str) -> None:
    """Uzun javobni bo'lib yuboradi (Telegram 4096 belgidan ko'pini qabul qilmaydi).

    Bo'lish FAQAT qator chegarasida bo'ladi. Aks holda `<code>` teg o'rtasidan
    kesilib, Telegram butun xabarni rad etadi — ya'ni admin hech narsa
    ko'rmaydi. Bitta qator uzun bo'lsa, o'sha qator xom holda kesiladi.
    """
    buf: list[str] = []
    size = 0
    for line in text.split("\n"):
        while len(line) > MAX_LEN:  # kamdan-kam: bitta qatorning o'zi uzun
            line = line[:MAX_LEN]
        if size + len(line) + 1 > MAX_LEN and buf:
            await message.answer("\n".join(buf), disable_web_page_preview=True)
            buf, size = [], 0
        buf.append(line)
        size += len(line) + 1
    if buf:
        await message.answer("\n".join(buf), disable_web_page_preview=True)


def _flags(row) -> str:
    out = "📷" if row["has_photo"] else "·"
    out += "⭐️" if row["is_premium"] else "·"
    out += "🔤" if row["username"] else "·"
    return out


LIVE_ICON = {
    "alive": "🟢", "blocked": "🟡", "deactivated": "🔴",
    "notfound": "🔴", "never_started": "⚪️", "unknown": "⚫️",
}

STATUS_ICON = {"confirmed": "✅", "pending": "⏳", "suspended": "⚠️", "revoked": "❌"}


def _num(n: int) -> str:
    """12345 -> '12 345' (uzilmaydigan probel bilan)."""
    return f"{n:,}".replace(",", " ")


def _invitee_row(row, prev_id: int | None, near: int) -> str:
    """Taklif qilingan bitta odam — ikki qatorli yozuv.

    `/cluster` ham, admin panelidagi sahifalangan ro'yxat ham SHU
    funksiyani ishlatadi: bir xil odam ikkita ekranda boshqacha
    ko'rinmasligi kerak.

    ID farqi (`gap`) — eng kuchli belgi. Ketma-ket ochilgan hisoblarning
    ID lari yonma-yon bo'ladi, shuning uchun farq `near` chegarasidan
    kichik bo'lsa ⚠️ qo'yiladi. Chegara taxmin qilinmaydi — `day_scale()`
    o'lchagan kunlik ID oqimidan olinadi.

    Farq MODUL bo'yicha olinadi. Ro'yxat qo'shilgan VAQTI bo'yicha
    saralangan, ID bo'yicha emas — ya'ni ayirma manfiy ham chiqadi.
    Ilgari u shundayligicha ko'rsatilardi ("+-258 440 753") va bundan ham
    yomoni: har qanday manfiy son `<= near` shartidan o'tib, ⚠️ ni bekorga
    yoqardi. `cluster_report()` da bunday xato yo'q, chunki u ro'yxatni
    `ORDER BY invitee_id` bilan oladi.
    """
    invitee_id = int(row["invitee_id"])
    if prev_id is None:
        gap = "—"
    else:
        delta = abs(invitee_id - prev_id)
        gap = f"Δ{_num(delta)}" + (" ⚠️" if near and delta <= near else "")

    own = int(row["own_confirmed"] or 0) if "own_confirmed" in row.keys() else 0
    own_txt = f"o'zi {own} ta" if own else "o'zi —"
    handle = f" @{row['username']}" if row["username"] else ""

    return (
        f"{STATUS_ICON.get(row['status'], '?')}{LIVE_ICON.get(row['liveness'], '·')} "
        f"<b>{stats.safe(stats.display_name(row))}</b>{handle}\n"
        f"    <code>{invitee_id}</code> {gap}\n"
        f"    {_flags(row)} {row['account_age_bucket']} · "
        f"ishonch {row['trust_score']} · {own_txt} · #{row['id']}"
    )


# ======================================================================
#  Umumiy holat
# ======================================================================
@router.message(Command("admin", "panel"))
async def cmd_admin(message: Message) -> None:
    await message.answer(
        "🛠 <b>Admin buyruqlari</b>\n\n"
        "<b>Ko'rish</b>\n"
        "/leaders — reyting, ichiga kirib ko'rish mumkin\n"
        "/stats — umumiy raqamlar\n"
        "/flagged — shubhali guruhlar\n"
        "/cluster &lt;id&gt; — bitta odam taklif qilganlar (to'liq ro'yxat)\n"
        "/user &lt;id|@nom&gt; — bitta foydalanuvchi\n"
        "/probe &lt;id&gt; — Telegram'dan to'g'ridan-to'g'ri so'rash\n"
        "/events — oxirgi ogohlantirishlar\n\n"
        "<b>Qaror</b>\n"
        "/ban &lt;id&gt; [sabab] · /unban &lt;id&gt;\n"
        "/whitelist &lt;id&gt; — ishonchli deb belgilash\n"
        "/revoke &lt;taklif_id&gt; · /restore &lt;taklif_id&gt;\n"
        "/points &lt;id&gt; &lt;±ball&gt; [sabab]\n\n"
        "<b>Tizim</b>\n"
        "/sweep [settle|liveness|full|cluster]\n"
        "/settle — yakuniy hisob-kitobni sinab ko'rish\n"
        "/settle apply — haqiqiy yakuniy hisob-kitob\n"
        "/recount — ball keshini qayta hisoblash\n"
        "/export — CSV\n"
        "/broadcast &lt;matn&gt; — hammaga xabar\n"
        "/sweeper on|off — tekshiruvchini yoqish/o'chirish"
    )


@router.message(Command("stats"))
async def cmd_stats(message: Message) -> None:
    t = await stats.totals()
    board = await stats.leaderboard(config.PRIZE_PLACES)
    top = "\n".join(
        f"{i}. {stats.safe(stats.display_name(r))} — {r['points']} ({r['referrals']} taklif)"
        for i, r in enumerate(board, start=1)
    ) or "—"

    last_runs = await core.fetchall(
        "SELECT kind, finished_at, scanned, changed FROM sweeper_runs "
        "ORDER BY id DESC LIMIT 5"
    )
    runs = "\n".join(
        f"• {r['kind']}: {r['scanned']} ko'rildi, {r['changed']} o'zgardi "
        f"({config.fmt_dt(int(r['finished_at'])) if r['finished_at'] else '—'})"
        for r in last_runs
    ) or "hali ishlamadi"

    # "To'xtatilgan" endi HAR DOIM nol: obunadan chiqqani uchun jazo olib
    # tashlandi va `referrals.suspend()` ni chaqiradigan joy qolmadi
    # (`antifraud/sweeper.py: tier_full`). Doim "0" turadigan qator faqat
    # chalg'itadi, shuning uchun nol bo'lsa ko'rsatilmaydi. Butunlay
    # o'chirilmadi: bazada eski qator qandaydir yo'l bilan paydo bo'lsa,
    # darhol ko'zga tashlanishi kerak.
    suspended = f" · ⚠️ To'xtatilgan: {t['suspended']}" if t["suspended"] else ""

    await message.answer(
        f"📊 <b>Umumiy holat</b>\n\n"
        f"👥 Ishtirokchilar: <b>{t['participants']}</b>\n"
        f"🚩 Belgilangan: {t['flagged']} · 🚫 Bloklangan: {t['banned']}\n"
        f"🔴 Hisobi o'chgan: {t['dead']}\n\n"
        f"🤝 Takliflar — tasdiqlangan: <b>{t['confirmed']}</b>\n"
        f"⏳ Kutishda: {t['pending']}{suspended}\n"
        f"❌ Bekor qilingan: <b>{t['revoked']}</b>\n"
        f"🚶 Havolani ochib, ro'yxatdan o'tmagan: {t['abandoned']}\n\n"
        f"🏆 <b>TOP {config.PRIZE_PLACES}</b>\n{top}\n\n"
        f"🔄 <b>Oxirgi tekshiruvlar</b>\n{runs}\n\n"
        f"🏁 Tugash: {config.fmt_dt(config.CONTEST_END)} "
        f"({config.days_left()} kun)"
    )


@router.message(Command("flagged"))
async def cmd_flagged(message: Message) -> None:
    """Shubha darajasi bo'yicha tartiblangan guruhlar."""
    rows = await core.fetchall(
        """SELECT inviter_id, COUNT(*) n FROM referrals
            WHERE status <> 'revoked'
            GROUP BY inviter_id HAVING n >= ?
            ORDER BY n DESC LIMIT 40""",
        (config.CLUSTER_MIN_N,),
    )
    if not rows:
        await message.answer("✅ Hozircha tekshirishga arziydigan guruh yo'q.")
        return

    reports = []
    for row in rows:
        report = await id_tools.cluster_report(int(row["inviter_id"]))
        if report["suspicion"]:
            reports.append(report)
    reports.sort(key=lambda r: -r["suspicion"])

    if not reports:
        await message.answer(
            f"✅ {len(rows)} ta guruh ko'rildi, shubhalisi yo'q."
        )
        return

    lines = ["🚩 <b>Shubhali guruhlar</b>\n"]
    for r in reports[:20]:
        user = await users.get(r["inviter_id"])
        icon = {"high": "🔴", "medium": "🟠", "low": "🟡"}.get(r["verdict"], "·")
        lines.append(
            f"{icon} <code>{r['inviter_id']}</code> "
            f"{stats.safe(stats.display_name(user)) if user else '?'}\n"
            f"    {r['n']} taklif · yaqin ID: {r['adjacent_pairs']} ({r['adjacent_ratio']}) "
            f"· yangi: {r['campaign_born']}\n"
            f"    /cluster {r['inviter_id']}"
        )
    await _reply_long(message, "\n".join(lines))


@router.message(Command("cluster"))
async def cmd_cluster(message: Message, command: CommandObject) -> None:
    """Eng muhim ekran: bitta odam taklif qilganlarning to'liq ro'yxati."""
    if not command.args:
        await message.answer("Kerak: /cluster &lt;taklif_qiluvchi_id&gt;")
        return
    target = await users.resolve(command.args.strip())
    if target is None:
        await message.answer("❌ Topilmadi.")
        return

    inviter_id = int(target["user_id"])
    report = await id_tools.cluster_report(inviter_id)
    rows = await referrals.for_inviter(inviter_id)
    scale = await id_tools.day_scale()

    head = (
        f"👤 <b>{stats.safe(stats.display_name(target))}</b> "
        f"<code>{inviter_id}</code>\n"
        f"🏅 {target['points_confirmed']} ball · ishonch {target['trust_score']} "
        f"· holat: {target['status']}\n\n"
        f"🔍 <b>Guruh tahlili:</b> {report['verdict'].upper()} "
        f"(shubha {report['suspicion']}/7)\n"
        f"Takliflar: {report['n']} · yaqin juftlar: {report['adjacent_pairs']} "
        f"({report['adjacent_ratio']})\n"
        f"Eng kichik ID farqi: {report['min_gap'] if report['min_gap'] is not None else '—'} "
        f"(yaqin chegarasi {scale // config.ADJACENT_DIVISOR})\n"
        f"Tanlov davrida ochilgan: {report['campaign_born']}\n\n"
        f"<b>Taklif qilinganlar:</b>\n"
    )

    near = (scale // config.ADJACENT_DIVISOR) if scale else 0
    lines = []
    prev_id = None
    for r in rows:
        lines.append(_invitee_row(r, prev_id, near))
        prev_id = int(r["invitee_id"])
    await _reply_long(message, head + "\n".join(lines or ["—"]))


async def _user_card(row) -> str:
    """Bitta foydalanuvchining to'liq kartochkasi.

    `/user` ham, panelning ichkarisidagi tugma ham shu matnni ko'rsatadi —
    ikkita joyda ikkita boshqa ko'rinish bo'lmasligi uchun.
    """
    uid = int(row["user_id"])
    score = await scoring.compute(uid)
    counts = await referrals.counts(uid)
    ref = await referrals.by_invitee(uid)
    history = await ledger.history(uid, 10)
    balance = await ledger.balance(uid)

    inviter_line = "—"
    if ref:
        inviter = await users.get(int(ref["inviter_id"]))
        inviter_line = (
            f"<code>{ref['inviter_id']}</code> "
            f"{stats.safe(stats.display_name(inviter)) if inviter else ''} "
            f"({ref['status']}, #{ref['id']})"
        )

    ledger_lines = "\n".join(
        f"  {'+' if h['delta'] > 0 else ''}{h['delta']} {h['kind']} "
        f"{('#' + str(h['referral_id'])) if h['referral_id'] else ''} "
        f"{config.fmt_dt(int(h['created_at']))}"
        for h in history
    ) or "  —"

    return (
        f"👤 <b>{stats.safe(stats.display_name(row))}</b>\n"
        f"<code>{uid}</code> "
        f"{'@' + row['username'] if row['username'] else ''}\n\n"
        f"Holat: <b>{row['status']}</b> {LIVE_ICON.get(row['liveness'], '')} "
        f"{row['liveness']}\n"
        f"Hisob yoshi: {row['account_age_bucket']} ({row['age_confidence']})\n"
        f"Obuna: {'✅' if row['subs_ok'] else '❌ ' + (row['subs_missing'] or '')}\n\n"
        f"🧮 <b>Ishonch balli</b>\n{score.explain()}\n\n"
        f"🏅 Ball: <b>{row['points_confirmed']}</b> (daftar: {balance}) "
        f"· kutishda {row['points_pending']}\n"
        f"🤝 Takliflari: ✅{counts['confirmed']} ⏳{counts['pending']} "
        f"⚠️{counts['suspended']} ❌{counts['revoked']}\n"
        f"👥 Uni kim taklif qilgan: {inviter_line}\n\n"
        f"📒 <b>Ball tarixi</b>\n{ledger_lines}"
    )


@router.message(Command("user"))
async def cmd_user(message: Message, command: CommandObject) -> None:
    if not command.args:
        await message.answer("Kerak: /user &lt;id yoki @nom&gt;")
        return
    row = await users.resolve(command.args.strip())
    if row is None:
        await message.answer("❌ Topilmadi.")
        return
    uid = int(row["user_id"])
    await _reply_long(message, await _user_card(row))
    await message.answer(
        "👇 Shu odam taklif qilganlarni ko'rish:",
        reply_markup=InlineKeyboardMarkup(inline_keyboard=[[
            InlineKeyboardButton(text="🔎 Takliflari",
                                 callback_data=f"{CB_INV}{uid}:0:{FILTER_ALL}"),
        ]]),
    )


# ======================================================================
#  Sahifalangan panel: reyting -> qahramonning takliflari -> kartochka
#
#  Savol bitta: "reyting boshidagi odamlar QANDAY hisoblarni qo'shyapti?"
#  Uchala ekran ham BITTA xabar ustida ishlaydi (`screens.show`
#  tahrirlaydi), shuning uchun suhbat o'nlab xabarga to'lib ketmaydi.
# ======================================================================
def _clamp(offset: int, total: int) -> int:
    """Ro'yxat oxiridan chiqib ketgan sahifani oxirgi sahifaga qaytaradi.

    Kerak, chunki ikki bosish orasida ro'yxat qisqarishi mumkin (odam
    bloklandi, taklif bekor qilindi). Bunday holda bo'sh matn chiqardik —
    Telegram esa bo'sh xabarni qabul qilmaydi.
    """
    if offset <= 0 or total <= 0:
        return 0
    return min(offset, ((total - 1) // PAGE) * PAGE)


def _fit(text: str, limit: int = 4000) -> str:
    """Telegram chegarasi. `_reply_long` bu yerda yaramaydi: bitta
    xabarni tahrirlayapmiz, uni bo'laklarga bo'lib bo'lmaydi."""
    return text if len(text) <= limit else text[: limit - 2].rstrip() + "…"


def _ints(raw: str, n: int) -> list[int] | None:
    """`callback_data` ni ishonchsiz manba sifatida o'qiydi."""
    parts = raw.split(":")
    if len(parts) != n:
        return None
    try:
        return [int(p) for p in parts]
    except ValueError:
        return None


def _grid(buttons: list[InlineKeyboardButton]) -> list[list[InlineKeyboardButton]]:
    """Beshtadan qatorlarga. Tugmalarda faqat RAQAM turadi — ismlar
    matnda. Aks holda o'nta uzun tugma ekranni to'ldirib yuboradi va
    ismlar baribir qirqilib ketadi."""
    return [buttons[i:i + 5] for i in range(0, len(buttons), 5)]


def _nav(prefix: str, offset: int, total: int, suffix: str = "") -> list[InlineKeyboardButton]:
    """◀️ 3/50 ▶️. `suffix` — siljish RAQAMIDAN KEYIN qo'shiladigan qism.

    Takliflar ro'yxatida tugma ma'lumoti `adm:inv:<id>:<siljish>:<filtr>`
    ko'rinishida, ya'ni siljish oxirida turmaydi — filtr sahifalaganda ham
    saqlanib qolishi uchun shu yerga suffiks kerak.
    """
    row = []
    if offset > 0:
        row.append(InlineKeyboardButton(
            text="◀️", callback_data=f"{prefix}{max(0, offset - PAGE)}{suffix}"))
    pages = max(1, -(-total // PAGE))
    row.append(InlineKeyboardButton(
        text=f"{offset // PAGE + 1}/{pages}", callback_data=CB_NOOP))
    if offset + PAGE < total:
        row.append(InlineKeyboardButton(
            text="▶️", callback_data=f"{prefix}{offset + PAGE}{suffix}"))
    return row


MEDAL = {1: "🥇", 2: "🥈", 3: "🥉"}

# --- Takliflar ro'yxati filtri ------------------------------------------
# Nega kerak: ro'yxat QO'SHILGAN VAQTI bo'yicha saralangan, holat bo'yicha
# emas. Tanlovning oxirgi soatlarida tugallanmagan takliflar to'p-to'p
# kelgan (23:00 da 406 ta), shuning uchun oxirgi sahifalar butunlay ⏳ dan
# iborat. Bu "295 ta ekan, nega 495 ta ko'rsatyapti?" degan savolni
# tug'diradi — javob esa oddiy: 495 = 295 ✅ + 200 ⏳.
#
# `for_inviter` allaqachon `statuses` qabul qiladi, ya'ni filtr uchun
# yangi so'rov yozilmaydi.
FILTER_ALL, FILTER_OK, FILTER_WAIT = 0, 1, 2
FILTERS: dict[int, tuple[tuple[str, ...] | None, str]] = {
    FILTER_ALL: (None, "📋"),
    FILTER_OK: (("confirmed",), "✅"),
    FILTER_WAIT: (("pending",), "⏳"),
}
FILTER_ORDER = (FILTER_OK, FILTER_WAIT, FILTER_ALL)


def _filter_total(counts: dict[str, int], mode: int) -> int:
    """Tanlangan filtrdagi qatorlar soni.

    `FILTER_ALL` — HAMMA holat qo'shiladi (to'xtatilgan va bekor
    qilinganlar ham), chunki ro'yxatning o'zi ham filtrsiz shularni
    ko'rsatadi. Ikkalasi bir joydan hisoblanmasa, sahifa raqami
    ro'yxatdan chetga chiqib ketadi.
    """
    if mode == FILTER_OK:
        return counts["confirmed"]
    if mode == FILTER_WAIT:
        return counts["pending"]
    return sum(counts.values())


def _filter_row(uid: int, counts: dict[str, int], mode: int
                ) -> list[InlineKeyboardButton]:
    """[• ✅ 295] [⏳ 200] [📋 495] — har birida o'z soni.

    Telegram tugmani "tanlangan" holatda ko'rsata olmaydi, shuning uchun
    joriy filtr «•» bilan belgilanadi.
    """
    row = []
    for m in FILTER_ORDER:
        mark = "• " if m == mode else ""
        row.append(InlineKeyboardButton(
            text=f"{mark}{FILTERS[m][1]} {_filter_total(counts, m)}",
            callback_data=f"{CB_INV}{uid}:0:{m}"))
    return row


async def _screen_board(offset: int) -> tuple[str, InlineKeyboardMarkup]:
    """1-ekran: reyting, o'ntadan."""
    total = await stats.board_size()
    offset = _clamp(offset, total)
    rows = await stats.leaderboard(PAGE, offset)
    if not rows:
        return ("🏆 <b>Reyting</b>\n\nHali hech kim ball to'plamagan.",
                InlineKeyboardMarkup(inline_keyboard=[]))

    lines = [f"🏆 <b>Reyting</b> — {offset + 1}–{offset + len(rows)} / {total}\n"]
    buttons = []
    for i, r in enumerate(rows):
        rank = offset + i + 1
        lines.append(
            f"{MEDAL.get(rank, f'<b>{rank}.</b>')} "
            f"{stats.safe(stats.display_name(r))} — "
            f"<b>{_num(int(r['points']))}</b> ball · {r['referrals']} ta taklif"
        )
        buttons.append(InlineKeyboardButton(
            text=str(rank),
            callback_data=f"{CB_INV}{int(r['user_id'])}:0:{FILTER_ALL}"))

    lines.append("\n<i>Raqamni bosing — o'sha odam kimlarni "
                 "qo'shganini ko'rasiz.</i>")
    keyboard = _grid(buttons) + [_nav(CB_LB, offset, total)]
    return _fit("\n".join(lines)), InlineKeyboardMarkup(inline_keyboard=keyboard)


async def _screen_invites(uid: int, offset: int, mode: int = FILTER_ALL
                          ) -> tuple[str, InlineKeyboardMarkup]:
    """2-ekran: bitta odam taklif qilganlar, o'ntadan.

    `user_id` bo'yicha ishlaydi, ya'ni reyting boshidagi odamga ham,
    uning taklif qilganiga ham bir xil to'g'ri keladi — kartochkadagi
    "Uning takliflari" tugmasi shuning uchun tekin chiqdi.

    `mode` — `FILTERS` dagi filtr. Ball BERGAN takliflarni (✅) ko'rish
    g'oliblarni tekshirishda kerak: tugallanmaganlar ro'yxatni bosib
    ketadi va haqiqiy manzarani yashiradi.
    """
    back = [[InlineKeyboardButton(text="⬅️ Reyting", callback_data=f"{CB_LB}0")]]
    target = await users.get(uid)
    if target is None:
        return "❌ Bunday foydalanuvchi yo'q.", InlineKeyboardMarkup(inline_keyboard=back)

    if mode not in FILTERS:          # eskirgan yoki buzilgan tugma
        mode = FILTER_ALL
    statuses = FILTERS[mode][0]
    counts = await referrals.counts(uid)
    total = _filter_total(counts, mode)
    offset = _clamp(offset, total)
    filters = [_filter_row(uid, counts, mode)]

    # Sahifa boshidagi ID farqi oldingi sahifaning OXIRGI qatoriga
    # nisbatan hisoblanishi kerak, aks holda har sahifada "—" bo'lib
    # ketardi va ketma-ket ochilgan hisoblar chegarada ko'rinmay qolardi.
    fetched = await referrals.for_inviter(
        uid, statuses=statuses,
        limit=PAGE + (1 if offset else 0), offset=max(0, offset - 1))
    prev_id = int(fetched[0]["invitee_id"]) if offset and fetched else None
    page_rows = fetched[1:] if offset else fetched

    report = await id_tools.cluster_report(uid)
    scale = await id_tools.day_scale()
    near = (scale // config.ADJACENT_DIVISOR) if scale else 0

    # To'xtatilganlar `counts` da bor va umumiy songa QO'SHILADI, shuning
    # uchun noldan katta bo'lsa ko'rsatiladi — aks holda sarlavhadagi
    # raqamlar umumiy songa yig'ilmay qoladi va ro'yxat buzuq ko'rinadi.
    tally = (f"✅{counts['confirmed']} ⏳{counts['pending']} "
             f"❌{counts['revoked']}")
    if counts["suspended"]:
        tally += f" ⚠️{counts['suspended']}"

    handle = f" @{target['username']}" if target["username"] else ""
    head = (
        f"👤 <b>{stats.safe(stats.display_name(target))}</b>{handle}\n"
        f"<code>{uid}</code> · 🏅 {_num(int(target['points_confirmed']))} ball "
        f"· ishonch {target['trust_score']}\n\n"
        f"🔍 <b>Guruh tahlili:</b> {report['verdict'].upper()} "
        f"(shubha {report['suspicion']}/7)\n"
        f"{tally} · yonma-yon ID: {report['adjacent_pairs']} ta\n\n"
    )

    if not page_rows:
        empty = ("<i>Hali hech kimni taklif qilmagan.</i>"
                 if mode == FILTER_ALL else
                 "<i>Bu filtrda birorta ham yo'q.</i>")
        return (head + empty,
                InlineKeyboardMarkup(inline_keyboard=filters + back))

    # "495" ni ochib beramiz: aks holda ✅295 turgan joyda 495 ta qator
    # ko'rinadi va hisob buzuqdek tuyuladi.
    parts = [f"{counts['confirmed']} ✅", f"{counts['pending']} ⏳"]
    if counts["revoked"]:
        parts.append(f"{counts['revoked']} ❌")
    if counts["suspended"]:
        parts.append(f"{counts['suspended']} ⚠️")
    breakdown = f"  ({' + '.join(parts)})" if mode == FILTER_ALL else ""

    head += (f"<b>Takliflari {offset + 1}–{offset + len(page_rows)} / "
             f"{total} ta</b>{breakdown}\n")
    if counts["pending"] and mode != FILTER_OK:
        head += ("<i>⏳ = havolani ochgan, lekin kanallarga obuna "
                 "bo'lmagan — ball bermaydi.</i>\n")

    lines, buttons = [], []
    for i, r in enumerate(page_rows):
        lines.append(f"<b>{offset + i + 1}.</b> " + _invitee_row(r, prev_id, near))
        prev_id = int(r["invitee_id"])
        buttons.append(InlineKeyboardButton(
            text=str(offset + i + 1),
            callback_data=f"{CB_USR}{int(r['invitee_id'])}:{uid}:{offset}:{mode}"))

    keyboard = (filters
                + _grid(buttons)
                + [_nav(f"{CB_INV}{uid}:", offset, total, f":{mode}")]
                + back)
    return (_fit(head + "\n".join(lines)),
            InlineKeyboardMarkup(inline_keyboard=keyboard))


async def _screen_user(uid: int, back_id: int, back_off: int,
                       mode: int = FILTER_ALL) -> tuple[str, InlineKeyboardMarkup]:
    """3-ekran: kartochka. `/user <id>` bilan bir xil matn.

    `mode` faqat ORQAGA qaytish uchun olib yuriladi — filtrlangan
    sahifadan kirib, filtrsiz ro'yxatga qaytib qolish tekshiruvni
    boshidan boshlashga majbur qilardi. "Uning takliflari" esa BOSHQA
    odam, unda sonlar butunlay boshqacha — u har doim filtrsiz ochiladi.
    """
    keyboard = [
        [InlineKeyboardButton(text="⬅️ Orqaga",
                              callback_data=f"{CB_INV}{back_id}:{back_off}:{mode}")],
        [InlineKeyboardButton(text="🔎 Uning takliflari",
                              callback_data=f"{CB_INV}{uid}:0:{FILTER_ALL}")],
    ]
    row = await users.get(uid)
    if row is None:
        return "❌ Bunday foydalanuvchi yo'q.", InlineKeyboardMarkup(inline_keyboard=keyboard)
    return _fit(await _user_card(row)), InlineKeyboardMarkup(inline_keyboard=keyboard)


@router.message(Command("leaders", "board"))
async def cmd_leaders(message: Message) -> None:
    """Reytingni sahifalab ko'rish va ichiga kirish."""
    text, markup = await _screen_board(0)
    await screens.show(message, text, markup)


@router.callback_query(F.data == CB_NOOP)
async def cb_noop(query: CallbackQuery) -> None:
    await screens.ack(query)


@router.callback_query(F.data.startswith(CB_LB))
async def cb_board(query: CallbackQuery) -> None:
    await screens.ack(query)
    parsed = _ints(query.data[len(CB_LB):], 1)
    if parsed is None:
        return
    text, markup = await _screen_board(parsed[0])
    await screens.show(query, text, markup)


# Filtr qo'shilishi tugma ma'lumotiga bitta raqam qo'shdi. ESKI
# xabarlardagi tugmalar (`adm:inv:123:0`) admin suhbatlarida qolib
# ketgan va ular ishlayverishi kerak: avval yangi ko'rinish, keyin
# eskisi o'qiladi, topilmagan filtr esa "hammasi" bo'ladi.
@router.callback_query(F.data.startswith(CB_INV))
async def cb_invites(query: CallbackQuery) -> None:
    await screens.ack(query)
    raw = query.data[len(CB_INV):]
    parsed = _ints(raw, 3) or _ints(raw, 2)
    if parsed is None:
        return
    mode = parsed[2] if len(parsed) > 2 else FILTER_ALL
    text, markup = await _screen_invites(parsed[0], parsed[1], mode)
    await screens.show(query, text, markup)


@router.callback_query(F.data.startswith(CB_USR))
async def cb_user_card(query: CallbackQuery) -> None:
    await screens.ack(query)
    raw = query.data[len(CB_USR):]
    parsed = _ints(raw, 4) or _ints(raw, 3)
    if parsed is None:
        return
    mode = parsed[3] if len(parsed) > 3 else FILTER_ALL
    text, markup = await _screen_user(parsed[0], parsed[1], parsed[2], mode)
    await screens.show(query, text, markup)


@router.message(Command("events"))
async def cmd_events(message: Message, command: CommandObject) -> None:
    limit = 25
    if command.args and command.args.strip().isdigit():
        limit = min(60, int(command.args.strip()))
    rows = await core.fetchall(
        """SELECT * FROM fraud_events ORDER BY id DESC LIMIT ?""", (limit,)
    )
    if not rows:
        await message.answer("✅ Ogohlantirishlar yo'q.")
        return
    lines = ["⚠️ <b>Oxirgi ogohlantirishlar</b>\n"]
    for r in rows:
        lines.append(
            f"{'🔴' if r['severity'] >= 4 else '🟠' if r['severity'] == 3 else '🟡'} "
            f"<b>{r['kind']}</b> <code>{r['user_id']}</code> "
            f"{config.fmt_dt(int(r['created_at']))}\n"
            f"    {(r['detail'] or '')[:160]}"
        )
    await _reply_long(message, "\n".join(lines))


@router.message(Command("probe"))
async def cmd_probe(message: Message, command: CommandObject, bot: Bot) -> None:
    """Telegram'dan to'g'ridan-to'g'ri so'raydi va XOM javobni ko'rsatadi.

    Xom javob kerak: tiriklik tekshiruvi xato matnidagi so'zlarga qarab
    ishlaydi, shuning uchun ular haqiqatda qanday kelishini ko'rish shart.
    """
    if not command.args:
        await message.answer("Kerak: /probe &lt;id&gt;")
        return
    ident = command.args.strip()
    row = await users.resolve(ident)
    if row is not None:
        uid = int(row["user_id"])
    elif ident.isdigit():
        uid = int(ident)  # bazada yo'q ID ni ham tekshirsa bo'ladi
    else:
        await message.answer("❌ Topilmadi. @nom o'rniga raqamli ID bering.")
        return

    live = await probes.probe_liveness(bot, uid)
    subs = await probes.probe_subscription(bot, uid)
    await message.answer(
        f"🔬 <b>Tekshiruv natijasi</b> <code>{uid}</code>\n\n"
        f"Tiriklik: <b>{live.state}</b>\n"
        f"Xom javob: <code>{(live.raw or '—')[:300]}</code>\n\n"
        f"Obuna: {'✅ hammasi' if subs.ok else '❌'}\n"
        f"A'zo emas: {[c.key for c in subs.missing] or '—'}\n"
        f"Tekshirib bo'lmadi: {[c.key for c in subs.unchecked] or '—'}"
    )


# ======================================================================
#  Qarorlar
# ======================================================================
@router.message(Command("ban"))
async def cmd_ban(message: Message, command: CommandObject, bot: Bot) -> None:
    if not command.args:
        await message.answer("Kerak: /ban &lt;id&gt; [sabab]")
        return
    parts = command.args.split(maxsplit=1)
    row = await _resolve_strict(message, parts[0])
    if row is None:
        return
    uid = int(row["user_id"])
    reason = parts[1] if len(parts) > 1 else "soxta hisoblar"

    await users.set_status(uid, "banned", reason)
    touched = await referrals.revoke_all_for_ban(uid, actor=f"admin:{message.from_user.id}")
    await users.log_fraud("admin_ban", user_id=uid, severity=5, detail=reason)

    for inviter_id in touched:
        if inviter_id == uid:
            continue
        await notify.send(
            bot, inviter_id,
            texts.REF_REVOKED.format(points=config.POINTS_PER_REFERRAL,
                                     reason=texts.REASON_BANNED,
                                     support=config.SUPPORT_CONTACT),
        )

    await message.answer(
        f"🚫 <code>{uid}</code> bloklandi.\n"
        f"Sabab: {reason}\n"
        f"Ballari o'zgargan: {len(touched)} ta foydalanuvchi\n\n"
        f"<i>Ikki yo'nalish ham bekor qilindi: bu odam taklif qilganlari ham, "
        f"uni taklif qilgan odamning bali ham.</i>"
    )


@router.message(Command("unban"))
async def cmd_unban(message: Message, command: CommandObject) -> None:
    if not command.args:
        await message.answer("Kerak: /unban &lt;id&gt;")
        return
    row = await _resolve_strict(message, command.args.strip())
    if row is None:
        return
    uid = int(row["user_id"])
    await users.set_status(uid, "active", "admin tikladi")
    reopened = await referrals.reopen_after_unban(uid)
    await message.answer(
        f"✅ <code>{uid}</code> tiklandi.\n"
        f"Qayta tekshiruvga qo'yilgan takliflar: {reopened}\n\n"
        f"<i>Ballar ko'r-ko'rona qaytarilmadi — har biri odatdagi tekshiruvdan "
        f"qayta o'tadi. Blok davomida ba'zi hisoblar o'chgan bo'lishi mumkin.</i>"
    )


@router.message(Command("whitelist"))
async def cmd_whitelist(message: Message, command: CommandObject) -> None:
    """Ishonch ballini qo'lda 100 qilib qotiradi (yolg'on ogohlantirishlarga qarshi)."""
    if not command.args:
        await message.answer("Kerak: /whitelist &lt;id&gt;")
        return
    row = await _resolve_strict(message, command.args.strip())
    if row is None:
        return
    uid = int(row["user_id"])
    await core.write(
        "UPDATE users SET trust_score=100, trust_override=1, status='active' WHERE user_id=?",
        (uid,),
    )
    await message.answer(
        f"✅ <code>{uid}</code> ishonchli deb belgilandi (ishonch balli 100 da qotirildi)."
    )


@router.message(Command("revoke"))
async def cmd_revoke(message: Message, command: CommandObject, bot: Bot) -> None:
    if not command.args or not command.args.strip().isdigit():
        await message.answer("Kerak: /revoke &lt;taklif_id&gt;  (id ni /cluster da ko'ring)")
        return
    ref_id = int(command.args.strip())
    ref = await referrals.get(ref_id)
    if ref is None:
        await message.answer("❌ Bunday taklif yo'q.")
        return
    ok = await referrals.revoke(ref_id, "admin qarori",
                               actor=f"admin:{message.from_user.id}")
    if ok:
        await notify.send(
            bot, int(ref["inviter_id"]),
            texts.REF_REVOKED.format(points=ref["points"], reason=texts.REASON_TRUST,
                                     support=config.SUPPORT_CONTACT),
        )
    await message.answer("✅ Bekor qilindi." if ok else "ℹ️ Allaqachon bekor qilingan.")


@router.message(Command("restore"))
async def cmd_restore(message: Message, command: CommandObject) -> None:
    if not command.args or not command.args.strip().isdigit():
        await message.answer("Kerak: /restore &lt;taklif_id&gt;")
        return
    ref_id = int(command.args.strip())
    ok = await referrals.restore(ref_id, actor=f"admin:{message.from_user.id}")
    if not ok:
        await message.answer(
            "ℹ️ Bu taklif olib qo'yilgan holatda emas — qaytaradigan narsa yo'q."
        )
        return

    # Ikki xil natija bo'lishi mumkin, shuning uchun javob ham ikki xil.
    # Hech qachon tasdiqlanmagan taklif ballni darrov olmaydi — u navbatga
    # qaytadi. Buni aytmasak, admin "qaytardim" deb o'ylab, ballning
    # ko'rinmayotganini xato deb hisoblaydi.
    ref = await referrals.get(ref_id)
    if ref is not None and ref["status"] == "confirmed":
        await message.answer(f"✅ Taklif #{ref_id} — ball qaytarildi.")
        return
    await message.answer(
        f"✅ Taklif #{ref_id} navbatga qaytarildi.\n\n"
        f"<i>Ball darrov berilmadi: bu taklif hech qachon tasdiqlanmagan edi. "
        f"U odatdagi tekshiruvdan qayta o'tadi — loyiq bo'lsa, ball bir "
        f"daqiqada tushadi.</i>"
    )


@router.message(Command("points"))
async def cmd_points(message: Message, command: CommandObject) -> None:
    parts = (command.args or "").split(maxsplit=2)
    if len(parts) < 2:
        await message.answer("Kerak: /points &lt;id&gt; &lt;±ball&gt; [sabab]")
        return
    row = await _resolve_strict(message, parts[0])
    if row is None:
        return
    try:
        delta = int(parts[1])
    except ValueError:
        await message.answer("❌ Ball butun son bo'lishi kerak (masalan: -50).")
        return
    reason = parts[2] if len(parts) > 2 else "admin qarori"
    await users.adjust_points(int(row["user_id"]), delta, reason,
                              f"admin:{message.from_user.id}")
    fresh = await users.get(int(row["user_id"]))
    await message.answer(
        f"✅ Bajarildi. Yangi ball: <b>{fresh['points_confirmed'] if fresh else '?'}</b>\n"
        f"<i>Har bir o'zgarish ball daftariga yozildi.</i>"
    )


# ======================================================================
#  Tizim
# ======================================================================
@router.message(Command("sweep"))
async def cmd_sweep(message: Message, command: CommandObject, bot: Bot) -> None:
    kind = (command.args or "settle").strip().lower()
    await message.answer(f"🔄 <b>{kind}</b> tekshiruvi boshlandi...")
    try:
        result = await sweeper.run_now(bot, kind)
    except Exception as exc:  # noqa: BLE001 — admin xatoni ko'rishi kerak
        log.exception("Qo'lda tekshiruv xato berdi")
        await message.answer(f"❌ Xato: <code>{exc}</code>")
        return
    await message.answer(f"✅ {result}")


@router.message(Command("sweeper"))
async def cmd_sweeper_toggle(message: Message, command: CommandObject) -> None:
    arg = (command.args or "").strip().lower()
    if arg == "off":
        await core.kv_set(sweeper.KV_KILL, "1")
        await message.answer("⏸ Tekshiruvchi to'xtatildi. Yoqish: /sweeper on")
    elif arg == "on":
        await core.write("DELETE FROM kv WHERE k=?", (sweeper.KV_KILL,))
        await message.answer("▶️ Tekshiruvchi yoqildi.")
    else:
        state = "o'chirilgan ⏸" if await core.kv_get(sweeper.KV_KILL) else "ishlayapti ▶️"
        await message.answer(f"Tekshiruvchi hozir: <b>{state}</b>\nKerak: /sweeper on|off")


@router.message(Command("recount"))
async def cmd_recount(message: Message) -> None:
    total, drift = await ledger.recount_all()
    await message.answer(
        f"🧮 {total} ta foydalanuvchi qayta hisoblandi.\n"
        f"Farq topilgani: <b>{drift}</b>\n\n"
        + ("✅ Kesh ball daftariga to'liq mos." if drift == 0 else
           "⚠️ Farq bor edi — tuzatildi, lekin sababini tekshiring "
           "(jurnalga yozildi).")
    )


@router.message(Command("settle"))
async def cmd_settle(message: Message, command: CommandObject, bot: Bot) -> None:
    """Sinov rejimi — hech narsa o'zgarmaydi. `apply` bilan haqiqiy hisob-kitob."""
    apply = (command.args or "").strip().lower() == "apply"

    if not apply:
        board = await stats.leaderboard(config.PRIZE_PLACES * 2)
        risky = 0
        lines = []
        for i, r in enumerate(board, start=1):
            uid = int(r["user_id"])
            report = await id_tools.cluster_report(uid)
            dead = await core.fetchval(
                """SELECT COUNT(*) FROM referrals rf JOIN users u ON u.user_id=rf.invitee_id
                    WHERE rf.inviter_id=? AND rf.status='confirmed'
                      AND u.liveness IN ('deactivated','notfound')""",
                (uid,), 0,
            )
            mark = ""
            if report["verdict"] in ("high", "medium") or dead:
                mark = f"  ⚠️ (shubha {report['suspicion']}, o'chgan {dead})"
                if i <= config.PRIZE_PLACES:
                    risky += 1
            line = ("🏆 " if i <= config.PRIZE_PLACES else "   ")
            lines.append(
                f"{line}{i}. {stats.safe(stats.display_name(r))} "
                f"<code>{uid}</code> — {r['points']}{mark}"
            )
        await _reply_long(
            message,
            f"🧪 <b>Sinov: hozirgi holat bo'yicha g'oliblar</b>\n"
            f"<i>Hech narsa o'zgartirilmadi.</i>\n\n"
            + "\n".join(lines or ["—"])
            + f"\n\n⚠️ Sovrinli o'rinlarda shubhali: <b>{risky}</b>\n"
            f"Haqiqiy hisob-kitob: <code>/settle apply</code>\n"
            f"Rejadagi vaqti: {config.fmt_dt(config.SETTLEMENT_AT)}"
        )
        return

    if await core.kv_get(sweeper.KV_SETTLED):
        await message.answer("ℹ️ Yakuniy hisob-kitob allaqachon o'tkazilgan.")
        return

    if sweeper.settlement_in_progress():
        # Belgi faqat ish tugagach yoziladi, ish esa daqiqalar davom etadi.
        # Shu oraliqda buyruq qaytarilsa, admin "boshlandi" degan javob olardi,
        # aslida esa hech narsa boshlanmasdi.
        await message.answer(
            "⏳ Yakuniy hisob-kitob hozir ketyapti. Tugagach xabar keladi."
        )
        return

    await message.answer(
        "🏁 Yakuniy hisob-kitob boshlandi. Bu bir necha daqiqa olishi mumkin — "
        "tugagach xabar keladi."
    )
    _spawn(sweeper.final_settlement(bot, sweeper.RateLimiter()))


@router.message(Command("export"))
async def cmd_export(message: Message) -> None:
    rows = await core.fetchall(
        """SELECT u.user_id, u.username, u.first_name, u.last_name,
                  u.points_confirmed, u.points_pending, u.trust_score, u.status,
                  u.liveness, u.account_age_bucket,
                  u.captcha_ms, u.registered_at,
                  (SELECT COUNT(*) FROM referrals r
                    WHERE r.inviter_id=u.user_id AND r.status='confirmed') AS confirmed,
                  (SELECT COUNT(*) FROM referrals r
                    WHERE r.inviter_id=u.user_id AND r.status='revoked')   AS revoked
             FROM users u
            ORDER BY u.points_confirmed DESC, u.registered_at ASC"""
    )
    buf = io.StringIO()
    writer = csv.writer(buf)
    if rows:
        writer.writerow(rows[0].keys())
        for r in rows:
            writer.writerow([r[k] for k in r.keys()])
    data = buf.getvalue().encode("utf-8-sig")  # Excel uchun BOM
    await message.answer_document(
        BufferedInputFile(data, filename=f"ucraft_{config.now()}.csv"),
        caption=f"📄 {len(rows)} ta yozuv.\n<i>Shaxsiy ma'lumot yo'q — "
                f"bot telefon raqamini umuman so'ramaydi.</i>",
    )


# ======================================================================
#  Ommaviy xabar
# ======================================================================
@router.message(Command("broadcast"))
async def cmd_broadcast(message: Message, command: CommandObject, bot: Bot) -> None:
    """Hammaga xabar. Yetmagan xabarlar tiriklik jadvaliga yoziladi.

    Eski botda yetmagan xabar `failed += 1` bo'lib yo'q bo'lardi va
    "hisob o'chirilgan" degan eng qimmatli belgi tashlab yuborilardi.
    """
    if not command.args:
        await message.answer(
            "Kerak: /broadcast &lt;matn&gt;\n\n"
            "<i>Xabar HTML sifatida yuboriladi. Avval o'zingizga sinab ko'ring.</i>"
        )
        return

    text = command.args
    total = int(await core.fetchval(
        "SELECT COUNT(*) FROM users WHERE status <> 'banned' "
        "AND liveness NOT IN ('deactivated','notfound')", (), 0,
    ))
    await message.answer(f"📣 {total} ta foydalanuvchiga yuborilmoqda...")
    _spawn(_broadcast(bot, message.chat.id, text, total))


async def _broadcast(bot: Bot, report_to: int, text: str, total: int) -> None:
    rows = await core.fetchall(
        "SELECT user_id FROM users WHERE status <> 'banned' "
        "AND liveness NOT IN ('deactivated','notfound') ORDER BY user_id"
    )
    sent = failed = 0
    for i, row in enumerate(rows, start=1):
        if await notify.send(bot, int(row["user_id"]), text):
            sent += 1
        else:
            failed += 1
        # ~15 xabar/sekund: Telegram chegarasining yarmi, qolgani
        # oddiy foydalanuvchilar uchun bo'sh qoladi.
        await asyncio.sleep(1 / 15)
        if i % 500 == 0:
            await notify.send(bot, report_to, f"📣 {i}/{total} — ✅{sent} ❌{failed}")

    dead = int(await core.fetchval(
        "SELECT COUNT(*) FROM users WHERE liveness IN ('deactivated','notfound')", (), 0,
    ))
    await notify.send(
        bot, report_to,
        f"📣 <b>Yuborish tugadi</b>\n"
        f"✅ Yetdi: {sent}\n❌ Yetmadi: {failed}\n\n"
        f"🔴 Bazada o'chgan hisoblar: {dead}\n"
        f"<i>Har bir yetmagan xabar sababi bilan yozildi — /stats da ko'rinadi.</i>",
    )

# DIQQAT: bu yerga "noma'lum buyruq" ushlagichi QO'YILMAYDI. Admin router
# eng birinchi ro'yxatdan o'tadi, shuning uchun bunday ushlagich adminning
# /start, /profil, /havola kabi oddiy buyruqlarini yutib yuborardi —
# ya'ni admin botni oddiy foydalanuvchi sifatida sinab ko'ra olmasdi.
