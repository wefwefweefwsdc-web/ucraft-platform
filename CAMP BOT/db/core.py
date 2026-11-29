"""Bitta uzoq yashaydigan SQLite ulanishi.

Eski botda har bir so'rov uchun yangi ulanish ochilardi — bu sekin ham,
xavfli ham edi (ikki ulanish bir vaqtda o'qib-yozsa, ball ikki marta
qo'shilishi mumkin). Bu yerda ulanish bitta va yozish amallari
`transaction()` orqali navbatga qo'yiladi.

Qoida:
  • O'qish  -> fetchone / fetchall / fetchval  (istalgan joyda)
  • Yozish  -> `async with transaction() as c:`  ichida  c.execute(...)
  • Bitta qatorlik yozish -> write(...)
  • `transaction()` ichida yana `transaction()` yoki `write()` CHAQIRMANG.
"""
from __future__ import annotations

import asyncio
import contextlib
import logging
from typing import Any, AsyncIterator, Sequence

import aiosqlite

import config

log = logging.getLogger(__name__)

SCHEMA_PATH = config.BASE_DIR / "db" / "schema.sql"

_conn: aiosqlite.Connection | None = None
_write_lock = asyncio.Lock()

Params = Sequence[Any]


# ------------------------------------------------------------------ ulanish
async def init() -> aiosqlite.Connection:
    """Bazani ochadi, PRAGMA'larni o'rnatadi va jadvallarni yaratadi."""
    global _conn
    if _conn is not None:
        return _conn

    config.DB_PATH.parent.mkdir(parents=True, exist_ok=True)

    # isolation_level=None -> avtomatik commit; tranzaksiyalarni o'zimiz boshqaramiz.
    c = await aiosqlite.connect(config.DB_PATH, isolation_level=None)
    c.row_factory = aiosqlite.Row

    # WAL: sayt uchun JSON yozuvchi bot yozayotganda ham o'qiy oladi.
    await c.execute("PRAGMA journal_mode=WAL")
    await c.execute("PRAGMA foreign_keys=ON")
    await c.execute("PRAGMA synchronous=NORMAL")
    await c.execute("PRAGMA busy_timeout=5000")
    await c.execute("PRAGMA temp_store=MEMORY")

    await c.executescript(SCHEMA_PATH.read_text(encoding="utf-8"))

    _conn = c
    log.info("Baza ochildi: %s", config.DB_PATH)
    return c


def conn() -> aiosqlite.Connection:
    if _conn is None:
        raise RuntimeError("Baza ochilmagan — avval db.core.init() ni chaqiring.")
    return _conn


async def close() -> None:
    global _conn
    if _conn is None:
        return
    with contextlib.suppress(Exception):
        await _conn.execute("PRAGMA wal_checkpoint(TRUNCATE)")
    with contextlib.suppress(Exception):
        await _conn.close()
    _conn = None
    log.info("Baza yopildi.")


# -------------------------------------------------------------- tranzaksiya
@contextlib.asynccontextmanager
async def transaction() -> AsyncIterator[aiosqlite.Connection]:
    """Yozish tranzaksiyasi. Xato bo'lsa hammasi bekor qilinadi.

    BEGIN IMMEDIATE — yozish qulfi darrov olinadi, keyinroq "upgrade"
    paytidagi SQLITE_BUSY holati umuman yuzaga kelmaydi.
    """
    async with _write_lock:
        c = conn()
        await c.execute("BEGIN IMMEDIATE")
        try:
            yield c
        except BaseException:
            with contextlib.suppress(Exception):
                await c.execute("ROLLBACK")
            raise
        else:
            await c.execute("COMMIT")


async def write(sql: str, params: Params = ()) -> int:
    """Bitta yozish amali. O'zgargan qatorlar sonini qaytaradi."""
    async with transaction() as c:
        cur = await c.execute(sql, params)
        return cur.rowcount


async def write_many(sql: str, rows: Sequence[Params]) -> None:
    if not rows:
        return
    async with transaction() as c:
        await c.executemany(sql, rows)


@contextlib.asynccontextmanager
async def snapshot() -> AsyncIterator[None]:
    """Bir necha o'qish orasiga yozuv tushmasligini kafolatlaydi.

    Ichkarida odatdagi `fetchone`/`fetchall` ishlatiladi — o'zgarish
    shundaki, blok davomida hech kim yoza olmaydi.

    Nega kerak: `leaderboard.json` da reyting va umumiy sonlar ikki
    alohida so'rovdan yig'iladi. Ular orasida `await` bor, ya'ni o'sha
    payt boshqa vazifa ball yozib ulgurishi mumkin — natijada saytda
    "10 ta taklif" deb turadi-yu, ro'yxatdagi ballar 11 tasini
    ko'rsatadi. Sayt ochiq, uni odamlar skrinshot qiladi.

    Faqat qisqa o'qishlar uchun: blok davomida BUTUN bot yoza olmaydi.
    """
    async with _write_lock:
        yield


# ------------------------------------------------------------------- o'qish
async def fetchone(sql: str, params: Params = ()) -> aiosqlite.Row | None:
    async with conn().execute(sql, params) as cur:
        return await cur.fetchone()


async def fetchall(sql: str, params: Params = ()) -> list[aiosqlite.Row]:
    async with conn().execute(sql, params) as cur:
        return list(await cur.fetchall())


async def fetchval(sql: str, params: Params = (), default: Any = None) -> Any:
    row = await fetchone(sql, params)
    if row is None:
        return default
    value = row[0]
    return default if value is None else value


# --------------------------------------------------------------- kalit-qiymat
async def kv_get(key: str, default: str | None = None) -> str | None:
    return await fetchval("SELECT v FROM kv WHERE k=?", (key,), default)


async def kv_set(key: str, value: Any) -> None:
    await write(
        "INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v=excluded.v",
        (key, str(value)),
    )


async def kv_set_in(c: aiosqlite.Connection, key: str, value: Any) -> None:
    """kv_set, lekin ochiq tranzaksiya ichida."""
    await c.execute(
        "INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v=excluded.v",
        (key, str(value)),
    )


async def kv_get_int(key: str, default: int | None = None) -> int | None:
    raw = await kv_get(key)
    if raw is None:
        return default
    try:
        return int(raw)
    except ValueError:
        return default


async def kv_setdefault_int(key: str, value: int) -> int:
    """Kalit bo'lmasa yozadi. Har doim amaldagi qiymatni qaytaradi."""
    existing = await kv_get_int(key)
    if existing is not None:
        return existing
    await kv_set(key, value)
    return value


# ---------------------------------------------------------------- xizmatchi
async def checkpoint() -> None:
    """WAL faylini asosiy faylga ko'chiradi (zaxira nusxa olishdan oldin)."""
    async with _write_lock:
        await conn().execute("PRAGMA wal_checkpoint(TRUNCATE)")


async def integrity_ok() -> bool:
    return (await fetchval("PRAGMA quick_check", (), "")) == "ok"
