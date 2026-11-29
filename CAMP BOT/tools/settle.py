"""Yakuniy hisob-kitob — SINOV KO'RINISHI. Hech narsa o'zgartirmaydi.

    python tools/settle.py              # sovrinli o'rinlar + xavf tahlili
    python tools/settle.py --all        # butun reyting
    python tools/settle.py --save       # hisobotni faylga ham yozadi

NEGA BU FAYL HECH NARSA YOZMAYDI
--------------------------------
Haqiqiy hisob-kitobni ishga tushiradigan ATIGI IKKI yo'l bor va bu ataylab
shunday:

    1. Bot o'zi — `SETTLEMENT_AT` vaqti kelganda sweeper avtomatik boshlaydi;
    2. Admin — botda `/settle apply` buyrug'i.

Ikkalasi ham bitta jarayon ichida ishlaydi va `final_settlement_done` kaliti
bilan qulflangan, shuning uchun ikki marta o'tkazib bo'lmaydi. Agar SHU
skript ham hisob-kitob qila olsa, u bot ishlab turgan paytda ikkinchi
jarayon bo'lib qo'shilardi: o'sha takliflarni bir vaqtda tekshirib, bir
xil qatorlarni bir-birining ustiga yozardi. SQLite buni to'liq to'xtata
olmaydi — WAL rejimi bir vaqtda o'qishga ruxsat beradi, lekin holat
o'zgarishlari ketma-ketligini saqlab qolmaydi.

Shuning uchun bu yerda Telegram'ga bitta ham so'rov yuborilmaydi va bazaga
bitta ham yozuv yozilmaydi. Bu — KO'ZOYNAK, tugma emas.

NIMANI KO'RSATADI
-----------------
Rejadagi "24-avgustdagi mashq" aynan shu: bugungi holat bo'yicha g'oliblar
kimlar bo'lishini va ularning ballari qanchalik mustahkam turganini
ko'rsatadi. Botdagi `/settle` ham shuni qiladi, lekin Telegram xabari
uzunligi cheklangan — bu yerda esa har bir sovrinli o'rin uchun har bir
taklif alohida ochib beriladi.
"""
from __future__ import annotations

import asyncio
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import config  # noqa: E402
from antifraud import ids as id_tools  # noqa: E402
from db import core, stats  # noqa: E402

LIVE_RISK = ("deactivated", "notfound")

OUT: list[str] = []


def say(line: str = "") -> None:
    print(line)
    OUT.append(line)


async def _invitees(uid: int) -> list:
    """Shu odam taklif qilgan HAMMA odam (bekor qilinganlardan tashqari)."""
    return await core.fetchall(
        """SELECT r.id, r.invitee_id, r.status, r.created_at,
                  u.username, u.first_name, u.last_name,
                  u.liveness, u.trust_score, u.account_age_bucket,
                  u.subs_ok
             FROM referrals r JOIN users u ON u.user_id = r.invitee_id
            WHERE r.inviter_id=? AND r.status <> 'revoked'
            ORDER BY r.invitee_id""",
        (uid,),
    )


def _risk_marks(row) -> list[str]:
    """Bitta taklif bo'yicha xavf belgilari."""
    marks = []
    if row["liveness"] in LIVE_RISK:
        marks.append(f"hisob {row['liveness']}")
    if row["account_age_bucket"] == id_tools.BUCKET_CAMPAIGN_BORN:
        marks.append("tanlov paytida ochilgan")
    if not row["subs_ok"]:
        marks.append("obuna yo'q")
    if int(row["trust_score"] or 0) < config.TRUST_AUTO_CONFIRM:
        marks.append(f"ishonch {row['trust_score']}")
    return marks


async def main() -> None:
    config.enable_utf8_console()
    show_all = "--all" in sys.argv
    save = "--save" in sys.argv

    await core.init()

    done = await core.kv_get("final_settlement_done")
    limit = 1000 if show_all else config.PRIZE_PLACES * 2
    board = await stats.leaderboard(limit)
    totals = await stats.totals()
    scale = await id_tools.day_scale()

    say()
    say("=" * 72)
    say("  YAKUNIY HISOB-KITOB — SINOV KO'RINISHI (hech narsa o'zgarmaydi)")
    say("=" * 72)
    say(f"  Hozir            : {config.fmt_dt(config.now())}")
    say(f"  Tanlov tugaydi   : {config.fmt_dt(config.CONTEST_END)}  "
        f"({config.days_left()} kun qoldi)")
    say(f"  Hisob-kitob vaqti: {config.fmt_dt(config.SETTLEMENT_AT)}")
    if done:
        say(f"  ⚠️  Haqiqiy hisob-kitob ALLAQACHON o'tkazilgan: "
            f"{config.fmt_dt(int(done))}")
    say(f"  Ishtirokchilar   : {totals['participants']:,}")
    say(f"  Takliflar        : {totals['confirmed']:,} tasdiqlangan · "
        f"{totals['pending']:,} kutishda · {totals['suspended']:,} to'xtatilgan · "
        f"{totals['revoked']:,} bekor")
    say(f"  Hisoblar         : {totals['flagged']:,} shubhali · "
        f"{totals['banned']:,} bloklangan · {totals['dead']:,} o'chirilgan")
    say(f"  ID tezligi       : {scale:,}/kun  "
        f"(yaqin chegara {scale // config.ADJACENT_DIVISOR:,})")
    say()

    if not board:
        say("  Reyting bo'sh — hali hech kim ball to'plamagan.")
        await core.close()
        return

    risky_winners = 0
    at_risk_points = 0

    for i, row in enumerate(board, start=1):
        uid = int(row["user_id"])
        is_prize = i <= config.PRIZE_PLACES
        report = await id_tools.cluster_report(uid)
        invitees = await _invitees(uid)

        confirmed = [r for r in invitees if r["status"] == "confirmed"]
        shaky = [r for r in confirmed if _risk_marks(r)]
        dead = [r for r in confirmed if r["liveness"] in LIVE_RISK]

        head = "🏆" if is_prize else "  "
        name = stats.display_name(row)
        say(f"{head} {i:>3}. {name:<24} {uid:>13}   "
            f"{row['points']:>5} ball   {len(confirmed):>3} taklif")

        if report["verdict"] in ("high", "medium"):
            say(f"        ⚠️  GURUH TAHLILI: {report['verdict']} "
                f"(shubha {report['suspicion']}/8) — "
                f"yaqin juftlar {report['adjacent_pairs']}, "
                f"eng kichik farq {report['min_gap']:,}, "
                f"tanlov paytida ochilgan {report['campaign_born']}/{report['n']}")
            if is_prize:
                risky_winners += 1

        if dead:
            say(f"        ☠️  {len(dead)} ta o'chirilgan hisob "
                f"= {len(dead) * config.POINTS_PER_REFERRAL} ball xavf ostida")
            if is_prize:
                at_risk_points += len(dead) * config.POINTS_PER_REFERRAL

        # Sovrinli o'rinlar uchun har bir shubhali taklif ochib beriladi —
        # qaror qabul qiladigan odam nimaga qarab qaror qilayotganini
        # ko'rishi kerak, "shubhali" degan yorliq yetarli emas.
        if is_prize and shaky:
            for r in shaky[:20]:
                say(f"           · {stats.display_name(r):<20} "
                    f"{int(r['invitee_id']):>13}  "
                    f"[{', '.join(_risk_marks(r))}]")
            if len(shaky) > 20:
                say(f"           · … yana {len(shaky) - 20} ta")

        if is_prize and i == config.PRIZE_PLACES:
            say("  " + "-" * 68 + "  ← SOVRIN CHEGARASI")

    say()
    say("-" * 72)
    say(f"  Sovrinli o'rinlardagi shubhali odamlar : {risky_winners}")
    say(f"  Xavf ostidagi ball (o'chgan hisoblar)  : {at_risk_points}")
    say()
    say("  Bu ro'yxat HOZIRGI holat. Yakuniy tekshiruv har bir hisobni")
    say("  Telegram orqali qayta so'raydi, shuning uchun natija o'zgarishi")
    say("  mumkin — aynan shuning uchun ham u sovrindan OLDIN o'tkaziladi.")
    say()
    say("  Haqiqiy hisob-kitob bu skriptdan ishga tushmaydi.")
    say("  Bot o'zi belgilangan vaqtda boshlaydi, yoki admin /settle apply.")
    say()

    if save:
        path = config.DB_PATH.parent / "settle_preview.txt"
        path.write_text("\n".join(OUT), encoding="utf-8")
        print(f"  Hisobot yozildi: {path}\n")

    await core.close()


if __name__ == "__main__":
    asyncio.run(main())
