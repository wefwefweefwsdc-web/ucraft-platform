"""Eski tanlov bazasidan ID chegarasini ko'chirish. BIR MARTA ishlatiladi.

    python tools/import_frontier.py

Nima uchun kerak
----------------
Telegram foydalanuvchi ID'lari o'sib boradi. Eski tanlov papkasida
(`RISE UP4/`) 11 918 ta HAQIQIY ID bor va, eng muhimi, o'sha bazaning
SANALANGAN nusxalari ham saqlanib qolgan:

    users.db.bak-20260711-221644   ->  11-iyulga kelib ID lar 8 991 414 158 ga yetgan
    users.db                       ->  26-iyulga kelib ID lar 8 999 989 537 ga yetgan

Bu ikkita nuqta taxmin emas, **o'lchov**. Ulardan ikkita narsa chiqadi:

  1. Hisob yoshi. ID si 8 991 414 158 dan kichik bo'lgan har qanday hisob
     11-iyuldan OLDIN ochilgan — bu isbot, chunki ID lar faqat o'sib boradi.
  2. Kunlik tezlik (DAY_SCALE): (8 999 989 537 - 8 991 414 158) / 15 kun.
     Shundan "ikki hisob necha daqiqa farq bilan ochilgan" degan o'lchov
     kelib chiqadi — soxta guruhni fosh qiladigan asosiy belgi shu.

Nega faqat sanasi bor fayllar olinadi?
--------------------------------------
Nusxalarning fayl vaqti (mtime) hammasida bir xil — ular ko'chirilgan,
shuning uchun mtime yaroqsiz. Sana FAQAT fayl nomidan olinadi
(`-YYYYMMDD-HHMMSS`), asosiy `users.db` uchun esa mtime ishlatiladi.
Sanasi noma'lum nusxa (masalan `users.db.wiped.bak`) O'TKAZIB YUBORILADI —
noto'g'ri sana butun egri chiziqni buzadi, yo'q sana esa hech narsani buzmaydi.

Bu skript eski fayllarga **faqat o'qish** rejimida tegadi.
"""
from __future__ import annotations

import asyncio
import re
import sqlite3
import sys
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import config  # noqa: E402
from antifraud import ids  # noqa: E402
from db import core  # noqa: E402

# users.db.bak-20260711-221644
DATED = re.compile(r"-(\d{4})(\d{2})(\d{2})-\d{6}$")


def _peek(path: Path) -> tuple[int, int, int] | None:
    """(nechta, eng_kichik, eng_katta) — faqat o'qish rejimida."""
    try:
        conn = sqlite3.connect(f"file:{path.as_posix()}?mode=ro", uri=True)
    except sqlite3.Error:
        return None
    try:
        row = conn.execute(
            "SELECT COUNT(*), MIN(user_id), MAX(user_id) FROM users WHERE user_id > 0"
        ).fetchone()
    except sqlite3.Error:
        return None
    finally:
        conn.close()
    if not row or not row[0]:
        return None
    return int(row[0]), int(row[1]), int(row[2])


def collect_anchors(main_db: Path) -> tuple[list[tuple[str, int, int]], list[str]]:
    """Sanasi ANIQ bo'lgan nuqtalarni yig'adi. (nuqtalar, o'tkazib yuborilganlar)"""
    if not main_db.exists():
        raise SystemExit(
            f"❌ Eski baza topilmadi: {main_db}\n"
            f"   config.py dagi LEGACY_DB yo'lini tuzating."
        )

    anchors: list[tuple[str, int, int]] = []
    skipped: list[str] = []

    for path in sorted(main_db.parent.glob(main_db.name + "*")):
        peek = _peek(path)
        if peek is None:
            skipped.append(f"{path.name}: o'qib bo'lmadi yoki bo'sh")
            continue
        n, _lo, hi = peek

        if path.name == main_db.name:
            # Asosiy fayl — mtime ishonchli, chunki u ko'chirilmagan.
            day = datetime.fromtimestamp(
                path.stat().st_mtime, timezone.utc
            ).strftime("%Y-%m-%d")
        else:
            m = DATED.search(path.stem if path.suffix == ".bak" else path.name)
            m = m or DATED.search(path.name)
            if not m:
                skipped.append(f"{path.name}: nomida sana yo'q (n={n:,}, max={hi:,})")
                continue
            day = f"{m.group(1)}-{m.group(2)}-{m.group(3)}"

        anchors.append((day, hi, n))

    # Bir kunga bir nechta fayl to'g'ri kelsa — eng kattasi olinadi.
    best: dict[str, tuple[int, int]] = {}
    for day, hi, n in anchors:
        cur = best.get(day)
        if cur is None or hi > cur[0]:
            best[day] = (hi, n)
    return sorted((d, hi, n) for d, (hi, n) in best.items()), skipped


async def main() -> None:
    config.enable_utf8_console()
    main_db = config.LEGACY_DB
    anchors, skipped = collect_anchors(main_db)

    print(f"\n📖 Eski papka: {main_db.parent}")
    for day, hi, n in anchors:
        print(f"   {day}   ID <= {hi:>16,}   (namuna: {n:,} ta hisob)")
    for note in skipped:
        print(f"   ⏭  {note}")

    if not anchors:
        raise SystemExit("❌ Sanasi aniq bo'lgan birorta nuqta topilmadi.")

    await core.init()
    before = int(await core.fetchval("SELECT COUNT(*) FROM id_frontier", (), 0))

    for day, hi, n in anchors:
        # min = max: bu qator "o'sha kuni ko'rilgan ID lar" emas, balki
        # "o'sha kunga kelib ID lar shu yergacha yetgan" degan CHEGARA.
        await core.write(
            """INSERT INTO id_frontier (day, min_user_id, max_user_id, n_seen)
               VALUES (?, ?, ?, ?)
               ON CONFLICT(day) DO UPDATE SET
                   max_user_id = MAX(max_user_id, excluded.max_user_id),
                   n_seen      = MAX(n_seen, excluded.n_seen)""",
            (day, hi, hi, n),
        )

    rows = await core.fetchall("SELECT * FROM id_frontier ORDER BY day")
    scale = await ids.day_scale(force=True)   # yangi nuqtalar bo'yicha qayta o'lchash
    frontier = await ids.campaign_frontier()

    print(f"\n✅ Yozildi. id_frontier qatorlari: {before} -> {len(rows)}")

    print(f"\n📐 DAY_SCALE = {scale:,} ID/kun", end="")
    print("  (O'LCHANGAN)" if len(rows) >= 2 else "  (boshlang'ich qiymat)")
    print(f"   Yaqin ID chegarasi:  {scale // config.ADJACENT_DIVISOR:>10,} "
          f"(~7 daqiqa ichida ochilgan hisoblar)")
    print(f"   Qo'shni chegarasi:   {scale // config.NEAR_DIVISOR:>10,} (~70 daqiqa)")
    if len(rows) < 2:
        print("   ⚠️  Bitta nuqta bor — bot bir kun ishlagach o'zi o'lchaydi.")

    print("\n🔬 Tekshiruv")
    probes = [(rows[0]["max_user_id"] - 50_000_000, "eng eski nuqtadan pastda")]
    for r in rows:
        probes.append((int(r["max_user_id"]) + 1, f"{r['day']} chegarasidan bir baland"))
    probes.append((int(rows[-1]["max_user_id"]) + 2_000_000_000, "bugungi yangi hisob"))
    for probe_id, label in probes:
        lower, bucket, conf = await ids.estimate(int(probe_id))
        when = config.fmt_dt(lower) if lower else "—"
        print(f"   {int(probe_id):>16,}  {label:<34} -> {bucket:<14} "
              f"(eng erta: {when})")

    if frontier:
        print(f"\n🚩 Tanlov chegarasi belgilangan: ID > {frontier:,}")
    else:
        print("\n🚩 Tanlov chegarasi hali belgilanmagan — bot birinchi marta")
        print("   ishga tushganda avtomatik yoziladi. Botni tanlov e'lon")
        print("   qilinishidan OLDIN ishga tushiring.")

    await core.close()
    print()


if __name__ == "__main__":
    asyncio.run(main())
