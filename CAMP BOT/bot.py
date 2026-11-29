"""UCraft Summer Camp Bukhara 2026 — botni ishga tushirish nuqtasi.

Ishga tushirish:

    python bot.py

Bu fayl hech qanday mantiq saqlamaydi. U faqat qismlarni ulaydi:
sozlamani tekshiradi, bazani ochadi, router'larni to'g'ri TARTIBDA
ro'yxatga oladi va fon vazifalarini boshqaradi.

Router tartibi tasodifiy emas — pastdagi izohga qarang.
"""
from __future__ import annotations

import asyncio
import hashlib
import logging
import sys
from logging.handlers import RotatingFileHandler

from aiogram import Bot, Dispatcher
from aiogram.client.default import DefaultBotProperties
from aiogram.enums import ParseMode
from aiogram.fsm.storage.memory import MemoryStorage
from aiogram.types import BotCommand, BotCommandScopeChat, BotCommandScopeDefault

import config
import leaderboard
import push
from antifraud import ids, probes, sweeper
from db import core, referrals
from handlers import admin, menu, onboarding, promo
from middlewares.throttle import ThrottleMiddleware
from middlewares.user import UserMiddleware

log = logging.getLogger("ucraft")


# ----------------------------------------------------------------- jurnal
def setup_logging() -> None:
    config.enable_utf8_console()   # Windows: emojisiz yiqilib qolmaslik uchun
    config.DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    fmt = logging.Formatter(
        "%(asctime)s %(levelname)-7s %(name)-22s %(message)s", "%Y-%m-%d %H:%M:%S"
    )

    console = logging.StreamHandler(sys.stdout)
    console.setFormatter(fmt)

    # 5 MB × 3 — tanlov davri uchun yetarli, diskni to'ldirmaydi.
    logfile = RotatingFileHandler(
        config.DB_PATH.parent / "bot.log", maxBytes=5 * 1024 * 1024,
        backupCount=3, encoding="utf-8",
    )
    logfile.setFormatter(fmt)

    root = logging.getLogger()
    root.setLevel(logging.INFO)
    root.handlers = [console, logfile]

    # aiogram har bir yangilanish uchun bitta qator yozadi — juda shovqinli.
    logging.getLogger("aiogram.event").setLevel(logging.WARNING)


# ------------------------------------------------------------ tugma menyusi
USER_COMMANDS = [
    BotCommand(command="start", description="🏠 Bosh sahifa"),
    BotCommand(command="havola", description="🔗 Mening havolam"),
    BotCommand(command="profil", description="👤 Profilim"),
    BotCommand(command="reyting", description="🏆 Liderlar"),
    BotCommand(command="help", description="❓ Yordam"),
]

ADMIN_COMMANDS = USER_COMMANDS + [
    BotCommand(command="admin", description="🛠 Admin panel"),
    BotCommand(command="stats", description="📊 Umumiy holat"),
    BotCommand(command="flagged", description="🚩 Shubhali guruhlar"),
    BotCommand(command="settle", description="🏁 Yakuniy hisob-kitob (sinov)"),
]


async def publish_commands(bot: Bot) -> None:
    await bot.set_my_commands(USER_COMMANDS, scope=BotCommandScopeDefault())
    for admin_id in config.ADMIN_IDS:
        try:
            await bot.set_my_commands(
                ADMIN_COMMANDS, scope=BotCommandScopeChat(chat_id=admin_id)
            )
        except Exception as exc:  # noqa: BLE001 — admin hali /start bosmagan bo'lishi mumkin
            log.warning("Admin %s uchun buyruqlar o'rnatilmadi: %s", admin_id, exc)


# ------------------------------------------------------------------ yig'ish
def build_dispatcher() -> Dispatcher:
    dp = Dispatcher(storage=MemoryStorage())

    # Middleware'lar `message` va `callback_query` kuzatuvchilariga qo'yiladi,
    # `update` ga emas: ular ichida `isinstance(event, Message)` tekshiruvi bor,
    # `update` darajasida esa event har doim `Update` bo'ladi va ikkala
    # middleware ham jimgina ishlamay qo'yardi.
    #
    # `outer_middleware` — handler tanlanishidan OLDIN ishlaydi, shuning uchun
    # bloklangan foydalanuvchi qaysi tugmani bosishidan qat'i nazar to'xtatiladi
    # va `data["user"]` hamma handler uchun tayyor turadi.
    throttle = ThrottleMiddleware()
    user_mw = UserMiddleware()
    for observer in (dp.message, dp.callback_query):
        observer.outer_middleware(throttle)   # avval flood, keyin baza yozuvi
        observer.outer_middleware(user_mw)

    # ============================ ROUTER TARTIBI ============================
    # 1. admin.public — /myid hamma uchun ochiq (.env ni to'ldirish uchun kerak)
    # 2. admin        — ADMIN_IDS filtri xabarlarga ham, tugmalarga ham
    #                   (`router.message.filter` va `router.callback_query.filter`
    #                   — ikkitasi alohida yoziladi; bittasi ikkalasini
    #                   qamramaydi)
    # 3. onboarding   — /start, obuna
    # 4. promo        — promo post tugmasi
    # 5. menu         — ENG OXIRIDA, chunki uning ichida `F.text` ushlagichi bor
    #
    # `menu` yuqoriga chiqsa, uning `F.text` ushlagichi admin
    # buyruqlarini ham yutib yuboradi va sabab ko'rinmaydi.
    # Bu tartibni o'zgartirmang.
    # ========================================================================
    dp.include_router(admin.public)
    dp.include_router(admin.router)
    dp.include_router(onboarding.router)
    dp.include_router(promo.router)
    dp.include_router(menu.router)

    return dp


# ---------------------------------------------------------------- tekshiruv
async def preflight(bot: Bot) -> None:
    """Ishga tushishdan oldingi tekshiruvlar."""
    me = await bot.get_me()
    log.info("Bot: @%s (id %s)", me.username, me.id)

    if me.username and me.username.lower() != config.BOT_USERNAME.lower():
        log.warning(
            "⚠️  .env dagi BOT_USERNAME=%s, lekin token @%s ga tegishli. "
            "Taklif havolalari NOTO'G'RI bo'ladi — .env ni tuzating.",
            config.BOT_USERNAME, me.username,
        )

    problems = await probes.assert_channel_admin(bot)
    if problems:
        message = "\n".join(f"  • {p}" for p in problems)
        if config.STRICT_STARTUP:
            print(
                "\n❌ Bot kanallarda admin emas — shu holda ishga tushirilmaydi:\n"
                f"{message}\n\n"
                "Adminliksiz obuna tekshiruvi xato beradi va HAMMA foydalanuvchi\n"
                "o'zi allaqachon obuna bo'lgan kanalga qayta chaqiriladi.\n\n"
                "Kanalsiz sinash uchun .env ga STRICT_STARTUP=false qo'ying.\n",
                file=sys.stderr,
            )
            raise SystemExit(1)
        log.warning("Kanal tekshiruvi muammoli (STRICT_STARTUP=false):\n%s", message)


async def resync_channel_set() -> None:
    """Majburiy kanallar ro'yxati o'zgargan bo'lsa — obuna keshini bekor qiladi.

    `subs_ok` — bu KESHLANGAN javob, jonli tekshiruv emas. `advance()` uni
    ko'rib turib `if not user["subs_ok"]` deydi: bayroq bir marta 1 bo'lgach,
    odam boshqa hech qachon qayta so'ralmaydi. Demak .env ga yangi majburiy
    kanal qo'shilsa, allaqachon ro'yxatdan o'tganlar uni KO'RMASDAN o'tib
    ketaveradi — kanal majburiy deb e'lon qilingan bo'lsa ham.

    Shuning uchun ro'yxatning barmoq izi saqlanadi. O'zgargan zahoti bayroq
    hammada nolga tushadi va har kim keyingi harakatida qayta tekshiriladi.
    Bu obunani BEKOR QILMAYDI — faqat javobni eskirgan deb belgilaydi;
    allaqachon a'zo bo'lgan odam tekshiruvdan bir zumda o'tadi va hech
    narsa yo'qotmaydi.

    Ataylab `preflight()` dan KEYIN chaqiriladi: bot kanalda admin bo'lmasa
    tekshiruv hammani "obuna emas" deb ko'rsatardi, preflight esa aynan
    shuni ushlaydi.
    """
    keys = sorted(str(ch.key) for ch in config.CHANNELS)
    fingerprint = hashlib.sha256("\n".join(keys).encode()).hexdigest()[:16]
    if await core.kv_get("channels_fingerprint") == fingerprint:
        return

    stale = await core.write("UPDATE users SET subs_ok=0 WHERE subs_ok=1")
    await core.kv_set("channels_fingerprint", fingerprint)
    log.warning(
        "Majburiy kanallar ro'yxati o'zgardi (%s ta kanal) — %s foydalanuvchida "
        "obuna qayta tekshiriladi.", len(keys), stale,
    )


async def restore_suspended_referrals() -> None:
    """To'xtatilgan takliflarni bir marta qaytaradi (jazo bekor qilingani uchun).

    Kod endi hech kimni to'xtatmaydi, lekin BAZADA allaqachon to'xtatilgan
    qatorlar bor. Ular o'z-o'zidan tiklanmaydi: tiklash sharti "odam
    obunaga qaytdi" edi, qaytmaganlar esa 24 soatdan keyin butunlay
    bekor qilinardi. Ya'ni jazo olib tashlangandan KEYIN ham ball
    yo'qotish davom etardi. Shuning uchun bir martalik tiklash.

    `referrals.restore()` ishlatiladi — bazaga to'g'ridan to'g'ri UPDATE
    emas. U daftarga qayta `+50` yozadi va `epoch` ni bir pog'ona
    oshiradi, shunda tarixda `-50` ham, `+50` ham ko'rinib turadi va
    `ux_ledger_once` tufayli ikki marta hisoblanmaydi. Hech qachon
    tasdiqlanmagan qator esa `confirmed` ga emas, `pending` ga qaytadi —
    unga ball berilmagan edi.

    Xabar ATAYLAB yuborilmaydi. Yuzlab odamga yarim tunda "balingiz
    qaytdi" degan xat yuborish — aynan tashkilotchilar shikoyat qilgan
    shovqin. Ball jimgina joyiga qaytadi va reytingda ko'rinadi.

    `kv` dagi belgi tufayli bir marta ishlaydi: har qayta ishga tushishda
    takrorlansa, admin qo'li bilan bekor qilgan takliflar ham tiklanib
    ketardi.
    """
    if await core.kv_get("suspend_penalty_dropped") == "1":
        return

    rows = await core.fetchall(
        "SELECT id FROM referrals WHERE status='suspended' ORDER BY id"
    )
    ok = 0
    for row in rows:
        if await referrals.restore(int(row["id"])):
            ok += 1
    await core.kv_set("suspend_penalty_dropped", "1")
    log.warning(
        "Obunadan chiqqani uchun to'xtatish olib tashlandi — %s ta taklifning "
        "%s tasi tiklandi (xabar yuborilmadi).", len(rows), ok,
    )


# ------------------------------------------------------------------- asosiy
async def main() -> None:
    setup_logging()
    config.selfcheck()

    bot = Bot(
        token=config.BOT_TOKEN,
        default=DefaultBotProperties(parse_mode=ParseMode.HTML),
    )
    dp = build_dispatcher()

    await core.init()

    # `try` AYNAN shu yerdan boshlanadi — `core.init()` dan keyin, lekin
    # boshqa hamma narsadan oldin. Ilgari u faqat `start_polling` ni
    # o'rab turardi, ya'ni ishga tushish bosqichidagi istalgan xato
    # (baza buzilgan, bot kanalda admin emas, promo rasm ochilmadi)
    # bazani ochiq qoldirib chiqib ketardi: WAL fayli asosiy bazaga
    # yozilmasdi va ulanish yopilmasdi.
    stop = asyncio.Event()
    tasks: list[asyncio.Task] = []
    try:
        if not await core.integrity_ok():
            log.error("Baza buzilgan! Zaxiradan tiklang: %s", config.DB_PATH)
            raise SystemExit(1)

        await preflight(bot)
        await resync_channel_set()
        await restore_suspended_referrals()

        # Tanlov boshlangan paytdagi eng katta Telegram ID. Shundan yuqorisi —
        # tanlov boshlangandan KEYIN ochilgan hisob. Bir marta yoziladi va
        # keyin o'zgarmaydi, shuning uchun eng birinchi ishga tushishda muhim.
        frontier = await ids.freeze_campaign_frontier()
        log.info("Tanlov ID chegarasi: %s", frontier)

        await publish_commands(bot)
        await promo.warm_cache(bot)

        tasks = [
            asyncio.create_task(sweeper.run_forever(bot, stop), name="sweeper"),
            asyncio.create_task(leaderboard.run_forever(stop), name="leaderboard"),
        ]

        log.info(
            "Tayyor. Tanlov %s gacha (%s kun), hisob-kitob %s",
            config.fmt_dt(config.CONTEST_END), config.days_left(),
            config.fmt_dt(config.SETTLEMENT_AT),
        )

        await dp.start_polling(bot, allowed_updates=dp.resolve_used_update_types())
    finally:
        log.info("To'xtatilmoqda...")
        stop.set()
        # Fon vazifalari `stop` ni ko'rib o'zi tugaydi. 10 soniyadan keyin
        # ham tugamasa, majburan to'xtatamiz — bot osilib qolmasin.
        # `if tasks` shart: ishga tushishda yiqilsak ro'yxat bo'sh bo'ladi,
        # `asyncio.wait([])` esa o'zi xato beradi va asl xatoni yashiradi.
        if tasks:
            done, pending = await asyncio.wait(tasks, timeout=10)
            for task in pending:
                task.cancel()
            if pending:
                await asyncio.gather(*pending, return_exceptions=True)

        # Reyting vazifasi to'xtagandan KEYIN yopamiz — u yuborishning
        # yagona chaqiruvchisi, shuning uchun endi hech kim ulanishni
        # ishlatmayapti. Oldinroq yopsak, oxirgi yuborish yarim yo'lda
        # uzilardi.
        await push.close()

        # Admin boshlagan uzoq vazifalar (ommaviy xabar, yakuniy hisob-kitob)
        # ham tugasin — ular ham shu bazaga yozadi.
        await admin.shutdown()

        await core.checkpoint()   # WAL faylini bazaga yozib qo'yamiz
        await core.close()
        await bot.session.close()
        log.info("To'xtadi.")


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        pass
    # SystemExit ataylab ushlanmaydi — chiqish kodi 1 saqlanib qolsin,
    # aks holda tekshiruvda yiqilgan bot "muvaffaqiyatli tugadi" deb ko'rinadi.
