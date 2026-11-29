"""Barcha sozlamalar. Qiymatlar .env faylidan o'qiladi."""
from __future__ import annotations

import os
import sys
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / ".env")

# O'zbekiston vaqti. DST yo'q, shuning uchun qat'iy +5 — tzdata paketi kerak emas.
TZ = timezone(timedelta(hours=5))


def enable_utf8_console() -> None:
    """Windows konsolida emoji va o'zbekcha harflarni chiqarish.

    Windows'da `sys.stdout` sukut bo'yicha cp1252 bo'ladi va birinchi
    emoji chiqarishda butun dastur `UnicodeEncodeError` bilan yiqiladi.
    Bu yerda uni UTF-8 ga o'tkazamiz; chiqara olmagan belgi o'rniga
    `?` qo'yiladi — dastur to'xtamaydi.
    """
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8", errors="replace")
        except (AttributeError, ValueError, OSError):
            pass  # qayta yo'naltirilgan oqim — muammo emas


class ConfigError(RuntimeError):
    """.env noto'g'ri to'ldirilgan."""


def _req(key: str) -> str:
    value = (os.getenv(key) or "").strip()
    if not value:
        raise ConfigError(f".env faylida {key} to'ldirilmagan.")
    return value


def _opt(key: str, default: str = "") -> str:
    return (os.getenv(key) or default).strip()


def _flag(key: str, default: bool) -> bool:
    raw = _opt(key).lower()
    if not raw:
        return default
    return raw in ("1", "true", "yes", "ha", "on")


def _ts(key: str) -> int:
    """'YYYY-MM-DD HH:MM:SS' (Toshkent vaqti) -> unix epoch."""
    raw = _req(key)
    try:
        naive = datetime.strptime(raw, "%Y-%m-%d %H:%M:%S")
    except ValueError as exc:
        raise ConfigError(f"{key} formati noto'g'ri: {raw!r}. Kerak: YYYY-MM-DD HH:MM:SS") from exc
    return int(naive.replace(tzinfo=TZ).timestamp())


@dataclass(frozen=True)
class Channel:
    check_id: str | int   # @username yoki -100... raqami
    label: str            # foydalanuvchiga ko'rinadigan nom
    url: str              # qo'shilish havolasi
    key: str              # ichki kalit (JSON'da saqlanadi)


def _load_channels() -> list[Channel]:
    channels: list[Channel] = []
    for i in range(1, 11):
        raw = _opt(f"CHANNEL_{i}")
        if not raw:
            continue
        parts = [p.strip() for p in raw.split("|")]
        if len(parts) != 3:
            raise ConfigError(
                f"CHANNEL_{i} formati noto'g'ri.\n"
                f"Kerak:  CHANNEL_{i}=@kanal|Ko'rinadigan nom|https://t.me/kanal"
            )
        check_id, label, url = parts
        # -100... ko'rinishidagi yopiq kanal ID'sini int ga aylantiramiz
        ident: str | int = int(check_id) if check_id.lstrip("-").isdigit() else check_id
        channels.append(Channel(check_id=ident, label=label, url=url, key=str(check_id)))
    if not channels:
        raise ConfigError(".env faylida birorta CHANNEL_1..N ko'rsatilmagan.")
    return channels


def _load_admin_ids() -> set[int]:
    raw = _opt("ADMIN_IDS")
    ids: set[int] = set()
    for chunk in raw.replace(";", ",").split(","):
        chunk = chunk.strip()
        if not chunk:
            continue
        if not chunk.lstrip("-").isdigit():
            raise ConfigError(f"ADMIN_IDS ichida raqam bo'lmagan qiymat: {chunk!r}")
        ids.add(int(chunk))
    return ids


# ===================== ASOSIY =====================
BOT_TOKEN = _req("BOT_TOKEN")
BOT_USERNAME = _req("BOT_USERNAME").lstrip("@")
CHANNELS = _load_channels()
ADMIN_IDS = _load_admin_ids()
WEBSITE_URL = _opt("WEBSITE_URL")
SUPPORT_CONTACT = _opt("SUPPORT_CONTACT", "@admin")

# Reytingni saytga yuborish. Bot saytga O'ZI murojaat qiladi — saytda
# ochiq port ham, bazaga yo'l ham yo'q. Ikkalasi ham bo'sh bo'lsa bot
# hech narsa yubormaydi va odatdagidek ishlayveradi: sayt yo'q bo'lsa
# ham tanlov to'xtamasligi kerak.
WEBSITE_PUSH_URL = _opt("WEBSITE_PUSH_URL")
# Umumiy maxfiy so'z. Sayt shu so'zsiz kelgan so'rovni qabul qilmaydi —
# aks holda istalgan odam saytga soxta reyting yuborib qo'yardi.
WEBSITE_PUSH_KEY = _opt("WEBSITE_PUSH_KEY")

# Bot kanallarda admin bo'lmasa ishga tushmaydi. Sababi: adminliksiz
# `getChatMember` xato beradi va HAR BIR foydalanuvchiga "kanalga obuna
# bo'ling" deyiladi — hatto allaqachon obuna bo'lganlarga ham. Bot jim
# turib buziladi, buni sezish uchun bir necha soat ketadi.
# Faqat ataylab (masalan, kanalsiz sinov uchun) `false` qilinadi.
STRICT_STARTUP = _flag("STRICT_STARTUP", True)

DB_PATH = BASE_DIR / _opt("DB_PATH", "data/camp.db")
LEADERBOARD_JSON = BASE_DIR / _opt("LEADERBOARD_JSON", "data/leaderboard.json")
PROMO_PHOTO = BASE_DIR / _opt("PROMO_PHOTO", "promo photo.jpg")
LEGACY_DB = Path(r"C:\Users\hp\Desktop\RISE UP4\users.db")  # faqat kalibrlash uchun, o'qish rejimida

# ===================== TANLOV =====================
CONTEST_END = _ts("CONTEST_END")
SETTLEMENT_AT = _ts("SETTLEMENT_AT")
POINTS_PER_REFERRAL = 50
PRIZE_PLACES = 8
LEADERBOARD_SIZE = 100      # leaderboard.json ichida nechta o'rin
INBOT_LEADERBOARD_SIZE = 20  # sayt bo'lmasa bot ichida nechta o'rin

# Saytga yuboriladigan "kod -> o'rin" jadvalining chegarasi. Bu jadval
# ro'yxatdan farq qiladi: ro'yxatda 100 ta nom ko'rinadi, jadvalda esa
# HAR BIR ishtirokchi bor, chunki odam o'z tugmasini bosganda saytda
# "sizning o'rningiz" yozilishi kerak — u 1-o'rinda ham, 400-o'rinda ham
# bo'lishi mumkin.
#
# Chegara bejiz emas: butun jadval bitta so'rovda yuboriladi va nginx
# so'rov hajmini cheklaydi. Ishtirokchilar shundan ko'payib ketsa,
# eng pastdagilar jadvalga tushmay qoladi — sayt ularga "hali reytingda
# yo'qsiz" deb ko'rsatadi, xato bermaydi.
STANDINGS_SIZE = 5000

# ===================== ESCROW =====================
# Oddiy taklif uchun kutish YO'Q. Ilgari bu yerda 24 soat turardi.
#
# Olib tashlangani — KUTISH, tekshiruv emas. Bu ikki xil narsa va ularni
# adashtirmaslik kerak: taklif avvalgidek to'liq ko'rikdan o'tadi (blok,
# hisob tirikligi, uchala kanalga obuna) va faqat
# shundan keyin ball beriladi. O'zgargani — natijani kutib turish muddati.
#
# Himoya kechiktirishga tayanmaydi, uzluksiz kuzatuvga tayanadi: fon
# tekshiruvchisi tasdiqlangan takliflarni tanlov oxirigacha qayta-qayta
# ko'radi va soxta yoki obunadan chiqib ketgan hisob uchun ballni
# qaytarib oladi. Ya'ni ballni "olib qo'yish" imkoni yo'qolgani yo'q,
# u shunchaki ballni berishdan OLDIN emas, KEYIN ishlaydi.
#
# Kutishni qaytarish kerak bo'lsa — FAQAT shu qatorni o'zgartiring:
# `HOLD_SECONDS = 24 * 3600`. Boshqa hech qayerga tegish shart emas,
# velocity.py ham, onboarding.py ham aynan shu qiymatni o'qiydi.
HOLD_SECONDS = 0                    # oddiy taklif — kutmaydi
HOLD_EXTENDED_SECONDS = 0           # SHUBHALI TAKLIF HAM KUTMAYDI — pastdagi izoh
SUSPEND_GRACE_SECONDS = 24 * 3600   # obunani tiklash uchun beriladigan vaqt (butunlay boshqa narsa)

# Nega HOLD_EXTENDED_SECONDS = 0
# -----------------------------
# Ilgari "shubhali" deb topilgan taklif 72 soat kutardi: ishonch bali past
# bo'lsa yoki bir soatda juda ko'p do'st qo'shilsa. Ikkala sabab ham olib
# tashlandi, shuning uchun bu qiymat ham nolga tushdi.
#
# Kutish halol ishtirokchini jazolardi: sinfdoshlariga bir darsda havola
# tarqatgan o'quvchi "juda tez" deb belgilanardi va uch kun balsiz yurardi.
# Firibgar esa kutishni bemalol o'tkazib yuboradi — u shoshmaydi.
#
# Himoya yo'qolgani yo'q, u KEYINGA ko'chdi: sweeper tasdiqlangan takliflarni
# tanlov oxirigacha qayta-qayta ko'radi va o'chirilgan yoki kanaldan chiqib
# ketgan hisob uchun ballni qaytarib oladi.

# ===================== ISHONCH BALLARI =====================
# DIQQAT: bu ballar endi HECH NARSANI TO'SMAYDI va HECH KIMNI KUTDIRMAYDI.
# Ular faqat admin ekranida ko'rsatiladi va jurnalga yoziladi. Yagona
# to'siq — kanallarga obuna.
#
# Qaytarish kerak bo'lsa: `onboarding._finish()` va `sweeper.tier_settle()`
# ichida `score.route` bo'yicha shoxlash tiklanadi.
TRUST_BASE = 50
TRUST_AUTO_CONFIRM = 70     # >= : "ishonchli" (faqat ko'rsatish uchun)
TRUST_EXTENDED_ESCROW = 45  # >= : "o'rtacha"
TRUST_ADMIN_REVIEW = 25     # >= : "past"
# < TRUST_ADMIN_REVIEW : "juda past" — ball baribir beriladi, faqat belgilanadi

# ===================== TEZLIK CHEGARASI =====================
# Bu chegaralar ham HECH NARSANI TO'SMAYDI. Ilgari ular takliflarni
# HOLD_EXTENDED_SECONDS ga qo'yardi, u endi 0. Qoldirilgan sababi —
# taklif qiluvchiga "vau, tez ketyapsiz" xabari va admin jurnali.
VELOCITY_HOUR = 8
VELOCITY_DAY = 30
VELOCITY_CAMPAIGN = 150
BURST_INTERARRIVAL_S = 15   # 3 ta taklif shu vaqt ichida = shubhali to'p

# ===================== ID TAHLILI =====================
DAY_SCALE_SEED = 3_000_000  # kuniga taxminan nechta yangi Telegram ID; keyin o'lchanadi
ADJACENT_DIVISOR = 200      # DAY_SCALE/200 ~ 7 daqiqa
NEAR_DIVISOR = 20           # DAY_SCALE/20  ~ 70 daqiqa
CLUSTER_MIN_N = 5           # shundan kam taklif tahlil qilinmaydi
CLUSTER_ADJ_RATIO = 0.30

# ===================== SWEEPER =====================
SWEEPER_RATE_INIT = 15.0
SWEEPER_RATE_MIN = 3.0
SWEEPER_RATE_MAX = 22.0
SWEEPER_CONCURRENCY = 8
LIVENESS_STRIKES = 2
LIVENESS_STRIKE_GAP_S = 6 * 3600
SWEEP_ABORT_DEAD_FRACTION = 0.05   # bir partiyada 5% dan ko'p "o'chirilgan" = Telegram nosozligi
SWEEP_BREAKER_MIN_SAMPLE = 20      # uzgich shundan kichik partiyada ishlamaydi
                                   # (3 tadan 1 tasi = 33%, lekin bu nosozlik emas)

TIER_SETTLE_EVERY = 60          # 1 daqiqa
TIER_LIVENESS_EVERY = 4 * 3600  # 4 soat
TIER_FULL_EVERY = 12 * 3600     # 12 soat
TIER_CLUSTER_EVERY = 2 * 3600   # 2 soat
LEADERBOARD_EVERY = 60          # 1 daqiqa

# ===================== HAVOLA KODLARI =====================
CODE_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"  # 0/O/1/I/L yo'q — chalkashmaydi
CODE_PREFIX = "UC"
CODE_LENGTH = 6


def now() -> int:
    """Hozirgi vaqt, unix epoch (sekund)."""
    return int(datetime.now(tz=timezone.utc).timestamp())


def fmt_dt(ts: int) -> str:
    """Epoch -> '25.08.2026 23:59' (Toshkent vaqti)."""
    return datetime.fromtimestamp(ts, TZ).strftime("%d.%m.%Y %H:%M")


def ref_link(code: str) -> str:
    return f"https://t.me/{BOT_USERNAME}?start={code}"


def leaderboard_url(code: str | None = None) -> str | None:
    """Saytdagi reyting sahifasi. WEBSITE_URL bo'sh bo'lsa — None.

    Kod berilsa manzilga `?me=<kod>` qo'shiladi. Sayt shu kod bo'yicha
    odamning O'Z o'rnini topib ko'rsatadi — bu foydalanuvchi tugmani
    bosganda "men qayerdaman?" degan savolga darrov javob beradi.

    Kod maxfiy emas: u har bir taklif havolasi ichida allaqachon ochiq
    turibdi. Shuning uchun uni manzilda yuborish yangi xavf tug'dirmaydi.

    Manzil qo'lda `?` qo'shish bilan yig'ilmaydi: WEBSITE_URL da o'zining
    so'rov qismi bo'lishi mumkin (masalan `?lang=uz`), va ikkinchi `?`
    havolani buzadi. `urlsplit` buni to'g'ri hal qiladi, `urlencode` esa
    kodni xavfsiz belgilarga o'tkazadi.

    None qaytishi xato emas — chaqiruvchi shunda bot ichidagi reytingga
    o'tadi. .env da WEBSITE_URL bo'lmasa ham bot to'liq ishlaydi.
    """
    if not WEBSITE_URL:
        return None
    if not code:
        return WEBSITE_URL
    parts = urlsplit(WEBSITE_URL)
    query = parse_qsl(parts.query, keep_blank_values=True)
    query.append(("me", code.strip().upper()))
    return urlunsplit(
        (parts.scheme, parts.netloc, parts.path, urlencode(query), parts.fragment)
    )


def contest_is_open(ts: int | None = None) -> bool:
    return (ts or now()) <= CONTEST_END


def days_left(ts: int | None = None) -> int:
    remaining = CONTEST_END - (ts or now())
    return max(0, (remaining + 86399) // 86400)


def selfcheck() -> None:
    """Ishga tushishdan oldin sozlamalarni tekshirish.

    Ikki xil muammo bor va ular bilan ikki xil muomala qilinadi.

    O'LIMGA OLIB KELADIGANLARI botni ishga tushirmaydi. Ilgari bu funksiya
    hammasini shunchaki ekranga chiqarardi — bot esa ishlayverardi. Eng
    xavflisi `SETTLEMENT_AT`: u noto'g'ri bo'lsa yakuniy hisob-kitob tanlov
    tugashidan OLDIN ishlab ketadi va natijalar buziladi.

    OGOHLANTIRISHLAR to'xtatmaydi. `ADMIN_IDS` ataylab shu ro'yxatda:
    uni to'ldirish uchun botga `/myid` yozish kerak, ya'ni bot ishlab
    turishi SHART. Uni o'limga olib keladigan qilsak, boshlang'ich
    sozlashning o'zi imkonsiz bo'lardi.
    """
    fatal: list[str] = []
    warn: list[str] = []

    if ":" not in BOT_TOKEN or len(BOT_TOKEN) < 30:
        fatal.append("BOT_TOKEN noto'g'ri ko'rinishda — .env ni tekshiring.")
    if SETTLEMENT_AT <= CONTEST_END:
        fatal.append(
            "SETTLEMENT_AT CONTEST_END dan keyin bo'lishi kerak.\n"
            "  Aks holda yakuniy hisob-kitob tanlov tugashidan oldin ishlaydi."
        )

    if not ADMIN_IDS:
        warn.append(
            "ADMIN_IDS bo'sh — admin panelga hech kim kira olmaydi.\n"
            "  Botga /myid yozing va chiqqan raqamni .env ga qo'ying."
        )
    if not PROMO_PHOTO.exists():
        warn.append(f"Promo rasm topilmadi: {PROMO_PHOTO}")

    if warn:
        print("\n⚠️  Diqqat:\n", file=sys.stderr)
        for p in warn:
            print(f"  • {p}", file=sys.stderr)
        print(file=sys.stderr)

    if fatal:
        print("\n⛔  Bot ishga tushmaydi — sozlamalarda jiddiy xato:\n",
              file=sys.stderr)
        for p in fatal:
            print(f"  • {p}", file=sys.stderr)
        print(file=sys.stderr)
        raise SystemExit(1)
