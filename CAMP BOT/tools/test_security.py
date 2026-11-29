"""Xavfsizlik yuzasini tekshiruvchi testlar. Telegram'ga ULANMAYDI.

    python tools/test_security.py

Nima uchun bu fayl bor
----------------------
Botning avtomatik to'siqlari ataylab NOLGA tushirildi. Telefon raqami
so'ralmaydi, matematik captcha yo'q, urinishlar cheklanmaydi, blok yo'q,
va ball berish uchun HECH KIM KUTMAYDI. Kanallarga obuna qoldi — u
xavfsizlik to'sig'i emas, tanlovning o'z qoidasi.

Himoya endi TO'SIQ emas, KUZATUV: sweeper har bir tasdiqlangan taklifni
tanlov oxirigacha qayta-qayta tekshiradi va o'chirilgan yoki obunadan
chiqqan hisob uchun ballni qaytarib oladi.

Bunday o'zgarishlarning xavfi shundaki, ular JIM qaytib keladi: kimdir
`HOLD_EXTENDED_SECONDS` ni tiklaydi, kimdir captcha'ni qaytaradi va hech
qanday xato chiqmaydi — shunchaki odamlar yana kuta boshlaydi. Shuning
uchun bu yerdagi tekshiruvlar ikki xil:

  • XULQ testlari — haqiqiy baza ustida haqiqiy oqim yurgiziladi
    (`_finish`, `settle_now`, `clear_hold`) va natija o'lchanadi.
  • MANBA testlari — kod ichida olib tashlangan tushunchalar QAYTIB
    KELMAGANINI tekshiradi (`PHONE_`, `CAPTCHA_`, `cap:`, lockout).

VAQTINCHALIK bazada ishlaydi (tizimning temp papkasida), `data/` ga
umuman tegmaydi. Telegram chaqiruvlari o'rniga soxta funksiyalar
qo'yiladi; `FakeBot` esa har qanday haqiqiy chaqiruvda xato ko'taradi,
ya'ni test tarmoqqa chiqib ketolmaydi.
"""
from __future__ import annotations

import asyncio
import inspect
import io
import os
import re
import shutil
import sys
import tempfile
import time
import textwrap
import tokenize
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SELF = Path(__file__).resolve()
sys.path.insert(0, str(ROOT))

# config import qilinishidan OLDIN — shunda baza vaqtinchalik papkada
# yaratiladi va `data/camp.db` ga hech qanday yo'l qolmaydi.
TMPDIR = Path(tempfile.mkdtemp(prefix="ucraft-sectest-"))
os.environ["DB_PATH"] = str(TMPDIR / "sectest.db")

import config  # noqa: E402
import keyboards as kb  # noqa: E402
import notify  # noqa: E402
import texts  # noqa: E402
from antifraud import probes, scoring, sweeper, velocity  # noqa: E402
from db import core, referrals, users  # noqa: E402
from handlers import onboarding, screens  # noqa: E402

config.enable_utf8_console()

PASS: list[str] = []
FAIL: list[str] = []


def check(name: str, ok: bool, why: str, detail: str = "") -> None:
    (PASS if ok else FAIL).append(name)
    print(f"{'OK  ' if ok else 'XATO'} {name}")
    print(f"      nega: {why}")
    if detail:
        print(f"      {detail}")
    print()


# ======================================================================
#  Soxta Telegram
# ======================================================================
class FakeBot:
    """Telegram YO'Q.

    Har qanday haqiqiy chaqiruv xato ko'taradi — ya'ni agar test
    tasodifan tarmoqqa chiqmoqchi bo'lsa, jim o'tib ketmaydi.
    """

    def __getattr__(self, item):
        raise AssertionError(f"Test Telegram'ga murojaat qildi: bot.{item}")


BOT = FakeBot()

SENT: list[tuple[int, str]] = []      # (kimga, matn)
SUBSCRIBED: set[int] = set()          # kanallarga a'zo deb hisoblanadiganlar
LIVE_ACCOUNTS: set[int] = set()       # hisobi tirik deb hisoblanadiganlar


async def fake_send(bot, user_id, text, markup=None, *, silent=False, _attempt=1):
    SENT.append((user_id, text))
    return True


async def fake_liveness(bot, user_id):
    state = probes.ALIVE if user_id in LIVE_ACCOUNTS else probes.DEACTIVATED
    return probes.LiveResult(state=state)


async def fake_subscription(bot, user_id):
    if user_id in SUBSCRIBED:
        return probes.SubResult(ok=True)
    return probes.SubResult(ok=False, missing=list(config.CHANNELS))


async def fake_refresh_photo(bot, user_id):
    return None


notify.send = fake_send
probes.probe_liveness = fake_liveness
probes.probe_subscription = fake_subscription
scoring.refresh_photo = fake_refresh_photo

# Ekranlar. `advance()` Telegram'ga yozish o'rniga shu ro'yxatga tushadi —
# shunda "odam aynan NIMANI ko'rdi" degan savolga test javob bera oladi.
SCREENS: list[tuple[str, object]] = []


async def fake_show(event, text, markup) -> None:
    SCREENS.append((text, markup))


screens.show = fake_show

# Tanlov ochiq deb hisoblanadi. Aks holda bu fayl tanlov tugagan kundan
# boshlab o'z-o'zidan yiqilardi: `_attach_referral` yopiq tanlovda taklif
# qatorini umuman yaratmaydi va A4 hech qachon o'tmasdi.
config.contest_is_open = lambda ts=None: True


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


class FakeMessage:
    """`_attach_referral` javob beradigan xabar o'rnini bosadi."""

    def __init__(self, uid: int, name: str):
        self.from_user = FakeUser(uid, name, name.lower())
        self.replies: list[str] = []

    async def answer(self, text, *args, **kwargs):
        self.replies.append(text)
        return None


async def points(uid: int) -> int:
    row = await users.get(uid)
    return int(row["points_confirmed"]) if row else 0


async def make_user(uid: int, name: str, *, subscribed: bool = True) -> None:
    """Onboardingdan o'tgan, hisobi tirik foydalanuvchi.

    `set_captcha_passed` nomi captcha davridan qolgan va USTUN ham
    shunday nomlanadi; endi u "birinchi ekrandan o'tdi" degan bayroqni
    qo'yadi. Izohi `db/users.py` da.
    """
    await users.ensure(FakeUser(uid, name, name.lower()))
    await users.set_captcha_passed(uid)
    LIVE_ACCOUNTS.add(uid)
    if subscribed:
        SUBSCRIBED.add(uid)
        await users.set_subscription(uid, True, [])


async def fraud_kinds(uid: int) -> list[str]:
    rows = await core.fetchall(
        "SELECT kind FROM fraud_events WHERE user_id=? OR related_id=?", (uid, uid)
    )
    return [r["kind"] for r in rows]


# ======================================================================
#  Manba tahlili
# ======================================================================
def source_files() -> list[Path]:
    return [p for p in sorted(ROOT.rglob("*.py"))
            if "__pycache__" not in p.parts and p.resolve() != SELF]


def tokens_of(path: Path):
    src = path.read_text(encoding="utf-8")
    try:
        yield from tokenize.generate_tokens(io.StringIO(src).readline)
    except (tokenize.TokenError, IndentationError, SyntaxError) as exc:
        raise AssertionError(f"{path} tahlil qilinmadi: {exc}") from exc


CODE_TOKENS = {tokenize.NAME, tokenize.NUMBER, tokenize.OP}


def code_names(src: str) -> list[str]:
    """Manba bo'lagidagi identifikatorlar — izoh va satrlarsiz.

    Izohda uchragan nom hech narsa QILMAYDI. Aksincha, olib tashlangan
    to'siqni tushuntiruvchi izoh foydali; uni oddiy `in` tekshiruvi bilan
    ta'qiqlash izoh yozganni jazolash bo'lardi.
    """
    src = textwrap.dedent(src)
    return [t.string for t in tokenize.generate_tokens(io.StringIO(src).readline)
            if t.type == tokenize.NAME]


# ======================================================================
async def main() -> None:
    print(f"\nTekshiruv bazasi: {config.DB_PATH}")
    print("Telegram: ULANMAYDI (soxta funksiyalar)\n")
    print("=" * 70)
    print("  A. CAPTCHA — BUTUNLAY OLIB TASHLANDI")
    print("=" * 70 + "\n")

    await core.init()

    # ---------------------------------------------------------------- A1
    leftovers = []
    if (ROOT / "antifraud" / "captcha.py").exists():
        leftovers.append("antifraud/captcha.py")
    leftovers += [f"kb.{n}" for n in ("captcha",) if hasattr(kb, n)]
    leftovers += [f"onboarding.{n}" for n in
                  ("on_captcha", "_send_captcha", "_log_attempt")
                  if hasattr(onboarding, n)]
    leftovers += [f"users.{n}" for n in
                  ("log_captcha", "bump_captcha_attempts", "lock_captcha")
                  if hasattr(users, n)]
    check("A1. Modul, tugma va handlerlar yo'q",
          not leftovers,
          "Captcha butunlay olib tashlandi. `antifraud/captcha.py` o'chirildi, "
          "`kb.captcha` klaviaturasi, `on_captcha` handleri va urinishlarni "
          "yozadigan `users.log_captcha` ham qolmadi — ya'ni botda savol "
          "berish uchun yo'lning o'zi yo'q.",
          f"topilgan qoldiqlar: {leftovers or 'yoq'}")

    # ---------------------------------------------------------------- A2
    consts = []
    consts += [f"texts.{n}" for n in dir(texts) if "CAPTCHA" in n.upper()]
    consts += [f"config.{n}" for n in dir(config) if "CAPTCHA" in n.upper()]
    consts += [f"scoring.{n}" for n in dir(scoring) if "CAPTCHA" in n.upper()]
    cap_prefix: list[str] = []
    for path in source_files():
        rel = path.relative_to(ROOT).as_posix()
        for tok in tokens_of(path):
            if tok.type == tokenize.STRING and re.search(r"\bcap:", tok.string):
                cap_prefix.append(f"{rel}:{tok.start[0]}")
    check("A2. Matn, sozlama, ball vazni va `cap:` tugma prefiksi yo'q",
          not consts and not cap_prefix,
          "Handler o'chirilgani yetmaydi: `cap:` prefiksli tugma biror "
          "klaviaturada qolib ketsa, uni bosgan odam javobsiz aylanadigan "
          "tugma oladi. `CAPTCHA_MIN_MS` va `W_CAPTCHA_*` esa chegarani "
          "jimgina qaytarish uchun tayyor qism bo'lardi.",
          f"konstantalar: {consts or 'yoq'}; cap: prefiksi: "
          f"{cap_prefix or 'yoq'}")

    # ---------------------------------------------------------------- A3
    # Ruxsat etilgan yagona guruh — BAZA USTUNLARI va ular nomidagi
    # konstantalar. Ustunlarni qayta nomlash jonli bazada ko'chirishni
    # talab qiladi, foydasi esa yo'q; ma'nosi izohlarda yozib qo'yilgan.
    DB_NAMES = ("set_captcha_passed", "captcha_locked_until",
                "captcha_passed", "captcha_ms", "STAGE_CAPTCHA")
    name_hits: list[str] = []
    for path in source_files():
        rel = path.relative_to(ROOT).as_posix()
        for tok in tokens_of(path):
            # FAQAT identifikatorlar. Izoh va hujjat satrlarida "captcha"
            # so'zi ATAYLAB turibdi — ular nima uchun olib tashlanganini
            # tushuntiradi va ularni ta'qiqlash izoh yozganni jazolash
            # bo'lardi (`code_names` bilan bir xil mantiq).
            if tok.type != tokenize.NAME:
                continue
            text = tok.string
            for allowed in DB_NAMES:
                text = text.replace(allowed, "")
            if re.search(r"captcha", text, re.I):
                name_hits.append(f"{rel}:{tok.start[0]} -> {tok.string}")
    check("A3. Kodda `captcha` nomi faqat baza ustuni sifatida qoldi",
          not name_hits,
          "Butun daraxt token-token ko'rildi. Ruxsat — faqat "
          f"{', '.join(DB_NAMES)}: bular jonli bazadagi ustunlar va "
          "`referrals.stage` ustunida CHECK cheklovi bor, ya'ni o'chirish "
          "migratsiya talab qilardi.",
          f"boshqa nomlar: {name_hits or 'yoq'}")

    # ---------------------------------------------------------------- A4
    N1, N2 = 9_000_000_101, 9_000_000_102
    await make_user(N1, "Nodira")
    code = await referrals.get_or_create_code(N1)

    # N2 — endi kelgan odam: hisobi tirik, lekin kanallarga obuna EMAS.
    await users.ensure(FakeUser(N2, "Nilufar", "nilufar"))
    LIVE_ACCOUNTS.add(N2)
    msg = FakeMessage(N2, "Nilufar")
    await onboarding._attach_referral(msg, code, N2, await users.get(N2),
                                      True, BOT)
    SCREENS.clear()
    await onboarding.advance(BOT, msg, N2)
    row_n2 = await users.get(N2)
    ref_n = await referrals.by_invitee(N2)
    first_text, first_kb = SCREENS[0] if SCREENS else ("", None)
    check("A4. Yangi kelgan odam TO'G'RIDAN-TO'G'RI obuna ekraniga tushadi",
          len(SCREENS) == 1
          and first_text.startswith(texts.WELCOME)
          and texts.SUBSCRIBE in first_text
          and "cap:" not in str(first_kb)
          and row_n2["captcha_passed"] == 1
          and ref_n is not None and ref_n["status"] == "pending",
          "Odam botni ochgach BIRINCHI ko'radigan narsa — salomlashish va "
          "kanallar ro'yxati, oraliqda hech qanday savol yo'q. "
          "`captcha_passed` bayrog'i esa o'z-o'zidan qo'yiladi: u endi "
          "\"birinchi ekrandan o'tdi\" degani va `_attach_referral` aynan "
          "shu bayroq orqali yangi kelganni eskisidan ajratadi.",
          f"ekranlar: {len(SCREENS)}, salomlashish bor: "
          f"{first_text.startswith(texts.WELCOME)}, bayroq: "
          f"{row_n2['captcha_passed']}, taklif: "
          f"{ref_n['status'] if ref_n else 'YOQ'}")

    # ---------------------------------------------------------------- A5
    SUBSCRIBED.add(N2)
    SCREENS.clear()
    await onboarding.advance(BOT, msg, N2)
    ref_n2 = await referrals.get(int(ref_n["id"])) if ref_n else None
    second_text = SCREENS[0][0] if SCREENS else ""
    check("A5. Obuna bo'lgach ball DARROV beriladi, salomlashish takrorlanmaydi",
          ref_n2 is not None and ref_n2["status"] == "confirmed"
          and await points(N1) == 50
          and len(SCREENS) == 1 and texts.WELCOME not in second_text,
          "Captcha ketgach salomlashishni birinchi ekran aytadi. Agar u "
          "har safar qo'shilaversa, kanalga obuna bo'lib qaytgan odam "
          "\"xush kelibsiz\" ni ikkinchi marta o'qirdi. Ayni paytda bu "
          "butun yo'lning uchidan-uchiga tekshiruvi: obuna bo'lish "
          "taklifni DARROV tasdiqlashi kerak.",
          f"holat: {ref_n2['status'] if ref_n2 else 'YOQ'}, "
          f"Nodira bali: {await points(N1)}, salomlashish qaytdimi: "
          f"{texts.WELCOME in second_text}")

    print("=" * 70)
    print("  B. TELEFON — butunlay olib tashlangan")
    print("=" * 70 + "\n")

    # ---------------------------------------------------------------- B1
    phone_hits: list[str] = []
    telefon_in_code: list[str] = []
    for path in source_files():
        rel = path.relative_to(ROOT).as_posix()
        for tok in tokens_of(path):
            text = tok.string
            if tok.type in CODE_TOKENS and re.search(r"telefon", text, re.I):
                telefon_in_code.append(f"{rel}:{tok.start[0]}")
            if not re.search(r"phone", text, re.I):
                continue
            # Yagona ruxsat: `STAGE_PHONE = "phone"` — bu BAZADAGI eski
            # qatorlarning bosqich nomi. Uni o'chirish migratsiya talab
            # qiladi va hech qanday foyda bermaydi; yangi kod undan
            # foydalanmaydi.
            if rel == "db/referrals.py" and text in ("STAGE_PHONE", '"phone"'):
                continue
            phone_hits.append(f"{rel}:{tok.start[0]} -> {text[:40]}")
    check("B1. Kodda birorta 'phone' identifikatori yoki satri yo'q",
          not phone_hits and not telefon_in_code,
          "Butun daraxt token-token ko'rildi (izohlar ham, satrlar ham). "
          "Yagona ruxsat — `db/referrals.py` dagi STAGE_PHONE: u bazadagi "
          "ESKI qatorlarning bosqich nomi, yangi kod undan foydalanmaydi.",
          f"phone: {phone_hits or 'yoq'}; kodda telefon: "
          f"{telefon_in_code or 'yoq'}")

    # ---------------------------------------------------------------- B2
    module_gone = not (ROOT / "antifraud" / "phone.py").exists()
    kb_gone = not any(hasattr(kb, n) for n in
                      ("phone_request", "after_skip", "PHONE_WHY", "PHONE_SKIP",
                       "PHONE_START"))
    kb_src = (ROOT / "keyboards.py").read_text(encoding="utf-8")
    # DIQQAT: `InlineKeyboardButton` ichida "KeyboardButton" bor, shuning
    # uchun oddiy `in` tekshiruvi HAMMA VAQT rost chiqadi. So'z chegarasi shart.
    no_contact = not re.search(
        r"request_contact|KeyboardButton|ReplyKeyboardMarkup", kb_src)
    ob_gone = not any(hasattr(onboarding, n) for n in
                      ("cmd_phone", "on_contact", "on_typed_phone", "_ask_phone",
                       "on_phone_why", "on_phone_skip", "_skipped_phone"))
    check("B2. Modul, tugmalar va handlerlar ham yo'q",
          module_gone and kb_gone and no_contact and ob_gone,
          "`antifraud/phone.py` o'chirildi, `ReplyKeyboardMarkup` bilan "
          "raqam so'rash tugmasi olib tashlandi, `/phone` buyrug'i va "
          "kontakt handlerlari yo'q. Ya'ni bot raqamni so'rashi uchun "
          "yo'lning o'zi qolmagan.",
          f"modul: {module_gone}, klaviatura: {kb_gone}, "
          f"kontakt tugmasi: {no_contact}, handler: {ob_gone}")

    print("=" * 70)
    print("  C. KUTISH — hech kim kutmaydi")
    print("=" * 70 + "\n")

    # ---------------------------------------------------------------- C1
    check("C1. Ikkala kutish sozlamasi ham nol",
          config.HOLD_SECONDS == 0 and config.HOLD_EXTENDED_SECONDS == 0,
          "Oddiy taklif ham, 'shubhali' taklif ham kutmaydi. Ilgari "
          "birinchisi 24 soat, ikkinchisi 72 soat edi. Kutish firibgarni "
          "to'xtatmasdi (u shoshmaydi), lekin sinfdoshlariga havola tarqatgan "
          "o'quvchini uch kun balsiz qoldirardi.",
          f"HOLD_SECONDS={config.HOLD_SECONDS}, "
          f"HOLD_EXTENDED_SECONDS={config.HOLD_EXTENDED_SECONDS}")

    # ---------------------------------------------------------------- C2
    A, B = 9_200_000_001, 9_200_000_002
    await make_user(A, "Azamat")
    await make_user(B, "Bekzod")
    ref_b = await referrals.create(A, B, None)
    t0 = time.monotonic()
    await onboarding._finish(BOT, B)
    elapsed = time.monotonic() - t0
    row_b = await referrals.get(int(ref_b["id"]))
    check("C2. Oddiy taklif DARROV tasdiqlanadi",
          row_b["status"] == "confirmed" and await points(A) == 50 and elapsed < 5,
          "Bu butun oqimning asosiy tekshiruvi: `_finish` obunadan "
          "keyin chaqiriladi va u yerdan chiqqanda ball ALLAQACHON "
          "berilgan bo'lishi kerak — fon aylanmasining 60 soniyasini ham "
          "kutmasdan (`settle_now`).",
          f"holat: {row_b['status']}, A ning bali: {await points(A)}, "
          f"{elapsed * 1000:.0f} ms ichida")

    # ---------------------------------------------------------------- C3
    C, D = 9_200_000_003, 9_200_000_004
    await make_user(C, "Charos")
    await make_user(D, "Doston")
    # Ishonch bali eng past darajada: admin qo'lda 5 ball qo'ygan.
    await core.write(
        "UPDATE users SET trust_override=1, trust_score=5 WHERE user_id=?", (D,)
    )
    ref_d = await referrals.create(C, D, None)
    score_d = await scoring.compute(D)
    await onboarding._finish(BOT, D)
    row_d = await referrals.get(int(ref_d["id"]))
    marks = await fraud_kinds(D)
    check("C3. Ishonchi ENG PAST taklif ham tasdiqlanadi (faqat belgilanadi)",
          score_d.route == scoring.ROUTE_REJECT
          and row_d["status"] == "confirmed" and await points(C) == 50
          and "low_trust" in marks and "low_trust_settled" in marks,
          "Ishonch balli endi HECH NARSANI to'smaydi — u faqat jurnalga "
          "yoziladi va admin ekranida ko'rinadi. Ilgari past ball taklifni "
          "72 soatga qo'yardi yoki butunlay rad etardi. G'oliblar baribir "
          "shaxsan tasdiqlanadi, shuning uchun jim o'chirib yuborishdan "
          "ko'ra ko'rinib turgani yaxshi.",
          f"yo'nalish: {score_d.route} ({score_d.value} ball), "
          f"holat: {row_d['status']}, jurnal: {sorted(set(marks))}")

    # ---------------------------------------------------------------- C4
    E = 9_200_000_010
    await make_user(E, "Elyor")
    for i in range(6):
        guest = 9_200_000_020 + i
        await make_user(guest, f"Guvoh{i}")
        await referrals.create(E, guest, None)
    speed = await velocity.check(E)
    check("C4. Tezlik chegarasi ishlaydi, lekin HECH KIMNI kutdirmaydi",
          speed.level == velocity.LEVEL_BURST and speed.hold_seconds == 0,
          "Olti taklif bir soniyada — bu 'burst' deb belgilanadi va admin "
          "jurnaliga tushadi, chunki bu haqiqatan g'ayrioddiy. Lekin u "
          "kutish muddatini UZAYTIRMAYDI: TikTok'da post viral bo'lsa, "
          "bir soatda 50 ta do'st kelishi mumkin va bu sizning eng yaxshi "
          "ishtirokchingiz.",
          f"daraja: {speed.level}, soatiga {speed.per_hour}, "
          f"kutish: {speed.hold_seconds}s, ogohlantirish: {speed.notify}")

    # ---------------------------------------------------------------- C5
    settle_src = inspect.getsource(sweeper.tier_settle)
    finish_src = inspect.getsource(onboarding._finish)
    # Faqat KOD ko'riladi. Izohlarda bu nomlar ATAYLAB turibdi — ular
    # "bu nol, shuning uchun hech kim kutmaydi" deb tushuntiradi va ularni
    # ta'qiqlash izoh yozishni jazolash bo'lardi.
    settle_code = " ".join(code_names(settle_src))
    finish_code = " ".join(code_names(finish_src))
    no_review = ("ROUTE_REVIEW" not in settle_code
                 and "ROUTE_REVIEW" not in finish_code)
    no_extended = ("HOLD_EXTENDED_SECONDS" not in settle_code
                   and "HOLD_EXTENDED_SECONDS" not in finish_code)
    # Ishonch bali hisoblangandan keyin va tasdiqlashgacha bo'lgan bo'lakda
    # hech qanday bekor qilish yoki uzaytirish qolmasligi kerak.
    between = settle_src.split("compute_and_store(invitee_id)")[1]
    between = between.split("referrals.confirm")[0]
    no_trust_gate = "revoke" not in between and "extend_hold" not in between
    check("C5. Hisob-kitobda uzaytirish ham, ishonch uchun bekor qilish ham yo'q",
          no_review and no_extended and no_trust_gate,
          "Ilgari `tier_settle` ichida uchta to'siq turardi: raqam "
          "tasdiqlanmagani uchun bekor qilish, past ishonch uchun bekor "
          "qilish va 'admin ko'rsin' deb tanlov oxirigacha uzaytirish. "
          "Manba matnida ular qaytib kelmaganini tekshiramiz.",
          f"ROUTE_REVIEW yo'q: {no_review}, uzaytirish yo'q: {no_extended}, "
          f"ishonch to'sig'i yo'q: {no_trust_gate}")

    print("=" * 70)
    print("  D. OBUNA — bu qoida QOLDI (va u xavfsizlik emas)")
    print("=" * 70 + "\n")

    # ---------------------------------------------------------------- D1
    G, H = 9_300_000_001, 9_300_000_002
    await make_user(G, "Gulnora")
    await make_user(H, "Husan", subscribed=False)
    ref_h = await referrals.create(G, H, None)
    SENT.clear()
    await onboarding._finish(BOT, H)
    row_h = await referrals.get(int(ref_h["id"]))
    got_recheck = any(uid == H and text == texts.REF_SUSPENDED_INVITEE
                      for uid, text in SENT)
    check("D1. Kanaldan chiqib ketgan odam uchun ball BERILMAYDI",
          row_h["status"] == "pending" and await points(G) == 0
          and int(row_h["hold_until"]) > config.now() and got_recheck,
          "Obuna talabi ATAYLAB qoldirildi — u firibgarlikka qarshi to'siq "
          "emas, tanlovning o'z qoidasi. Uni olib tashlash 'havolani bos, "
          "50 ball ol, obunani bekor qil' degani bo'lardi va kampaniya "
          "umuman nima uchun borligini yo'q qilardi.",
          f"holat: {row_h['status']}, G ning bali: {await points(G)}, "
          f"eslatma yubordi: {got_recheck}")

    # ---------------------------------------------------------------- D2
    SUBSCRIBED.add(H)
    await users.set_subscription(H, True, [])
    SENT.clear()
    t0 = time.monotonic()
    await onboarding._settle_after_resubscribe(BOT, H)
    elapsed = time.monotonic() - t0
    row_h2 = await referrals.get(int(ref_h["id"]))
    check("D2. Obunani tiklagan zahoti ball DARROV beriladi",
          row_h2["status"] == "confirmed" and await points(G) == 50 and elapsed < 5,
          "Sweeper obunadan chiqqan qatorni 24 soatga suradi "
          "(`SUSPEND_GRACE_SECONDS`) — bu ball OLIB QO'YISHNI kechiktirish, "
          "ya'ni odamning foydasiga. Lekin u qaytib obuna bo'lgach o'sha bir "
          "kunni kutishi mantiqsiz: `clear_hold()` muddatni nolga tushiradi "
          "va `settle_now` darrov hal qiladi.",
          f"holat: {row_h2['status']}, G ning bali: {await points(G)}, "
          f"{elapsed * 1000:.0f} ms ichida")

    # ---------------------------------------------------------------- D3
    I, J = 9_300_000_011, 9_300_000_012
    await make_user(I, "Iroda")
    await make_user(J, "Jasur", subscribed=False)
    ref_j = await referrals.create(I, J, None)
    await referrals.enter_escrow(int(ref_j["id"]), 0)
    await referrals.extend_hold(int(ref_j["id"]),
                                config.now() + config.SUSPEND_GRACE_SECONDS, "test")
    before = await referrals.get(int(ref_j["id"]))
    await referrals.clear_hold(int(ref_j["id"]), "qayta obuna bo'ldi")
    after = await referrals.get(int(ref_j["id"]))
    due_ids = {int(r["id"]) for r in await referrals.due_for_settlement(200)}
    check("D3. `clear_hold` muddatni tushiradi, lekin NULL qilmaydi",
          after["hold_until"] is not None
          and int(after["hold_until"]) <= config.now()
          and int(before["hold_until"]) > config.now()
          and int(after["id"]) in due_ids,
          "Bu jim tuzoq: `due_for_settlement` `hold_until IS NOT NULL` deb "
          "talab qiladi. Muddatni NULL qilib qo'yilsa qator tekshiruvchiga "
          "umuman ko'rinmay qolardi va ball HECH QACHON berilmasdi — "
          "hech qanday xato xabari ham chiqmasdi.",
          f"oldin: +{int(before['hold_until']) - config.now()}s, "
          f"keyin: {'NULL' if after['hold_until'] is None else str(int(after['hold_until']) - config.now()) + 's'}, "
          f"hisob-kitob navbatida: {int(after['id']) in due_ids}")

    print("=" * 70)
    print("  E. YON TA'SIRLAR")
    print("=" * 70 + "\n")

    # ---------------------------------------------------------------- E1
    K, L = 9_400_000_001, 9_400_000_002
    await make_user(K, "Kamola")           # botdan allaqachon foydalanadi
    await make_user(L, "Lola")             # bu ham
    code_k = await referrals.get_or_create_code(K)
    msg_l = FakeMessage(L, "Lola")
    await onboarding._attach_referral(msg_l, code_k, L, await users.get(L),
                                      False, BOT)
    ref_l = await referrals.by_invitee(L)
    check("E1. Mavjud foydalanuvchi havola bossa, taklif YOZILMAYDI",
          ref_l is None and msg_l.replies == [texts.ALREADY_REFERRED],
          "Captcha ketgach `captcha_passed` bayrog'ining yagona vazifasi "
          "shu qoldi: botdan ALLAQACHON foydalanayotgan odamni yangi "
          "kelganidan ajratish. Bo'lmasa mavjud foydalanuvchilarni o'z "
          "havolangizga yuborib ball yig'sa bo'lardi — obuna ham, tiriklik "
          "ham tekshiruvdan o'tardi, chunki ular haqiqiy odamlar.",
          f"taklif qatori: {'YOQ' if ref_l is None else 'YARATILDI'}, "
          f"javob: {msg_l.replies}")

    # ---------------------------------------------------------------- E2
    src_start = inspect.getsource(onboarding._start)
    i_attach = src_start.find("_attach_referral(")
    i_advance = src_start.find("advance(bot")
    order_ok = i_attach != -1 and i_advance != -1 and i_attach < i_advance
    check("E2. `_start` avval taklifni bog'laydi, keyin `advance()` ni chaqiradi",
          order_ok,
          "Bu tartib endi MAJBURIY. `advance()` `captcha_passed` bayrog'ini "
          "qo'yadi, `_attach_referral` esa aynan o'sha bayroqni o'qib "
          "\"bu odam yangimi?\" deb qaraydi. Ikkalasining o'rni almashsa, "
          "har bir yangi kelgan odam allaqachon belgilangan bo'lib "
          "ko'rinardi va BIRORTA taklif qatori yaratilmasdi — hech qanday "
          "xato xabari ham chiqmasdan, tanlov shunchaki ishlamay qolardi.",
          f"_attach_referral: {i_attach}-belgi, advance: {i_advance}-belgi")

    # ---------------------------------------------------------------- E3
    check("E3. Baza butun", await core.integrity_ok(),
          "Yuqoridagi barcha yozuvlardan keyin PRAGMA integrity_check.")

    await core.close()

    print("-" * 70)
    print(f"  o'tdi: {len(PASS)}     yiqildi: {len(FAIL)}")
    if FAIL:
        print()
        for name in FAIL:
            print(f"     - {name}")
        print()
        raise SystemExit(1)
    print()
    print("  Avtomatik to'siq QOLMADI: captcha yo'q, telefon yo'q, kutish")
    print("  yo'q, blok yo'q. Kanallarga obuna qoldi: u xavfsizlik emas,")
    print("  tanlov qoidasi (aks holda 'bosdim - 50 ball - obunani bekor")
    print("  qildim'). Firibgarlikni sweeper tanlov oxirigacha kuzatadi.")
    print()


async def _run() -> None:
    """`main()` yiqilsa ham bazani yopadi.

    aiosqlite ulanishni alohida oqimda tutadi va u oqim daemon EMAS.
    Ulanish yopilmasa, xato ko'tarilgandan keyin ham jarayon chiqmaydi —
    test yiqilgani ko'rinmay, shunchaki muzlab qolgandek tuyuladi.
    """
    try:
        await main()
    finally:
        try:
            await core.close()
        except Exception:
            pass


if __name__ == "__main__":
    try:
        asyncio.run(_run())
    finally:
        shutil.rmtree(TMPDIR, ignore_errors=True)
