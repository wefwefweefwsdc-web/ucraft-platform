"""Reytingni saytga yuborish.

Yo'nalish bitta: BOT saytga yuboradi. Sayt hech qachon botga murojaat
qilmaydi va bazani ko'rmaydi. Shu sababli botda ochiq port, parol yoki
tashqi manzil kerak emas — u odatdagi mijoz sifatida ishlaydi.

Xavfsizlik bitta maxfiy so'z bilan: har bir so'rovda
`x-leaderboard-key` sarlavhasi ketadi. Saytda shu so'z boshqacha bo'lsa,
ma'lumot qabul qilinmaydi. Busiz istalgan odam saytga o'zini birinchi
o'ringa qo'ygan soxta reyting yuborib qo'yardi.

ASOSIY QOIDA: bu modul hech qachon xato ko'tarmaydi. Sayt o'chgan
bo'lsin, internet uzilgan bo'lsin, domen ishlamasin — tanlov davom
etaveradi. Sayt reytingni ko'rsatmay turishi noqulaylik; botning
to'xtab qolishi esa falokat.

Jurnal ATAYLAB kamgap. Sayt kechasi o'chib qolsa, bu modul har daqiqada
bittadan ogohlantirish yozsa, ertalabgacha `bot.log` ichida sakkiz yuzta
bir xil qator paydo bo'lardi va ular orasidan haqiqiy xatoni topib
bo'lmasdi. Shuning uchun birinchi xato yoziladi, keyin har o'ninchisi.
Tuzalgani ham yoziladi — faqat buzilganini yozadigan jurnal "qachon
tuzaldi?" degan savolga javob bera olmaydi.
"""
from __future__ import annotations

import asyncio
import json
import logging

import aiohttp

import config

log = logging.getLogger(__name__)

# 10 soniya — saytga bitta faylni yuborish uchun yetarlidan ko'p.
# Undan uzoq kutishning ma'nosi yo'q: bir daqiqadan keyin baribir
# yangi, yangiroq ma'lumot bilan qayta urinamiz.
TIMEOUT_SECONDS = 10

# Nechanchi xatodan keyin jurnalga yana yozamiz (birinchisi doim yoziladi).
LOG_EVERY = 10

# Butun jarayonda BITTA ulanish. Har daqiqada yangi `ClientSession`
# ochilsa, TLS qayta-qayta o'rnatilardi va yopilmagan ulanishlar
# to'planib qolardi. Dangasalik bilan ochamiz: sayt sozlanmagan bo'lsa
# umuman ochilmaydi.
_session: aiohttp.ClientSession | None = None

# Ketma-ket muvaffaqiyatsiz urinishlar soni. Nol — hammasi joyida.
_failures = 0

# Ishga tushganda bir marta yoziladigan xabar ko'rsatildimi.
_announced = False


def enabled() -> bool:
    """Sayt sozlanganmi. Ikkalasi ham bo'lishi shart.

    Manzil bor, kalit yo'q bo'lsa yuborishning ma'nosi yo'q: sayt
    kalitsiz so'rovni baribir rad etadi. Yarim sozlangan holatni jimgina
    "ishlayapti" deb ko'rsatgandan ko'ra, umuman yubormagan yaxshi.
    """
    return bool(config.WEBSITE_PUSH_URL and config.WEBSITE_PUSH_KEY)


def _announce() -> None:
    """Ishga tushgandagi bitta xabar — keyin jim bo'ladi."""
    global _announced
    if _announced:
        return
    _announced = True
    if enabled():
        # Kalit jurnalga YOZILMAYDI. `bot.log` ni ko'rish huquqi
        # maxfiy so'zni bilish huquqi degani emas.
        log.info("Reyting saytga yuboriladi: %s", config.WEBSITE_PUSH_URL)
    else:
        log.info(
            "Sayt sozlanmagan (WEBSITE_PUSH_URL / WEBSITE_PUSH_KEY bo'sh) — "
            "reyting faqat faylga yoziladi."
        )


def _session_now() -> aiohttp.ClientSession:
    """Ulanishni birinchi kerak bo'lganda ochadi."""
    global _session
    if _session is None or _session.closed:
        _session = aiohttp.ClientSession(
            timeout=aiohttp.ClientTimeout(total=TIMEOUT_SECONDS)
        )
    return _session


def _failed(reason: str, size: int) -> None:
    """Xatoni sanaydi va kerak bo'lsa jurnalga yozadi."""
    global _failures
    _failures += 1
    if _failures == 1 or _failures % LOG_EVERY == 0:
        log.warning(
            "Reyting saytga yuborilmadi (%s), %d bayt, ketma-ket %d marta",
            reason, size, _failures,
        )


def _recovered() -> None:
    """Aloqa tiklandi."""
    global _failures
    if _failures:
        log.info("Reyting yana saytga yetib bordi (%d marta uzilgandan keyin)", _failures)
    _failures = 0


async def send(payload: dict) -> bool:
    """Reytingni saytga yuboradi. Xato ko'tarmaydi — `False` qaytaradi.

    Faqat reyting halqasi chaqiradi, ya'ni bir vaqtning o'zida ikkita
    yuborish bo'lmaydi. Shu sababli qulf ham, navbat ham kerak emas.

    Bo'sh joy tejash uchun JSON zich yoziladi (probelsiz). Diskdagi
    fayl esa odam o'qishi uchun kengroq yoziladi — u yerda hajm muhim
    emas, bu yerda esa so'rov hajmiga cheklov bor.
    """
    _announce()
    if not enabled():
        return False

    # `json.dumps` ham xato berishi mumkin (masalan payloadga JSON ga
    # aylanmaydigan qiymat tushib qolsa). Funksiya "hech qachon xato
    # ko'tarmaydi" deb va'da bergani uchun bu ham `try` ichida bo'lishi
    # shart: aks holda va'da faqat tarmoq xatolariga tegishli bo'lib
    # qolardi, chaqiruvchi esa unga to'liq ishonib turibdi.
    try:
        body = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    except (TypeError, ValueError) as exc:
        _failed(f"JSON yozib bo'lmadi: {exc}", 0)
        return False

    headers = {
        "content-type": "application/json; charset=utf-8",
        "x-leaderboard-key": config.WEBSITE_PUSH_KEY,
    }

    # Ulanish xatosiga BIR marta qayta uriniladi. Sabab: uzoq turgan
    # ulanish narigi tomondan jimgina yopilgan bo'lishi mumkin, va
    # birinchi so'rov shundagina xato beradi. Ikkinchi urinish yangi
    # ulanish ochadi va odatda o'tib ketadi. Ko'proq urinishning
    # keragi yo'q — bir daqiqadan keyin baribir qaytamiz.
    for attempt in (1, 2):
        try:
            session = _session_now()
            async with session.post(config.WEBSITE_PUSH_URL, data=body, headers=headers) as resp:
                if 200 <= resp.status < 300:
                    _recovered()
                    return True
                # Mazmun jurnalga yozilmaydi: sayt xato sahifasi butun
                # HTML sahifa bo'lishi mumkin. Raqamning o'zi yetarli:
                # 401 — kalit noto'g'ri, 413 — so'rov juda katta
                # (nginx cheklovi), 5xx — saytdagi nosozlik.
                _failed(f"javob {resp.status}", len(body))
                return False
        except aiohttp.ClientConnectionError as exc:
            if attempt == 1:
                continue
            _failed(f"ulanmadi: {exc}", len(body))
            return False
        except asyncio.TimeoutError:
            _failed(f"{TIMEOUT_SECONDS} soniyada javob bermadi", len(body))
            return False
        except Exception as exc:  # noqa: BLE001 — halqa to'xtamasligi shart
            # Bu yerga tushish kutilmagan hol. Baribir ushlaymiz:
            # kutilmagan xato reyting halqasini o'ldirmasligi kerak.
            _failed(f"kutilmagan xato: {exc!r}", len(body))
            return False
    return False


async def close() -> None:
    """Ulanishni yopadi. Bot to'xtaganda chaqiriladi.

    Yopilmasa, aiohttp chiqishda "Unclosed client session" deb
    ogohlantiradi va oxirgi so'rov yarim yo'lda uzilib qolishi mumkin.
    """
    global _session
    if _session is not None and not _session.closed:
        await _session.close()
    _session = None
