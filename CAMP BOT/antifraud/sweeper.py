"""Fon tekshiruvchisi — tizimning eng muhim qismi.

O'tgan yili soxta hisoblar sovrinlar taqsimlanganDAN KEYIN o'chib ketgan.
Bu fayl aynan shuni oldini oladi: har bir taklif tanlov davomida qayta-qayta
tekshiriladi, hisob o'chgan bo'lsa ball G'OLIBLAR ANIQLANISHIDAN OLDIN
qaytarib olinadi.

Bosqichlar:

    A  har 1 daqiqada   — kutish muddati tugagan takliflar tasdiqlanadi
    B  har 4 soatda     — hammaning hisobi tirikmi
    C  har 12 soatda    — tasdiqlangan takliflarni to'liq qayta tekshirish
    D  har 2 soatda     — ID guruhlari tahlili (faqat SQL, so'rovsiz)
    E  bir marta        — yakuniy hisob-kitob, 100% tekshiruv

Uchta himoya ataylab qo'yilgan, ular xatoni odamning foydasiga hal qiladi:

1. **Ikki marta o'lchov.** "Hisob o'chirilgan" degan javob bir marta kelsa
   hech narsa qilinmaydi. Kamida 6 soat oralab ikki marta kelishi shart.
2. **Avtomatik to'xtatgich.** Bir partiyada 5% dan ko'p hisob "o'chgan"
   chiqsa — bu hujum emas, Telegram nosozligi. Tekshiruv to'xtaydi va
   HECH NARSA o'zgarmaydi.
3. **Bloklash jazolanmaydi.** Botni bloklagan odam — oddiy holat, ball
   olinmaydi.
"""
from __future__ import annotations

import asyncio
import logging
import time
from dataclasses import dataclass, field

from aiogram import Bot

import config
import keyboards as kb
import notify
import texts
from db import core, ledger, referrals, stats, users

from . import ids, probes, scoring

log = logging.getLogger(__name__)

KV_KILL = "sweeper_off"
KV_LAST_B = "sweep_last_liveness"
KV_LAST_C = "sweep_last_full"
KV_LAST_D = "sweep_last_cluster"
KV_SETTLED = "final_settlement_done"

BATCH = 200


class SweepAborted(RuntimeError):
    """Himoya uzgichi ishladi — tekshiruv HECH NARSA o'zgartirmasdan to'xtadi."""


def _breaker_tripped(dead: int, scanned: int) -> bool:
    """Partiyadagi "o'chgan" ulushi haddan oshdimi?

    Kam namunada ishlamaydi: 3 ta qatordan 1 tasi o'chgan bo'lsa bu 33% —
    lekin bu Telegram nosozligi emas, oddiy holat. Shuning uchun uzgich
    faqat yetarlicha katta partiyada ma'noga ega.
    """
    return (
        scanned >= config.SWEEP_BREAKER_MIN_SAMPLE
        and dead / scanned > config.SWEEP_ABORT_DEAD_FRACTION
    )


async def _abort(bot: Bot, where: str, dead: int, scanned: int) -> None:
    log.error("HIMOYA UZGICHI (%s): %s/%s hisob o'chgan chiqdi — "
              "hech narsa o'zgartirilmadi", where, dead, scanned)
    await _alert_admins(
        bot,
        "\n".join((
            f"🛑 <b>Tekshiruv to'xtatildi — {where}</b>",
            f"Partiyadagi {scanned} ta hisobdan <b>{dead} tasi</b> o'chgan chiqdi.",
            "",
            "Bu Telegram nosozligiga o'xshaydi, shuning uchun <b>hech qanday ball "
            "qaytarib olinmadi</b>. Tekshiruv keyingi aylanmada qaytadan uriniladi.",
            "",
            "Agar bu holat bir necha soat davom etsa — menga xabar bering.",
        )),
    )
    raise SweepAborted(f"{where}: {dead}/{scanned}")


# ======================================================================
#  So'rov tezligini boshqarish (AIMD)
# ======================================================================
class RateLimiter:
    """Sekin oshadi, tez tushadi.

    429 javobi kelganda BUTUN tekshiruv to'xtaydi. Har bir ishchi alohida
    kutsa, qolgan 7 tasi so'rov yuboraverib ahvolni yomonlashtiradi.
    """

    def __init__(self) -> None:
        self.rate = config.SWEEPER_RATE_INIT
        self._tokens = self.rate
        self._last = time.monotonic()
        self._lock = asyncio.Lock()
        self._paused_until = 0.0
        self._clean_since = time.monotonic()

    async def acquire(self) -> None:
        while True:
            async with self._lock:
                now = time.monotonic()
                if now >= self._paused_until:
                    self._tokens = min(
                        self.rate, self._tokens + (now - self._last) * self.rate
                    )
                    self._last = now
                    if self._tokens >= 1:
                        self._tokens -= 1
                        self._maybe_speed_up(now)
                        return
                    wait = (1 - self._tokens) / self.rate
                else:
                    wait = self._paused_until - now
            await asyncio.sleep(min(wait, 5.0))

    def _maybe_speed_up(self, now: float) -> None:
        """Bir daqiqa xatosiz ishlasa — tezlikni biroz oshiramiz."""
        if now - self._clean_since >= 60 and self.rate < config.SWEEPER_RATE_MAX:
            self.rate = min(config.SWEEPER_RATE_MAX, self.rate + 0.5)
            self._clean_since = now
            log.debug("Tekshiruv tezligi: %.1f/s", self.rate)

    async def back_off(self, retry_after: float = 0.0) -> None:
        async with self._lock:
            self.rate = max(config.SWEEPER_RATE_MIN, self.rate * 0.5)
            now = time.monotonic()
            self._clean_since = now
            pause = max(retry_after + 1.0, 2.0)
            self._paused_until = now + pause
            # To'xtash tugagach PORTLASH bo'lmasligi uchun ikkalasi ham
            # shart. `_tokens = 0` — hisobni noldan boshlaymiz; `_last`
            # esa to'xtash tugaydigan paytga suriladi.
            #
            # Ilgari `_last` joyida qolardi va `acquire()` to'xtashdan
            # keyin "oxirgi hisobdan beri 30 soniya o'tibdi" deb ko'rardi:
            # chelak bir zumda to'lib, Telegram "sekinlashinglar" degandan
            # keyin darrov o'nlab so'rov ketardi. Ya'ni jazo aslida
            # kechiktirilgan portlashga aylanardi.
            self._tokens = 0.0
            self._last = self._paused_until
            log.warning("Telegram chegarasi: tezlik %.1f/s, %.0fs to'xtash",
                        self.rate, pause)


# ======================================================================
#  Bir taklifni tekshirish natijasi
# ======================================================================
@dataclass
class CheckResult:
    alive: bool = True
    dead: bool = False          # hisob o'chirilgan (ikki marta tasdiqlangan)
    blocked: bool = False       # botni bloklagan — bu qoidabuzarlik EMAS
    subscribed: bool = True
    reason: str | None = None
    unknown: bool = False       # tekshirib bo'lmadi — hech narsa o'zgartirilmaydi
    notes: list[str] = field(default_factory=list)


async def check_invitee(bot: Bot, limiter: RateLimiter, invitee_id: int) -> CheckResult:
    """Taklif qilingan odamni tekshiradi: tirikmi va hali ham a'zomi."""
    result = CheckResult()

    # Oldingi o'lchovni AVVAL o'qib olamiz. `set_liveness` vaqtni yangilab
    # yuboradi, keyin "oldingi marta qachon tekshirilgan edi" degan savolga
    # javob qolmaydi — ikki o'lchov orasidagi 6 soat shu bilan yo'qolardi.
    before = await users.get(invitee_id)
    prev_state = before["liveness"] if before else probes.UNKNOWN
    prev_checked = int(before["liveness_checked_at"] or 0) if before else 0
    prev_fails = int(before["liveness_fail_count"] or 0) if before else 0

    await limiter.acquire()
    live = await probes.probe_liveness(bot, invitee_id)
    if live.rate_limited:
        await limiter.back_off(live.retry_after)
        result.unknown = True
        return result

    if live.state == probes.UNKNOWN:
        # Noma'lum javob — jurnalga yozamiz va HECH NARSANI o'zgartirmaymiz.
        # Ikkinchi kuni shu jadvalga qarab haqiqiy xato matnlarini bilib olamiz.
        await users.log_fraud("probe_unknown", user_id=invitee_id, severity=1,
                              detail=live.raw)
        result.unknown = True
        return result

    await users.set_liveness(invitee_id, live.state)

    if live.is_dead:
        # Ikki shart BIRGA bajarilishi kerak:
        #   1) kamida 2 marta "o'chgan" deb topilgan
        #   2) o'lchovlar orasi kamida 6 soat
        # Telegram bir soatlik nosozligi haqiqiy taklifni yo'q qilmasligi uchun.
        strikes = prev_fails + 1
        gap = config.now() - prev_checked
        repeated = prev_state in (probes.DEACTIVATED, probes.NOTFOUND)
        if (strikes >= config.LIVENESS_STRIKES and repeated
                and gap >= config.LIVENESS_STRIKE_GAP_S):
            result.alive = False
            result.dead = True
            result.reason = texts.REASON_DEACTIVATED
            return result
        result.unknown = True
        result.notes.append(f"o'chgan ({strikes}-o'lchov, oralik {gap}s)")
        return result

    if live.state == probes.BLOCKED:
        # Botni bloklagan — bu qoidabuzarlik EMAS, ball olinmaydi.
        # Lekin obunani baribir tekshiramiz: bloklash `getChatMember` ga
        # ta'sir qilmaydi, faqat xabar yuborishga to'sqinlik qiladi.
        result.blocked = True

    if live.state == probes.NEVER_STARTED:
        # Suhbatni o'chirgan bo'lishi mumkin — bu ham jazoga sabab emas.
        result.notes.append("suhbat topilmadi")

    await limiter.acquire()
    subs = await probes.probe_subscription(bot, invitee_id)
    if subs.rate_limited:
        await limiter.back_off(subs.retry_after)
        result.unknown = True
        return result
    if subs.unchecked and not subs.missing:
        # Botning admin huquqi yo'q — tekshirib bo'lmadi, o'zgartirmaymiz.
        result.unknown = True
        return result

    await users.set_subscription(invitee_id, subs.ok, subs.missing_keys)
    if subs.fresh_user:
        await users.ensure(subs.fresh_user)
    if not subs.ok:
        result.subscribed = False
        result.reason = texts.REASON_UNSUBSCRIBED

    return result


# ======================================================================
#  A bosqichi — kutish muddati tugaganlar
# ======================================================================
async def tier_settle(bot: Bot, limiter: RateLimiter, *,
                      rows: list | None = None, final: bool = False,
                      extend_on_unknown: bool = True) -> tuple[int, int]:
    """Kutish muddati kelgan takliflarni hal qiladi.

    `extend_on_unknown=False` — Telegram javob bermay qolsa, qatorni bir
    soatga surib qo'yMASLIK. Buni faqat `settle_now` beradi; sababi
    o'sha yerda yozilgan.
    """
    if rows is None:
        rows = await referrals.due_for_settlement(BATCH)
    if not rows:
        return 0, 0

    scanned = changed = 0
    dead_count = 0
    deferred: list[tuple] = []   # o'chgan deb topilganlar — partiya oxirida hal qilinadi

    for ref in rows:
        scanned += 1
        invitee_id = int(ref["invitee_id"])
        inviter_id = int(ref["inviter_id"])

        if await users.is_banned(invitee_id) or await users.is_banned(inviter_id):
            # Sabab sifatida `texts.REASON_BANNED` (odamga ko'rsatiladigan
            # jumla) emas, `referrals.REASON_BAN_CASCADE` yoziladi. `/unban`
            # aynan shu belgini qidiradi — o'zbekcha jumla yozilsa, blok
            # olib tashlanganda bu ballar hech qachon qaytmasdi.
            if await referrals.revoke(int(ref["id"]), referrals.REASON_BAN_CASCADE,
                                      kind=ledger.KIND_BAN):
                changed += 1
            continue

        result = await check_invitee(bot, limiter, invitee_id)
        if result.unknown:
            # Aniqlik yo'q — ball bermaymiz, olmaymiz ham. Bir soatdan keyin
            # qaytadan ko'riladi. Yakuniy hisob-kitobda esa uzaytirishning
            # ma'nosi yo'q (tanlov tugagan) — shunchaki qoldiramiz.
            #
            # `extend_on_unknown=False` bo'lsa ham tegmaymiz. Bu `settle_now`
            # uchun: kutish nolga tushgandan keyin qator allaqachon "muddati
            # kelgan" holatda turadi, va bu yerda bir soat qo'shib qo'yish
            # 60 soniyalik aylanmani BIR SOATGA cho'zib yuborardi. Ilgari bu
            # sezilmasdi — `extend_hold` MAX() bilan yozadi, 24 soatlik
            # kutish oldida `now+3600` yutqazardi va hech narsa o'zgarmasdi.
            # Kutish nolga tushishi bilan o'sha qator jimgina kuchga kirdi.
            if not final and extend_on_unknown:
                await referrals.extend_hold(
                    int(ref["id"]), config.now() + 3600, "tekshirib bo'lmadi"
                )
            continue

        if result.dead:
            # Darrov bekor QILMAYMIZ. Avval butun partiya ko'rilsin — agar
            # o'chganlar ulushi haddan oshsa, bu Telegram nosozligi va biz
            # hech narsaga tegmasligimiz kerak. Ilgari bekor qilish shu
            # yerda darrov bo'lardi va uzgich aylanma tugagach ishlaganda
            # ballar allaqachon qaytarib olingan bo'lardi.
            dead_count += 1
            deferred.append((ref, result.reason or texts.REASON_DEACTIVATED))
            continue

        if not result.subscribed:
            if final:
                # Tanlov tugadi va odam kanaldan chiqib ketgan — endi
                # kutishning ma'nosi yo'q.
                await _revoke_with_notice(bot, ref, texts.REASON_UNSUBSCRIBED)
                changed += 1
                continue
            # Hali ball berilmagan — kutishda qoladi, do'stiga eslatma ketadi.
            await referrals.extend_hold(
                int(ref["id"]), config.now() + config.SUSPEND_GRACE_SECONDS,
                texts.REASON_UNSUBSCRIBED,
            )
            await notify.send(bot, invitee_id, texts.REF_SUSPENDED_INVITEE,
                              markup=_recheck_markup())
            continue

        # Ishonch balli hisoblanadi va saqlanadi — lekin u HECH NARSANI
        # to'smaydi. Ilgari shu yerda uchta to'siq turardi: telefon
        # tasdiqlanmagani uchun bekor qilish, past ishonch uchun bekor
        # qilish va "admin ko'rsin" deb tanlov oxirigacha uzaytirish.
        # Uchalasi ham olib tashlandi. To'rtinchisi — matematik captcha —
        # onboardingdan olib tashlandi. Yagona to'siq kanallarga obuna
        # bo'lib qoldi, u yuqorida tekshirildi.
        score = await scoring.compute_and_store(invitee_id)
        if score.route == scoring.ROUTE_REJECT:
            # Ball beriladi. Bu faqat adminga belgi: g'oliblar baribir
            # shaxsan tasdiqlanadi, jim o'chirib yuborishdan ko'ra
            # ko'rinib turgani yaxshi.
            await users.log_fraud(
                "low_trust_settled", user_id=invitee_id, related_id=inviter_id,
                referral_id=int(ref["id"]), severity=3, detail=score.explain(),
            )

        if await referrals.confirm(int(ref["id"]), trust=score.value):
            changed += 1
            total = (await referrals.counts(inviter_id))["confirmed"]
            await notify.send(
                bot, inviter_id,
                texts.REF_CONFIRMED.format(total=total),
            )

    # Endi — va faqat endi — o'chgan hisoblar bo'yicha qaror qabul qilinadi.
    if _breaker_tripped(dead_count, scanned):
        await _abort(bot, "kutish muddati", dead_count, scanned)   # SweepAborted

    for ref, reason in deferred:
        await _revoke_with_notice(bot, ref, reason)
        changed += 1

    return scanned, changed


async def _revoke_with_notice(bot: Bot, ref, reason: str) -> None:
    if not await referrals.revoke(int(ref["id"]), reason):
        return
    await notify.send(
        bot, int(ref["inviter_id"]),
        texts.REF_REVOKED.format(points=ref["points"], reason=reason,
                                 support=config.SUPPORT_CONTACT),
    )


def _recheck_markup():
    """Obunani tiklab, bir bosishda ballni qaytarish tugmasi."""
    return kb.recheck()


# `settle_now` uchun bitta umumiy tezlik chegarasi.
#
# Har chaqiriqda yangi `RateLimiter()` yasash — ya'ni ilgari qanday
# bo'lgani — ikkita xato qilardi. Birinchisi: o'nta odam bir vaqtda
# ro'yxatdan o'tsa, har biri o'ziga alohida 15 so'rov/soniya budjet olardi,
# ya'ni chegara aslida yo'q edi. Ikkinchisi: 429 javobidan o'rganilgan
# sekinlashuv chaqiriq tugashi bilan yo'qolardi, keyingisi yana to'liq
# tezlikdan boshlardi. Chegaraning butun ma'nosi — Telegram bosim sezsa,
# HAMMA to'xtashi. Buning uchun u bitta bo'lishi kerak.
#
# Aylanmaning o'z chegarasidan alohida: aylanma minglab qatorni ko'radi,
# bu esa bittasini, va ikkisi bir-birining budjetini yeb qo'ymasligi kerak.
_instant_limiter: RateLimiter | None = None


def _shared_limiter() -> RateLimiter:
    """Birinchi chaqiriqda yaratiladi — modul yuklanganda emas, chunki
    `asyncio.Lock` ishlayotgan siklda tug'ilgani ma'qul."""
    global _instant_limiter
    if _instant_limiter is None:
        _instant_limiter = RateLimiter()
    return _instant_limiter


async def settle_now(bot: Bot, ref_id: int) -> bool:
    """Bitta taklifni shu yerning o'zida hal qilish — aylanmani kutmasdan.

    Kutish muddati nolga tushirilgandan keyin qator A bosqichi uchun darrov
    tayyor bo'ladi, lekin aylanma har 60 soniyada bir marta ishlaydi. Odam
    do'stini taklif qilib bo'lgach bir daqiqa jimlikka qarab o'tirmasligi
    uchun shu bitta qatorni darrov ko'rib chiqamiz.

    Bu tekshiruvni CHETLAB O'TISH EMAS: ish `tier_settle` ning o'ziga
    topshiriladi, ya'ni aynan o'sha ro'yxat — blok, hisob tirikligi,
    obuna — o'zgarishsiz bajariladi. Faqat vaqti boshqa.

    Aylanma bilan bir vaqtda ishlashi xavfsiz. `referrals.confirm` — sharti
    `WHERE id=? AND status='pending'` bo'lgan bitta UPDATE va u yagona yozuv
    qulfi ostida bajariladi; ikkinchi urinish `rowcount=0` oladi, `False`
    qaytaradi, daftarga hech narsa yozmaydi va xabar ham yubormaydi. Shuning
    uchun ball ikki marta berilishi ham, ikkita "tasdiqlandi" xabari ketishi
    ham mumkin emas — poyga bo'lsa, yutqazgan tomon jim qoladi.

    Hech qachon xato ko'tarmaydi. Bu funksiya foydalanuvchining ro'yxatdan
    o'tish oqimi ichidan chaqiriladi va u yerda tushib qolishi mumkin emas:
    nima bo'lganda ham qator kutishda qoladi va keyingi aylanma uni oladi.
    Ya'ni eng yomon holat — o'sha eski 60 soniya, ball yo'qolishi emas.
    """
    try:
        ref = await referrals.get(ref_id)
        if ref is None or ref["status"] != "pending":
            return False
        if ref["stage"] != referrals.STAGE_ESCROW:
            return False
        # Muddati kelmagan qatorga tegmaymiz. Oddiy taklifda muddat 0,
        # ya'ni bu shart darrov o'tadi. U faqat bitta holatda ushlab
        # qoladi: odam kanaldan chiqib ketgani uchun qator 24 soatga
        # surilgan bo'lsa (`SUSPEND_GRACE_SECONDS`). Obunani tiklaganda
        # `referrals.clear_hold()` o'sha muddatni nolga tushiradi.
        hold_until = ref["hold_until"]
        if hold_until is None or int(hold_until) > config.now():
            return False
        # `extend_on_unknown=False` — Telegram javob bermasa, qatorga
        # TEGMAYMIZ. Yuqoridagi izoh aytganidek, eng yomon holat "keyingi
        # aylanma uni oladi" bo'lib qolishi kerak, ya'ni 60 soniya. Bu
        # yerda bir soatlik kutish qo'yilsa, tezlashtirish o'rniga
        # sekinlashtirgan bo'lardik — aynan qilmoqchi bo'lganimizning teskarisi.
        _, changed = await tier_settle(
            bot, _shared_limiter(), rows=[ref], extend_on_unknown=False
        )
        return changed > 0
    except SweepAborted:
        # Bitta qatorda uzgich ishlay olmaydi (u kamida
        # SWEEP_BREAKER_MIN_SAMPLE ta namunani talab qiladi), lekin baribir
        # ushlab qolamiz — bu yerdan chiqqan xato onboarding'ni buzardi.
        return False
    except Exception:
        log.warning("Taklifni darrov hal qilib bo'lmadi (#%s) — "
                    "kutishda qoladi, aylanma qaytadan uradi", ref_id, exc_info=True)
        return False


# ======================================================================
#  A2 — muhlati o'tgan `suspended` takliflar
# ======================================================================
async def tier_expire_suspended(bot: Bot) -> tuple[int, int]:
    """Endi hech narsa qilmaydi — obunadan chiqqani uchun jazo yo'q.

    Ilgari bu bosqich `suspended` takliflarni 24 soatdan keyin BUTUNLAY
    bekor qilardi. To'xtatishning o'zi olib tashlangach (yuqoriga qarang)
    yangi `suspended` qator paydo bo'lmaydi, bazadagi eskilari esa ishga
    tushishda bir marta tiklanadi — `bot.py: restore_suspended_referrals`.

    Funksiya ataylab saqlanadi: uni chaqiradigan ikkita joy bor va
    o'chirilsa aylanma butunlay ishlamay qolardi. Bo'sh qaytarish esa
    hech kimning balini sababsiz yo'qotmaydi.
    """
    return 0, 0


# ======================================================================
#  B bosqichi — hammaning hisobi tirikmi
# ======================================================================
async def tier_liveness(bot: Bot, limiter: RateLimiter, limit: int = 2000
                        ) -> tuple[int, int]:
    """Faqat tiriklik tekshiriladi — arzon va tez.

    Eng uzoq tekshirilmaganlardan boshlaymiz, shunda navbat o'z-o'zidan
    aylanib turadi.
    """
    rows = await core.fetchall(
        """SELECT user_id FROM users
            WHERE status <> 'banned'
            ORDER BY COALESCE(liveness_checked_at, 0) ASC
            LIMIT ?""",
        (limit,),
    )
    scanned = dead = 0
    for row in rows:
        uid = int(row["user_id"])
        await limiter.acquire()
        live = await probes.probe_liveness(bot, uid)
        scanned += 1
        if live.rate_limited:
            await limiter.back_off(live.retry_after)
            continue
        if live.state == probes.UNKNOWN:
            continue
        await users.set_liveness(uid, live.state)
        if live.is_dead:
            dead += 1

    if scanned and dead / scanned > config.SWEEP_ABORT_DEAD_FRACTION:
        await _alert_annotated(bot, scanned, dead)
    return scanned, dead


async def _alert_annotated(bot: Bot, scanned: int, dead: int) -> None:
    log.error("Tiriklik tekshiruvi: %s/%s o'chgan", dead, scanned)
    await _alert_admins(
        bot,
        f"⚠️ Tiriklik tekshiruvi: {dead}/{scanned} hisob o'chgan chiqdi.\n"
        f"Bu ommaviy soxta hisoblar belgisi bo'lishi ham, Telegram nosozligi "
        f"bo'lishi ham mumkin. /flagged bilan ko'ring.",
    )


# ======================================================================
#  C bosqichi — tasdiqlanganlarni to'liq qayta tekshirish
# ======================================================================
async def tier_full(bot: Bot, limiter: RateLimiter, *, final: bool = False
                    ) -> tuple[int, int]:
    """Tasdiqlangan takliflarni boshidan tekshiradi.

    `final=True` bo'lsa — yakuniy hisob-kitob: hech narsa tashlab
    ketilmaydi, hamma qator ko'riladi.
    """
    after_id = 0
    scanned = changed = 0
    dead_total = 0

    while True:
        rows = await referrals.confirmed_batch(after_id, BATCH)
        if not rows:
            break
        after_id = int(rows[-1]["id"])

        batch_dead = 0
        batch_deferred: list = []
        for ref in rows:
            scanned += 1
            invitee_id = int(ref["invitee_id"])
            result = await check_invitee(bot, limiter, invitee_id)

            if result.unknown:
                continue

            if result.dead:
                # tier_settle dagi kabi — partiya oxirigacha kutamiz.
                batch_dead += 1
                batch_deferred.append(ref)
                continue

            if not result.subscribed and ref["status"] == "confirmed":
                # ATAYLAB HECH NARSA QILINMAYDI.
                #
                # Ilgari shu yerda taklif to'xtatilar, ball qaytarib
                # olinar va IKKI kishiga ogohlantirish ketardi. Bir
                # soatda 216 ta taklif shu yo'l bilan yo'qoldi.
                # Tashkilotchilar buni olib tashlashni so'radi:
                # "I don't think we need this for now / It might slow
                # the process."
                #
                # Qoida endi sodda: taklif TASDIQLANAYOTGAN paytda odam
                # kanallarga a'zo bo'lishi shart — buni `tier_settle`
                # tekshiradi va u joyida qoldi. Tasdiqlangandan keyin
                # chiqib ketsa, ball qaytarib olinmaydi.
                #
                # Soxta hisoblarga qarshi himoya BUZILMADI: o'chirilgan
                # hisob yuqorida `result.dead` da ushlanadi va taklif
                # butunlay bekor qilinadi. Olib tashlangani faqat
                # "obunadan chiqdi" jazosi.
                await referrals.mark_checked(int(ref["id"]))
                continue

            if result.subscribed and ref["status"] == "suspended":
                # Qaytib obuna bo'libdi — ballni o'zimiz qaytaramiz.
                if await referrals.restore(int(ref["id"])):
                    changed += 1
                    await notify.send(bot, invitee_id, texts.REF_RESTORED)
                    total = (await referrals.counts(int(ref["inviter_id"])))["confirmed"]
                    await notify.send(
                        bot, int(ref["inviter_id"]),
                        texts.REF_CONFIRMED.format(total=total),
                    )
                continue

            await referrals.mark_checked(int(ref["id"]))

        dead_total += batch_dead

        # `and not final` ATAYLAB olib tashlandi. Ilgari uzgich aynan
        # yakuniy hisob-kitobda — sovrin kimga tegishini hal qiladigan
        # yagona yurishda — o'chirib qo'yilgan edi. Himoya eng kerak
        # bo'lgan paytda yo'q bo'lsa, u himoya emas.
        if _breaker_tripped(batch_dead, len(rows)):
            await _abort(bot, "to'liq tekshiruv", batch_dead, len(rows))

        for ref in batch_deferred:
            if await referrals.revoke(int(ref["id"]), texts.REASON_DEACTIVATED):
                changed += 1
                await notify.send(
                    bot, int(ref["inviter_id"]),
                    texts.REF_REVOKED.format(
                        points=ref["points"], reason=texts.REASON_DEACTIVATED,
                        support=config.SUPPORT_CONTACT),
                )

    log.info("To'liq tekshiruv: %s ko'rildi, %s o'zgardi, %s o'chgan",
             scanned, changed, dead_total)
    return scanned, changed


def _name(row) -> str:
    return stats.safe(stats.display_name(row)) if row else "Do'stingiz"


# ======================================================================
#  D bosqichi — guruh tahlili (Telegram'ga so'rov yubormaydi)
# ======================================================================
async def tier_cluster(bot: Bot) -> tuple[int, int]:
    rows = await core.fetchall(
        """SELECT inviter_id, COUNT(*) n FROM referrals
            WHERE status <> 'revoked'
            GROUP BY inviter_id HAVING n >= ?
            ORDER BY n DESC LIMIT 200""",
        (config.CLUSTER_MIN_N,),
    )
    scanned = flagged = 0
    for row in rows:
        inviter_id = int(row["inviter_id"])
        scanned += 1
        report = await ids.cluster_report(inviter_id)
        if report["verdict"] not in ("high", "medium"):
            continue

        # Bir xil ogohlantirish qayta-qayta yozilmasin.
        recent = await core.fetchval(
            """SELECT 1 FROM fraud_events
                WHERE user_id=? AND kind='cluster' AND created_at >= ?""",
            (inviter_id, config.now() - 12 * 3600),
        )
        if recent:
            continue

        flagged += 1
        severity = 5 if report["verdict"] == "high" else 3
        await users.log_fraud(
            "cluster", user_id=inviter_id, severity=severity,
            detail=(f"n={report['n']} yaqin={report['adjacent_pairs']} "
                    f"({report['adjacent_ratio']}) yangi={report['campaign_born']} "
                    f"ball={report['suspicion']}"),
        )
        if report["verdict"] == "high":
            user = await users.get(inviter_id)
            if user and user["status"] == "active":
                await users.set_status(inviter_id, "flagged", "cluster")
            await _alert_admins(
                bot,
                f"🚩 <b>Shubhali guruh</b>\n"
                f"Taklif qiluvchi: <code>{inviter_id}</code>\n"
                f"Takliflar: {report['n']}, ID'lari yaqin: {report['adjacent_pairs']} "
                f"({report['adjacent_ratio']})\n"
                f"Tanlov davrida ochilgan: {report['campaign_born']}\n\n"
                f"Batafsil: /cluster {inviter_id}",
            )
    return scanned, flagged


# ======================================================================
#  E bosqichi — yakuniy hisob-kitob
# ======================================================================
# Yakuniy hisob-kitob bir vaqtda FAQAT bitta ishlashi mumkin.
_settlement_running = False


def settlement_in_progress() -> bool:
    return _settlement_running


async def final_settlement(bot: Bot, limiter: RateLimiter) -> None:
    """G'oliblar aniqlanishidan OLDIN 100% tekshiruv.

    Aynan shu narsa o'tgan yili yetishmagan edi.

    Bu funksiyaning o'zi — qulf. Haqiqiy ish `_run_final_settlement` da.

    NEGA QULF KERAK: hisob-kitobni ikki joy boshlashi mumkin — vaqti
    kelganda tekshiruv aylanmasi (`_cycle`) va admin `/settle apply`
    bilan. "Tugadi" belgisi (`final_settlement_done`) esa faqat ENG
    OXIRIDA yoziladi, ish esa bir necha daqiqa davom etadi. Ya'ni
    "belgi yo'q ekan, boshlayman" degan tekshiruv ikkala joyda ham bir
    vaqtda to'g'ri chiqib qolardi va ikkita hisob-kitob bir-birining
    ustidan yurardi: o'sha odamlarga ikki marta xabar ketardi, o'sha
    qatorlar ikki marta tekshirilardi, ikkita "TOP 8" ro'yxati kelardi.
    Ball ikki marta ayirilmasdi (buni `ux_ledger_once` ushlab qoladi),
    lekin natijaga ishonib bo'lmasdi.

    Ikkala boshlovchi ham bitta jarayonda ishlaydi, shuning uchun oddiy
    bayroq yetarli: tekshirish bilan o'rnatish orasida `await` yo'q,
    demak boshqa vazifa ular orasiga kira olmaydi.
    """
    global _settlement_running
    if _settlement_running:
        log.warning("Yakuniy hisob-kitob allaqachon ketyapti — ikkinchisi rad etildi")
        return
    _settlement_running = True
    try:
        if await core.kv_get(KV_SETTLED):
            return
        await _run_final_settlement(bot, limiter)
    finally:
        _settlement_running = False


async def _run_final_settlement(bot: Bot, limiter: RateLimiter) -> None:
    log.warning("YAKUNIY HISOB-KITOB boshlandi")
    await _alert_admins(bot, "🏁 Yakuniy tekshiruv boshlandi. Bu biroz vaqt oladi.")

    # Kutishda qolganlarning HAMMASI. Ro'yxat bir marta olinadi — shunda
    # aylanma albatta tugaydi, hech bir qator qayta-qayta kelmaydi.
    escrow_ids = await referrals.all_escrow_ids()
    log.warning("Yakuniy: kutishda %s ta taklif bor", len(escrow_ids))
    settled = 0
    try:
        for start in range(0, len(escrow_ids), BATCH):
            chunk = escrow_ids[start:start + BATCH]
            rows = await referrals.get_many(chunk)
            _, ch = await tier_settle(bot, limiter, rows=rows, final=True)
            settled += ch

        scanned, changed = await tier_full(bot, limiter, final=True)
    except SweepAborted as exc:
        # DIQQAT: `final_settlement_done` YOZILMAYDI. Shu sababli hisob-kitob
        # keyingi aylanmada (yoki admin /settle apply bilan) qaytadan
        # boshlanadi. Yarim tekshirilgan holatni "tugadi" deb belgilash —
        # g'oliblarni tasodifiy ma'lumot asosida e'lon qilish demakdir.
        log.error("YAKUNIY HISOB-KITOB TO'XTATILDI: %s", exc)
        await _alert_admins(
            bot,
            "\n".join((
                "🛑 <b>Yakuniy hisob-kitob to'xtatildi.</b>",
                "",
                "Telegram javoblari ishonchsiz ko'rindi, shuning uchun hech qanday "
                "ball o'zgartirilmadi va hisob-kitob <b>tugallanmagan</b> deb "
                "qoldirildi.",
                "",
                "⚠️ <b>G'oliblarni hozir e'lon QILMANG.</b>",
                "Tekshiruv o'zi qaytadan urinib ko'radi. Bir necha soatdan keyin "
                "ham shu holat davom etsa — <code>/settle</code> bilan holatni "
                "ko'ring va menga xabar bering.",
            )),
        )
        return
    changed += settled
    await tier_cluster(bot)

    total, drift = await ledger.recount_all()
    await core.kv_set(KV_SETTLED, config.now())

    board = "\n".join(
        f"{i}. {_name(r)} — {r['points']} ball ({r['referrals']} taklif)"
        for i, r in enumerate(await core.fetchall(
            """SELECT u.user_id, u.username, u.first_name, u.last_name,
                      u.points_confirmed AS points,
                      (SELECT COUNT(*) FROM referrals r
                        WHERE r.inviter_id=u.user_id AND r.status='confirmed') AS referrals
                 FROM users u
                WHERE u.status <> 'banned' AND u.points_confirmed > 0
                ORDER BY u.points_confirmed DESC, u.registered_at ASC
                LIMIT ?""", (config.PRIZE_PLACES,)), start=1)
    )
    await _alert_admins(
        bot,
        f"✅ <b>Yakuniy tekshiruv tugadi</b>\n"
        f"Ko'rildi: {scanned}, o'zgardi: {changed}\n"
        f"Ball daftari: {total} (farq: {drift})\n\n"
        f"<b>TOP {config.PRIZE_PLACES}:</b>\n{board or '—'}\n\n"
        f"⚠️ Sovrin berishdan oldin g'oliblarni shaxsan tasdiqlang.",
    )
    log.warning("YAKUNIY HISOB-KITOB tugadi")


# ======================================================================
#  Asosiy aylanma
# ======================================================================
async def _alert_admins(bot: Bot, text: str) -> None:
    for admin_id in config.ADMIN_IDS:
        await notify.send(bot, admin_id, text)


async def _log_run(kind: str, started: int, scanned: int, changed: int,
                   errors: int, rate: float, notes: str | None = None) -> None:
    await core.write(
        """INSERT INTO sweeper_runs (kind, started_at, finished_at, scanned, changed,
                                     errors, rate_used, notes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
        (kind, started, config.now(), scanned, changed, errors, rate, notes),
    )


async def _due(key: str, every: int) -> bool:
    last = await core.kv_get_int(key, 0) or 0
    return config.now() - last >= every


async def run_forever(bot: Bot, stop: asyncio.Event) -> None:
    """Har daqiqada uyg'onadi va navbati kelgan bosqichni bajaradi.

    Bitta bosqich xato bersa ham aylanma to'xtamaydi — xato jurnalga
    yoziladi va keyingi daqiqada qaytadan urinib ko'riladi.
    """
    limiter = RateLimiter()
    log.info("Tekshiruvchi ishga tushdi (tezlik %.1f/s)", limiter.rate)

    while not stop.is_set():
        try:
            if await core.kv_get(KV_KILL):
                log.warning("Tekshiruvchi o'chirilgan (kv: %s)", KV_KILL)
            else:
                await _cycle(bot, limiter)
        except asyncio.CancelledError:
            raise
        except Exception:
            log.exception("Tekshiruv aylanmasida xato — davom etamiz")

        try:
            await asyncio.wait_for(stop.wait(), timeout=config.TIER_SETTLE_EVERY)
        except asyncio.TimeoutError:
            pass

    log.info("Tekshiruvchi to'xtatildi")


async def _cycle(bot: Bot, limiter: RateLimiter) -> None:
    # --- E: yakuniy hisob-kitob hamma narsadan ustun
    if config.now() >= config.SETTLEMENT_AT and not await core.kv_get(KV_SETTLED):
        started = config.now()
        await final_settlement(bot, limiter)
        await _log_run("final", started, 0, 0, 0, limiter.rate)
        return

    # --- A: kutish muddati tugaganlar
    started = config.now()
    try:
        scanned, changed = await tier_settle(bot, limiter)
    except SweepAborted:
        # Xabar allaqachon adminga ketdi. Bu aylanmada boshqa hech narsa
        # qilmaymiz — Telegram nosog' bo'lsa, qolgan bosqichlar ham xato
        # ma'lumot beradi.
        return
    s2, c2 = await tier_expire_suspended(bot)
    if scanned or s2:
        await _log_run("settle", started, scanned + s2, changed + c2, 0, limiter.rate)

    # --- D: guruh tahlili (arzon, so'rovsiz)
    if await _due(KV_LAST_D, config.TIER_CLUSTER_EVERY):
        started = config.now()
        scanned, flagged = await tier_cluster(bot)
        await core.kv_set(KV_LAST_D, config.now())
        await _log_run("cluster", started, scanned, flagged, 0, limiter.rate)

    # --- B: tiriklik
    if await _due(KV_LAST_B, config.TIER_LIVENESS_EVERY):
        started = config.now()
        scanned, dead = await tier_liveness(bot, limiter)
        await core.kv_set(KV_LAST_B, config.now())
        await _log_run("liveness", started, scanned, dead, 0, limiter.rate)

    # --- C: to'liq tekshiruv
    if await _due(KV_LAST_C, config.TIER_FULL_EVERY):
        started = config.now()
        try:
            scanned, changed = await tier_full(bot, limiter)
        except SweepAborted:
            return
        await core.kv_set(KV_LAST_C, config.now())
        await _log_run("full", started, scanned, changed, 0, limiter.rate)


async def run_now(bot: Bot, kind: str = "settle") -> str:
    """Admin buyrug'i uchun: bitta bosqichni darhol ishlatish."""
    limiter = RateLimiter()
    if kind == "settle":
        scanned, changed = await tier_settle(bot, limiter)
        s2, c2 = await tier_expire_suspended(bot)
        return f"Kutishdagilar: {scanned + s2} ko'rildi, {changed + c2} o'zgardi"
    if kind == "liveness":
        scanned, dead = await tier_liveness(bot, limiter, limit=500)
        return f"Tiriklik: {scanned} ko'rildi, {dead} o'chgan"
    if kind == "full":
        scanned, changed = await tier_full(bot, limiter)
        return f"To'liq: {scanned} ko'rildi, {changed} o'zgardi"
    if kind == "cluster":
        scanned, flagged = await tier_cluster(bot)
        return f"Guruhlar: {scanned} ko'rildi, {flagged} belgilandi"
    return "Noma'lum bosqich. Mavjud: settle, liveness, full, cluster"
