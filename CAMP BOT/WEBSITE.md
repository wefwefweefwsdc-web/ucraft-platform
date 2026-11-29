# Leaderboard contract — for the website

**Read this before writing any website code.** The bot already produces everything
the site needs. Do not query the database, do not add a bot API — just consume this
one file.

Produced by: `leaderboard.py` (`run_forever`), rewritten **every 60 seconds**.

---

## Transport — RESOLVED: the bot pushes, the site never pulls

The bot writes `data/leaderboard.json` locally **and then POSTs the same content to
the site**. `push.py` does this immediately after every successful file write, i.e.
every 60 seconds.

```
POST https://ucraft.uz/api/leaderboard
content-type:      application/json; charset=utf-8
x-leaderboard-key: <shared secret>
body:              the JSON described below, minified
```

What the site must do:

- **Accept POST only.** Reject any request whose `x-leaderboard-key` does not match
  the shared secret. Answer `2xx` on success — the bot treats anything else as a
  failure and logs it.
- **Cache the last good body in the running process** and render from that. A restart
  starts with an empty cache; the next push arrives within 60 s, so the page needs a
  real empty state for that window.
- **Never expose `standings`** (see below).

Direction is one-way by design: the bot opens no port, the site never reaches the bot
and never touches the database. The local file is kept as the fallback and the local
record — it is written even when the push fails.

Two operational notes:

- The shared secret lives in `.env` as `WEBSITE_PUSH_KEY` on the bot side and must be
  set to the identical value on the site. It is never logged.
- The push is a single request carrying the whole payload, and the payload is bigger
  than it looks: one `standings` entry costs ~70 bytes in ASCII and more with Cyrillic
  names, so at the `STANDINGS_SIZE` cap of 5000 a full push is **~350–550 KB**. If a
  reverse proxy caps request bodies (nginx defaults to a few hundred KB), that cap must
  be larger than that or the push fails with `413` and the site silently stops updating.
  Budget for 2 MB; the site's own route rejects anything past that.

---

## Schema

Every field is always present. `leaderboard` may be `[]`. Encoding is UTF-8,
`ensure_ascii=false` — Cyrillic and Uzbek Latin appear as real characters.

```jsonc
{
  "updated_at": 1787305168,          // int, Unix epoch UTC — when this file was written
  "contest_ends_at": 1787590800,     // int, Unix epoch UTC — 24.08.2026 22:00 Tashkent
  "contest_open": true,              // bool — false after the deadline passes
  "prize_places": 8,                 // int — TOP 8 win; draw the cut-off line here
  "points_per_referral": 50,         // int
  "total_participants": 2,           // int — everyone registered, not just scorers
  "total_confirmed_referrals": 0,    // int — confirmed referrals only
  "leaderboard": [
    {
      "rank": 1,                     // int, 1-based, already computed — do not re-sort
      "name": "Azamat B.",           // string, ≤40 chars, surname already masked
      "points": 850,                 // int — CONFIRMED points only
      "referrals": 17                // int — confirmed referrals by this person
    }
  ],
  "standings": {                     // object — SERVER-SIDE ONLY, see the warning
    "UC7K2M9Q": {                    // key: an invite code, always /^UC[23456789A-HJ-NP-Z]{6}$/
      "rank": 42,                    // int ≥ 1, same ordering as `leaderboard`,
                                     //   or NULL — registered, nothing confirmed yet
      "points": 150,
      "referrals": 3,
      "name": "Azamat B."            // masked exactly like a `leaderboard` name
    }
  }
}
```

### `standings` — how to use it, and how not to

The bot's "Liderlar" button links to `<page>?me=UC7K2M9Q`, where the code is the
visitor's own invite code. `standings` is what turns that code into a rank without the
site ever querying the bot.

- **Resolve exactly one code per request** — the one in the query string, uppercased
  and trimmed (`code.strip().upper()`), and render only that person's entry.
- **`rank: null` and a missing key are different answers, and the page must say
  different things.** `rank: null` means the code is real and that person has no
  confirmed referrals yet — at the start of the contest this is nearly everybody, so
  it is the *normal* case, not an edge case. Say "you are not on the board yet" and
  what one confirmed invite is worth. A key that is absent altogether means the code
  is unknown or killed; that is the only case where it is fair to suggest the person
  may have mistyped it. Telling somebody who arrived by tapping the bot's own button
  that their code does not exist is the worst answer this page can give, and it is
  what happens if these two are collapsed into one branch.
- **Neither is an error.** Render the ordinary board underneath in both cases — never
  an error page.
- **One person can own several codes**; all of them map to the same entry, so whichever
  link they clicked lands on their own row.
- Capped at `STANDINGS_SIZE` (5000) people, ordered like the board. Everyone is in it,
  scored or not, but the order puts scored people first — so if the cap is ever reached
  it drops unscored people first and never anyone who is actually on the board. Past
  the cap the key is absent, which is the one case where "unknown code" is shown to
  somebody real. It needs 5000 participants to happen.
- Ranks here and in `leaderboard` come from one ordered query inside one database
  snapshot, so the first 100 always agree. Do not recompute either.

> **⚠️ Never serve this map wholesale.** It is a code → real-person oracle for the whole
> participant list. Do not add a GET that returns it, do not pass it into a client
> component, do not embed it in the HTML. It stays in server memory; only the single
> resolved entry reaches the browser.

**All timestamps are Unix epoch UTC.** The campaign timezone is **Asia/Tashkent
(UTC+5)**, which has no DST. Render with a fixed +5 offset — do not use the
visitor's local timezone, or an Uzbek user abroad sees the wrong deadline.

---

## Guarantees the bot already makes — do not re-implement these

- **Confirmed points only.** There is no waiting period any more — not for a normal
  referral and not for a suspicious one. There is no captcha either — it was
  removed. A referral is confirmed as soon as the invitee has joined all three
  channels, which in practice means a few seconds. Anything not yet confirmed — someone who opened the
  link but never finished — is absent from this file. Never display pending points
  on the site.
- **Confirmed is not final.** The sweeper keeps re-checking confirmed referrals
  until settlement and revokes points when an account is deleted or unsubscribes,
  so a total can go *down* between two pushes. Do not present a number as settled
  before **25.08.2026 00:00 Tashkent**.
- **Ranks are pre-computed.** Order is `points DESC, registered_at ASC, user_id ASC`
  — earlier joiner wins a tie. Render `rank` as given; re-sorting client-side will
  break ties differently and disagree with the bot.
- **Banned users are excluded**, and anyone with 0 points is excluded. So
  `len(leaderboard) < total_participants` is normal, not a bug.
- **Names are already masked** to `"Firstname L."` and HTML-escaped is *not* applied —
  escape on render. A name may be `"@username"` or `"Ishtirokchi"` if the person set
  no first name.
- **Max 100 entries** (`LEADERBOARD_SIZE`). There is no pagination.
- **Writes are atomic** (`fsync` + `os.replace`). A reader never sees a partial file.
  No lock or retry logic is needed on the read side.

## Things that will bite you

- **The data can be stale.** If the bot is stopped, no pushes arrive, `updated_at`
  freezes, and the cached body stays valid-looking. Show a "yangilandi HH:MM" line,
  and if `now - updated_at > 300`, show a soft warning instead of pretending it's live.
- **`leaderboard: []` is the normal state right now** — nobody has confirmed points
  yet. Design the empty state; don't let it render as a broken table.
- **Ranks move.** The anti-fraud sweeper revokes points from dead accounts, so a
  person can go *down*. Do not cache ranks or claim they are final.
- **After `contest_open` flips to false**, the list is still not final until the
  settlement sweep runs at **25.08.2026 00:00 Tashkent**. Until then, label the page
  "dastlabki natijalar", not "g'oliblar".
- **Nothing to poll.** New data arrives on its own every 60 s. Do not add a timer that
  refetches; there is no endpoint to refetch from.

## Suggested page

Header: `total_participants`, `total_confirmed_referrals`, and a live countdown to
`contest_ends_at`. Table: rank · name · referrals · points. A visible divider after
rank `prize_places` (8) so people can see the cut-off. Footer: last-updated time and
a link back to `@ucraftcampbot`.
