"""Sayt uchun `data/leaderboard.json` fayli va uni saytga yuborish.

Sayt bazaga tegmaydi. Bot har daqiqada shu faylni yozadi va o'sha
mazmunni saytga o'zi yuboradi (`push.py`). Shuning uchun sayt qanchalik
ko'p ochilsa ham bot sekinlashmaydi, va botda ochiq port kerak emas.

Fayl saytga yuborilgandan keyin ham qoladi: u mahalliy nusxa va zaxira.
Yuborish ishlamay qolsa ham fayl yozilaveradi.

Ikkita qoida:

1. **Faqat tasdiqlangan ball chiqadi.** Kutish davridagi ball reytingda
   yo'q — soxta hisob yig'ayotgan odam saytda birinchi o'rinda ko'rinmaydi.
2. **Familiya to'liq yozilmaydi** ("Azamat B."), chunki bu ochiq sahifa.

Fayl avval vaqtinchalik nomga yoziladi, keyin o'rniga qo'yiladi. Shunda
sayt yarim yozilgan faylni hech qachon o'qimaydi.
"""
from __future__ import annotations

import asyncio
import json
import logging
import os

import config
import push
from db import core, stats

log = logging.getLogger(__name__)


async def build() -> dict:
    # Hamma so'rov bitta suratdan olinadi — orasiga yozuv tushmaydi.
    # Busiz saytda ba'zan ro'yxat bilan umumiy son bir-biriga to'g'ri
    # kelmasdi (ikki so'rov orasida ball tasdiqlanib qolsa). `standings`
    # ham AYNAN shu surat ichida olinishi shart: aks holda sayt bitta
    # odamga "siz 4-o'rindasiz" deb yozib turib, yonidagi ro'yxatda uni
    # 5-qatorda ko'rsatib qo'yishi mumkin edi.
    #
    # Surat butun botning yozuvini to'xtatib turadi, shuning uchun bu
    # blok qisqa: uchta so'rov, boshqa hech narsa. Qayta ishlash pastda,
    # surat yopilgandan keyin bo'ladi.
    async with core.snapshot():
        rows = await stats.leaderboard(config.LEADERBOARD_SIZE)
        standing_rows = await stats.standings(config.STANDINGS_SIZE)
        totals = await stats.totals()
    return {
        "updated_at": config.now(),
        "contest_ends_at": config.CONTEST_END,
        "contest_open": config.contest_is_open(),
        "prize_places": config.PRIZE_PLACES,
        "points_per_referral": config.POINTS_PER_REFERRAL,
        "total_participants": totals["participants"],
        "total_confirmed_referrals": totals["confirmed"],
        "leaderboard": [
            {
                "rank": i,
                "name": stats.display_name(row, mask=True),
                "points": int(row["points"]),
                "referrals": int(row["referrals"]),
            }
            for i, row in enumerate(rows, start=1)
        ],
        "standings": _standings(standing_rows),
    }


def _standings(rows: list) -> dict[str, dict]:
    """Kod -> o'rin jadvali. Sayt `?me=<kod>` ni shu yerdan topadi.

    O'rin QAYTA HISOBLANMAYDI va qayta saralanmaydi — u shunchaki
    `stats.standings()` qaytargan tartibning nechanchi qatori ekani.
    Tartib `leaderboard()` niki bilan bir xil bo'lgani uchun yuqoridagi
    ro'yxat bilan bu jadval hech qachon qarama-qarshi chiqmaydi.
    Bu yerda o'zimizcha saralasak yoki `rank_of()` ni chaqirsak, ikkita
    turli javob paydo bo'lardi (`rank_of` teng ball va teng ro'yxatdan
    o'tish vaqtida ikki odamga bir xil raqam beradi).

    Ism ro'yxatdagidek qisqartiriladi — bu ochiq sahifa, familiya to'liq
    yozilmaydi.

    Kodsiz odam jadvalga tushmaydi, lekin o'rni hisobga olinadi: `rank`
    qatorlar bo'yicha yuradi, `continue` esa faqat yozuvni tashlaydi.

    BALLSIZ ODAM JADVALGA TUSHADI, `rank: None` bilan. `stats.standings()`
    ularni ataylab qaytaradi. Sayt uchun bu ikkitasi butunlay boshqa gap:
    kod jadvalda yo'q bo'lsa — "kodni xato yozgan bo'lishingiz mumkin",
    kod bor-u `rank` bo'sh bo'lsa — "hali birorta tasdiqlangan taklif
    yo'q". Ikkinchisi tanlov boshida deyarli hamma uchun to'g'ri javob,
    va uni birinchisi bilan almashtirib qo'yish odamni o'z tugmasidan
    kelib turib "sizda bunday kod yo'q" degan xabarga urib qo'yardi.

    O'rin sanagichi faqat balli qatorda oldinga suriladi, shuning uchun
    ballsizlar qo'shilgani ro'yxatdagilarning o'rnini surib yubormaydi.

    DIQQAT: bu jadval — "kod -> odam" ma'lumotnomasi. Sayt uni butunligicha
    hech qachon tarqatmasligi kerak; faqat manzildagi bitta kodni topib,
    o'shani ko'rsatadi.
    """
    out: dict[str, dict] = {}
    rank = 0
    for row in rows:
        points = int(row["points"])
        if points > 0:
            rank += 1
        raw = row["codes"]
        if not raw:
            continue
        entry = {
            "rank": rank if points > 0 else None,
            "points": points,
            "referrals": int(row["referrals"]),
            "name": stats.display_name(row, mask=True),
        }
        # Bitta odamning hamma faol kodi bitta o'ringa olib boradi —
        # u qaysi havolasini bosmasin, o'z qatorini ko'radi.
        for code in str(raw).split(","):
            code = code.strip().upper()
            if code:
                out[code] = entry
    return out


async def write_once() -> dict:
    """Faylni yozadi va yozilgan mazmunni qaytaradi.

    Qaytarilishi bejiz: shu mazmun saytga ham yuboriladi. Yuborish uchun
    `build()` ni ikkinchi marta chaqirsak, bazaning surati daqiqasiga
    ikki marta olinardi va bot ikki barobar ko'p to'xtab turardi.
    """
    payload = await build()
    path = config.LEADERBOARD_JSON
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".json.tmp")
    body = json.dumps(payload, ensure_ascii=False, indent=1)

    # `os.replace` nomni atomik almashtiradi, lekin MAZMUN diskka
    # yetib borganiga kafolat bermaydi. Tok o'chsa, sayt bo'sh yoki
    # yarim yozilgan fayl bilan qolishi mumkin — nom joyida, ichi bo'sh.
    # `flush` + `fsync` shuni oldini oladi.
    with open(tmp, "w", encoding="utf-8", newline="\n") as fh:
        fh.write(body)
        fh.flush()
        os.fsync(fh.fileno())
    os.replace(tmp, path)  # atomik almashtirish
    return payload


async def run_forever(stop: asyncio.Event) -> None:
    """Har daqiqada faylni yangilab, saytga yuborib turadi.

    Xato bo'lsa ham to'xtamaydi: bitta yozuv muvaffaqiyatsiz bo'lgani
    uchun butun reyting yangilanishdan to'xtab qolmasligi kerak.

    TARTIB MUHIM: avval diskka yoziladi, keyin saytga yuboriladi. Disk —
    mahalliy nusxa va zaxira; sayt yoki internet ishlamay qolsa ham
    ma'lumot yo'qolmaydi va bot to'xtamaydi. Teskarisi bo'lsa, sayt
    javob bermagan kechada bizda hech qanday yozuv qolmasdi.
    """
    log.info("Reyting fayli yozila boshladi: %s", config.LEADERBOARD_JSON)
    while not stop.is_set():
        try:
            payload = await write_once()
        except Exception:
            log.exception("leaderboard.json yozilmadi")
        else:
            # `push.send` hech qachon xato ko'tarmasligi KERAK, va u shunday
            # yozilgan. Shunga qaramay bu yerda ham `try` turadi, chunki
            # bahosi bitta qator, narxi esa — agar o'sha va'da bir kun
            # buzilsa — butun reyting halqasining jimgina o'lishi. Vazifa
            # ichidagi xato hech qayerda ko'rinmaydi: bot ishlab turadi,
            # fayl esa yangilanmay qoladi va buni faqat sayt eskirganda
            # bilamiz.
            try:
                await push.send(payload)
            except Exception:
                log.exception("reyting saytga yuborilmadi")
        try:
            await asyncio.wait_for(stop.wait(), timeout=config.LEADERBOARD_EVERY)
        except asyncio.TimeoutError:
            pass
    log.info("Reyting fayli yozish to'xtatildi")
