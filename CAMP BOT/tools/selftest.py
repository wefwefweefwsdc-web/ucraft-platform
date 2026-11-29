"""Ishga tushirishdan oldingi tekshiruv. Telegram'ga ULANMAYDI.

    python tools/selftest.py

Rejadagi 10 ta tekshiruvning Telegram talab qilmaydiganlari shu yerda
avtomatlashtirilgan: ball daftari, kutish muddati, to'xtatish/tiklash,
bloklashning ikki yo'nalishi, ikki marta yozilmaslik va reyting.

ALOHIDA bazada ishlaydi (`data/selftest.db`), haqiqiy bazaga tegmaydi.
Har safar noldan boshlanadi.

Har bir tekshiruv nima uchun borligi ham yozilgan — chunki bu ro'yxat
kelajakda o'zgartirilganda "nima uchun bunday" degan savol chiqadi.
"""
from __future__ import annotations

import asyncio
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

# config import qilinishidan OLDIN — shunda alohida bazada ishlaydi.
os.environ["DB_PATH"] = "data/selftest.db"
for suffix in ("", "-wal", "-shm"):
    _target = ROOT / f"data/selftest.db{suffix}"
    if _target.exists():
        _target.unlink()

import config  # noqa: E402
from db import core, ledger, referrals, stats, users  # noqa: E402

config.enable_utf8_console()

PASS: list[str] = []
FAIL: list[str] = []


def check(name: str, ok: bool, why: str, detail: str = "") -> None:
    (PASS if ok else FAIL).append(name)
    print(f"{'OK ' if ok else 'XATO'} {name}")
    print(f"      nega: {why}")
    if detail:
        print(f"      {detail}")
    print()


class FakeUser:
    """`users.ensure()` uchun Telegram foydalanuvchisining o'rnini bosadi."""

    def __init__(self, uid: int, name: str, username: str | None = None):
        self.id = uid
        self.first_name = name
        self.last_name = None
        self.username = username
        self.language_code = "uz"
        self.is_premium = False
        self.is_bot = False


A = 8_500_000_001   # taklif qiluvchi
B = 8_500_000_002   # taklif qilingan
C = 8_500_000_003   # ikkinchi taklif qilingan
D = 8_500_000_004   # A ni taklif qilgan odam (yuqoriga qarab kaskad uchun)
E = 8_500_000_005   # /revoke ni qaytarish tekshiruvi uchun (A ga tegmaydi)
F = 8_500_000_006   # E taklif qilgani
G = 8_500_000_007   # E taklif qilgani, hech qachon tasdiqlanmagani


async def points(uid: int) -> int:
    row = await users.get(uid)
    return int(row["points_confirmed"]) if row else 0


async def main() -> None:
    print(f"\nTekshiruv bazasi: {config.DB_PATH}\n")
    await core.init()

    for uid, name in ((A, "Azamat"), (B, "Bekzod"), (C, "Charos"), (D, "Doston"),
                      (E, "Elyor"), (F, "Farrux"), (G, "Gulnora")):
        await users.ensure(FakeUser(uid, name, name.lower()))

    # ---------------------------------------------------------------- 1
    # Ikki qavat alohida tekshiriladi: dastur qavati (create None qaytaradi)
    # va baza qavati (CHECK qoidasi to'g'ridan-to'g'ri INSERT ni ham rad etadi).
    # Ikkinchisi muhimroq: dasturdagi `if` kelajakda o'chib ketishi mumkin,
    # baza qoidasi esa hech qachon.
    app_layer = await referrals.create(A, A, None) is None
    try:
        await core.write(
            """INSERT INTO referrals (inviter_id, invitee_id, code_used, created_at)
               VALUES (?, ?, ?, ?)""",
            (A, A, None, config.now()),
        )
        db_layer, detail = False, "baza qabul qildi (!)"
    except Exception as exc:
        db_layer = "CHECK" in str(exc) or "constraint" in str(exc).lower()
        detail = f"baza rad etdi: {type(exc).__name__}: {exc}"
    check("1. O'zini o'zi taklif qilish imkonsiz", app_layer and db_layer,
          "Ikki qavat: create() None qaytaradi, undan tashqari bazaning o'zida "
          "CHECK (inviter_id <> invitee_id) turadi. Dasturdagi tekshiruv "
          "unutilishi mumkin, baza qoidasi esa hech qachon.",
          f"dastur qavati: {app_layer}, {detail}")

    # ---------------------------------------------------------------- 2
    ref_b = await referrals.create(A, B, None)
    try:
        dup = await referrals.create(D, B, None)
    except Exception:
        dup = None
    check("2. Bitta odam ikki marta taklif qilingan bo'la olmaydi", dup is None,
          "ux_referrals_invitee UNIQUE indeksi. Eski botdagi 'ikki marta ball' "
          "xatosi aynan shu yerda tug'ilardi.",
          f"birinchi yozuv: #{ref_b['id']}")

    # ---------------------------------------------------------------- 3
    entered = await referrals.enter_escrow(int(ref_b["id"]), config.HOLD_SECONDS)
    again = await referrals.enter_escrow(int(ref_b["id"]), config.HOLD_SECONDS)
    check("3. Kutish muddatiga faqat bir marta kiradi",
          entered is not None and again is None,
          "Tugma ikki marta bosilsa ikkita '+50 ball yo'lda' xabari "
          "ketmasligi kerak.",
          f"birinchi: {entered}, ikkinchi: {again}")

    # ---------------------------------------------------------------- 4
    board = await stats.leaderboard(10)
    on_board = any(int(r["user_id"]) == A and int(r["points"]) > 0 for r in board)
    check("4. Kutishdagi ball reytingda ko'rinmaydi", not on_board,
          "Soxta hisob yig'ayotgan odam saytdagi birinchi o'rinda tura "
          "olmasligi kerak. Reyting faqat tasdiqlangan ballni ko'rsatadi.",
          f"A ning tasdiqlangan bali: {await points(A)}, kutishda: 50")

    # ---------------------------------------------------------------- 5
    await referrals.confirm(int(ref_b["id"]), trust=80)
    p1 = await points(A)
    await referrals.confirm(int(ref_b["id"]), trust=80)   # takroriy
    p2 = await points(A)
    check("5. Tasdiqlash +50 beradi, takrori hech narsa bermaydi",
          p1 == 50 and p2 == 50,
          "ux_ledger_once indeksi ikkinchi yozuvni o'tkazmaydi.",
          f"bir marta: {p1}, ikki marta: {p2}")

    # ---------------------------------------------------------------- 6
    await referrals.suspend(int(ref_b["id"]), "kanaldan chiqib ketdi")
    p_susp = await points(A)
    await referrals.restore(int(ref_b["id"]))
    p_rest = await points(A)
    kinds = [h["kind"] for h in await ledger.history(A, 10)]
    check("6. To'xtatish ballni oladi, tiklash qaytaradi",
          p_susp == 0 and p_rest == 50 and kinds.count(ledger.KIND_CONFIRM) == 2,
          "Kanaldan chiqib ketish — eng ko'p uchraydigan va QAYTARIB bo'ladigan "
          "holat. Uni butunlay bekor qilish bilan aralashtirsak, tasodifan "
          "obunani bekor qilgan haqiqiy odam do'stiga 50 ball zarar keltiradi.",
          f"to'xtatilgach {p_susp}, tiklangach {p_rest}; daftar: {kinds}")

    # ---------------------------------------------------------------- 6b
    # E/F/G ataylab alohida olindi — A ning bali keyingi tekshiruvlarda
    # aniq 100 bo'lishi kerak, shuning uchun bu yerda unga tegilmaydi.
    ref_f = await referrals.create(E, F, None)
    await referrals.enter_escrow(int(ref_f["id"]), config.HOLD_SECONDS)
    await referrals.confirm(int(ref_f["id"]), trust=80)
    await referrals.revoke(int(ref_f["id"]), "admin xato bosdi")
    p_rev = await points(E)
    undone = await referrals.restore(int(ref_f["id"]), actor="test")
    p_back = await points(E)

    # Hech qachon tasdiqlanmagan yozuv: qaytarilsa ham ball BERILMAYDI,
    # navbatga tushadi.
    ref_g = await referrals.create(E, G, None)
    await referrals.enter_escrow(int(ref_g["id"]), config.HOLD_SECONDS)
    await referrals.revoke(int(ref_g["id"]), "tekshiruv xatosi")
    await referrals.restore(int(ref_g["id"]), actor="test")
    g_row = await referrals.get(int(ref_g["id"]))
    p_after_g = await points(E)
    queued = [int(r["id"]) for r in await referrals.due_for_settlement(50)]

    check("6b. Bekor qilingan taklifni ham qaytarib bo'ladi",
          p_rev == 0 and undone and p_back == 50
          and g_row["status"] == "pending" and p_after_g == 50
          and int(ref_g["id"]) in queued,
          "Admin /revoke ni xato bosishi mumkin. Ilgari restore() faqat "
          "'to'xtatilgan' yozuvni qidirardi — ya'ni /revoke ni qaytarishning "
          "yagona yo'li bazaga qo'lda kirish edi. Shu bilan birga hech qachon "
          "tasdiqlanmagan yozuvga ball ko'r-ko'rona berilmasligi kerak: "
          "aks holda /restore tekshiruvni butunlay chetlab o'tish tugmasiga "
          "aylanardi.",
          f"bekor qilingach {p_rev}, qaytargach {p_back}; "
          f"tasdiqlanmagani: {g_row['status']}, ball {p_after_g}, "
          f"navbatda: {int(ref_g['id']) in queued}")

    # ---------------------------------------------------------------- 7
    ref_c = await referrals.create(A, C, None)
    await referrals.enter_escrow(int(ref_c["id"]), config.HOLD_SECONDS)
    await referrals.confirm(int(ref_c["id"]), trust=80)

    ref_a = await referrals.create(D, A, None)
    await referrals.enter_escrow(int(ref_a["id"]), config.HOLD_SECONDS)
    await referrals.confirm(int(ref_a["id"]), trust=80)

    before_a, before_d = await points(A), await points(D)
    touched = await referrals.revoke_all_for_ban(A, actor="test")
    after_a, after_d = await points(A), await points(D)
    check("7. Bloklash IKKI yo'nalishda ham ball oladi",
          before_a == 100 and before_d == 50 and after_a == 0 and after_d == 0,
          "Faqat bloklangan odam yig'gan ballni olish yetarli emas. Uni TAKLIF "
          "QILGAN odamning bali ham ketishi kerak — 400 ta soxta hisob aynan "
          "shu yo'l bilan ball keltirgan.",
          f"A: {before_a} -> {after_a}, D: {before_d} -> {after_d}, "
          f"ta'sirlangan: {len(touched)} ta")

    # ---------------------------------------------------------------- 8
    touched2 = await referrals.revoke_all_for_ban(A, actor="test")
    after2_a, after2_d = await points(A), await points(D)
    check("8. Ikki marta bloklash ballni ikki marta olmaydi",
          after2_a == 0 and after2_d == 0 and not touched2,
          "Admin asabiylashib /ban ni ikki marta bossa, D ning bali -100 ga "
          "tushib ketmasligi kerak.",
          f"A: {after2_a}, D: {after2_d}, ikkinchi urinish: {len(touched2)} ta")

    # ---------------------------------------------------------------- 9
    reopened = await referrals.reopen_after_unban(A)
    after_reopen = await points(D)
    check("9. Blokdan chiqarish ballni ko'r-ko'rona qaytarmaydi",
          reopened > 0 and after_reopen == 0,
          "Blok va blokdan chiqarish orasida taklif qilinganlarning hisobi "
          "o'chib ketgan bo'lishi mumkin. Shuning uchun ball darrov qaytmaydi — "
          "yozuvlar qayta tekshiruvga qo'yiladi.",
          f"qayta tekshiruvga: {reopened} ta, D ning bali: {after_reopen}")

    # --------------------------------------------------------------- 9b
    due_ids = {int(r["id"]) for r in await referrals.due_for_settlement(200)}
    reopened_ids = {
        int(r["id"]) for r in await core.fetchall(
            "SELECT id FROM referrals WHERE status='pending' AND epoch > 0"
        )
    }
    check("9b. Blokdan chiqarilgan yozuvlar hisob-kitobga qaytadi",
          bool(reopened_ids) and reopened_ids <= due_ids,
          "Bu ikki funksiya orasidagi jim bog'liqlik. reopen_after_unban() "
          "`stage` ga TEGMAYDI, due_for_settlement() esa `stage='escrow'` "
          "bo'lganini talab qiladi. Agar kimdir confirm() ni `stage='settled'` "
          "qilib o'zgartirsa, blokdan chiqarilgan yozuvlar 'pending' da "
          "abadiy osilib qoladi va odam balini qaytarib ololmaydi — hech "
          "qanday xato xabari chiqmaydi.",
          f"qayta ochilgan: {sorted(reopened_ids)}, "
          f"hisob-kitob navbatida: {sorted(due_ids)}")

    # --------------------------------------------------------------- 10
    await core.write("UPDATE users SET points_confirmed = 9999 WHERE user_id=?", (A,))
    total, drift = await ledger.recount_all()
    fixed = await points(A)
    check("10. /recount keshni daftardan qayta tiklaydi",
          drift >= 1 and fixed == 0,
          "points_confirmed — bu tezlik uchun saqlangan nusxa. Haqiqat ball "
          "daftarida. Nusxa buzilsa, uni har doim qayta hisoblab tiklash mumkin.",
          f"{total} ta foydalanuvchi ko'rildi, {drift} tasida farq topildi, "
          f"A: 9999 -> {fixed}")

    # --------------------------------------------------------------- 11
    check("11. Baza butun", await core.integrity_ok(),
          "PRAGMA integrity_check — bot ishga tushayotganda ham shu tekshiriladi.")

    await core.close()

    print("-" * 64)
    print(f"  o'tdi: {len(PASS)}     yiqildi: {len(FAIL)}")
    if FAIL:
        for name in FAIL:
            print(f"     - {name}")
        print()
        raise SystemExit(1)
    print()
    print("  Ball tizimi ishonchli. Qolgan tekshiruvlar (obuna,")
    print("  tiriklik) ikkita haqiqiy Telegram hisobi bilan qo'lda")
    print("  o'tkaziladi.")
    print()


if __name__ == "__main__":
    asyncio.run(main())
