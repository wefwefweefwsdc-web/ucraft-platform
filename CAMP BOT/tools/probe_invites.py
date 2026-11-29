"""Read-only render check for the paginated admin invite browser.

Copies the live DB to a throwaway file (online backup, `mode=ro` source —
never touches `camp.db`), points `DB_PATH` at the copy, then calls the real
`_screen_board` / `_screen_invites` / `_screen_user` and prints what an admin
would actually see. No Bot object is created, so no second poller can start.

    python3 tools/probe_invites.py [user_id]
"""
from __future__ import annotations

import asyncio
import os
import sqlite3
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)                # `tools/` dan ishga tushirilganda kerak

PROBE = "/tmp/probe_invites.db"
SRC = os.path.join(ROOT, "data", "camp.db")

src = sqlite3.connect(f"file:{SRC}?mode=ro", uri=True)
dst = sqlite3.connect(PROBE)
src.backup(dst)
dst.close()
src.close()

os.environ["DB_PATH"] = PROBE           # absolute -> wins over BASE_DIR/...

from db import core, referrals                      # noqa: E402
from handlers import admin                          # noqa: E402

UID = int(sys.argv[1]) if len(sys.argv) > 1 else 123456789
BAR = "=" * 72


def show(title, text, markup):
    print(f"\n{BAR}\n{title}   [{len(text)} chars]\n{BAR}")
    print(text)
    for row in markup.inline_keyboard:
        print("  " + " | ".join(f"[{b.text} -> {b.callback_data}]" for b in row))


async def main() -> None:
    await core.init()
    counts = await referrals.counts(UID)
    print("SQL counts:", counts, "sum =", sum(counts.values()))

    _, markup = await admin._screen_board(0)
    print("\nboard row-1 button ->", markup.inline_keyboard[0][0].callback_data)

    for mode, name in ((0, "HAMMASI"), (1, "CONFIRMED"), (2, "PENDING")):
        text, mk = await admin._screen_invites(UID, 0, mode)
        show(f"filter={mode} ({name}) offset=0", text, mk)

        total = admin._filter_total(counts, mode)
        icons = [ln.split()[1][:2] for ln in text.split("\n")
                 if ln.startswith("<b>") and "." in ln[:8] and "Takliflari" not in ln]
        print(f"  -> total={total}  statuses on page: {sorted(set(icons))}")

        last = ((max(total, 1) - 1) // 10) * 10
        t2, _ = await admin._screen_invites(UID, last, mode)
        print(f"  -> last page (offset {last}): "
              f"{[l for l in t2.split(chr(10)) if 'Takliflari' in l]}")
        t3, _ = await admin._screen_invites(UID, 99999, mode)
        print(f"  -> clamped from 99999: "
              f"{[l for l in t3.split(chr(10)) if 'Takliflari' in l]}")

    # 3-ekran: filtr orqaga qaytishda saqlanadimi
    rows = await referrals.for_inviter(UID, statuses=("confirmed",), limit=1)
    if rows:
        iid = int(rows[0]["invitee_id"])
        text, mk = await admin._screen_user(iid, UID, 20, 1)
        show("user card, back-filter=1", text, mk)

    # eski tugmalar (filtrsiz) hali ham o'qiladimi
    print(f"\n{BAR}\nold callback parsing\n{BAR}")
    for raw, n_new, n_old in (("123:0", 3, 2), ("123:0:1", 3, 2),
                              ("1:2:3", 4, 3), ("1:2:3:2", 4, 3)):
        p = admin._ints(raw, n_new) or admin._ints(raw, n_old)
        print(f"  {raw:<12} -> {p}")

    await core.close()
    os.remove(PROBE)
    print("\nprobe db removed")


asyncio.run(main())
