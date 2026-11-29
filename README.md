# UCraft — ucraft.uz

The production website and Telegram tooling for **UCraft**, a youth education organisation in
Uzbekistan. One Next.js codebase runs three live programmes in three languages (Uzbek, Russian,
English):

- **Bukhara Camp 2026.** A four-day leadership camp, with multi-step applications for three funding
  tracks, fee-receipt upload and a binding public offer.
- **Camp referral contest.** A Python Telegram bot that ran the camp's invite-a-friend contest, with
  an anti-fraud engine and a live leaderboard on the site.
- **Grant Fest.** A paid online programme. Registration and Click payment happen on the site, and a
  Telegram bot delivers access to a private group.

> Built for a real client, and used by real applicants and payers.

---

## Highlights

### Applications (Bukhara Camp)
- **One spec per form, everything else derived.** Each funding track (fully, partially, self-funded)
  is described once as data in `src/forms/`. The Zod schema, the UI, the review step and the
  Google-Sheet row are all generated from it, and the same validator runs in the browser and in
  `/api/apply`.
- Drafts autosave locally, a progress rail and review step come before submission, and every
  validation message is translated.
- **Delivery that degrades gracefully.** Each application becomes a Google-Sheets row, signed with a
  hand-rolled service-account JWT (no `googleapis` dependency), and a Telegram alert. If Sheets is
  down, the alert is flagged `NEEDS MANUAL ENTRY` so nothing is lost.
- Applicants upload the fee receipt, and a sweeper reports "paid but never submitted" receipts.
- Rate limiting is keyed by IP only, on purpose. Uzbek mobile carriers use carrier-grade NAT, so a
  per-phone limit would lock out the very applicants the camp is for.

### Grant Fest (payments + Telegram access)
- **Click SHOP-API integration.** `/api/click/prepare` and `/api/click/complete` check Click's md5
  signatures with constant-time comparison. Every policy refusal (deadline, already paid) happens in
  Prepare, before money moves, as Click's protocol requires. A registration counts as paid **only**
  after a signed Complete callback, never because the user reached the return page.
- **A crash-safe store with no database.** Registrations live in an append-only JSONL log that is
  fsynced before Click gets its answer and replayed into memory at start-up. A write that changes a
  transaction and a registrant together is one line, so it is atomic, and a torn final line is
  dropped whole.
- **Webhook bot.** Links a Telegram account to a registration through a signed deep link, then
  issues personal one-time invite links to the private group. It tracks who joined through which
  link and alerts admins if the bot's rights in the group change.
- **Admin panel.** Password-protected and rate-limited. Admins can search, act on registrations and
  export CSV, with a guard against spreadsheet formula injection.

### Referral contest bot (`CAMP BOT/`)
Python 3, aiogram 3, aiosqlite. It was built after the previous year's contest was won with mass
fake accounts that deleted themselves after the prizes were handed out.
- **Append-only points ledger.** Every award and clawback is its own row, so points from an account
  deleted later can be traced and revoked.
- **Anti-fraud engine** (`antifraud/`).
  - Signals are combined into a 0–100 trust score.
  - Account age is estimated from Telegram's increasing user IDs, calibrated against roughly 12,000
    real IDs from the previous contest.
  - The bot watches how fast each referrer brings people in, and spots clusters of accounts created
    minutes apart.
  - Liveness probes tell "left the channel" apart from "account deleted".
  - No single signal can disqualify anyone, and a viral burst of real referrals is never punished.
- **Background sweeper.** Re-checks every referral throughout the contest, then makes a final 100%
  verification pass before winners are settled.
- Every 60 seconds the bot pushes the leaderboard to the site, signed with a shared key. The site
  never calls the bot.

### Engineering
- **845 tests** across 27 suites (Vitest). They cover the form specs, the Click signing and callback
  state machine, the store's crash recovery, the bot's update handling, CSV export and the admin
  guard.
- **Secret hygiene enforced by tooling.** `scripts/check-secrets.mjs` searches sources, build output
  and every tracked file for real secret values. It fails the deploy if a secret is found, if a
  `.env` file would be shipped, or if client JavaScript references a server-only variable.
- **Two deploy targets, both documented.**
  - A VPS: nginx, systemd and a standalone Next bundle (`deploy/`).
  - Railway: a multi-stage Dockerfile on a persistent volume, deployed by
    `scripts/railway-deploy.mjs` from an allowlisted staging directory.
- Payment tutorial videos are oEmbed-checked before each deploy, so a deleted YouTube guide is
  caught before visitors see it.

## Stack

| | |
| --- | --- |
| **Web** | Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS v4, Framer Motion |
| **Forms & i18n** | React Hook Form, Zod, next-intl (uz / ru / en) |
| **Integrations** | Click SHOP-API, Telegram Bot API (webhook and long polling), Google Sheets API |
| **Bot** | Python 3, aiogram 3, aiosqlite, aiohttp |
| **Tooling** | Vitest, sharp (image pipeline), Docker, Railway, nginx, systemd |

## Repository layout

```
src/
  app/[locale]/         pages: home, apply/[slug], payment, offer, leaderboard, grantfest/…
  app/api/              apply, receipt, leaderboard, click/{prepare,complete}, grantfest/…
  forms/                form specs (single source of truth) + schema builder
  lib/                  sheets, telegram, rate limiting, drafts, receipts
  lib/grantfest/        store, Click, bot, fulfilment, admin auth, CSV
  messages/{uz,ru,en}/  translations
  components/           UI, by feature
CAMP BOT/               referral-contest Telegram bot (Python)
scripts/                image optimisation, secret scan, deploy, bot setup, Click simulator
deploy/                 nginx + systemd + deploy script + operations guide
```

## Running locally

```bash
npm install
cp .env.example .env.local   # fill in what you need; every variable is documented there
npm run dev                  # http://localhost:3000
npm test                     # Vitest
npm run typecheck
```

The pages run without credentials. The endpoints that need an integration refuse with a clear error
until it is configured. `npm run click:simulate` plays Click's part against your dev server. It sends
signed Prepare and Complete callbacks, including a failed charge, so the payment flow can be tested
without a card.

The bot:

```bash
cd "CAMP BOT"
python -m venv .venv && .venv/Scripts/activate   # or source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
python bot.py
```

## Notes

- No credentials, applicant data or registrations are in this repository. Secrets live in
  environment variables, and personal data lives on the server's volume. Both are kept out of git by
  `.gitignore`.
- `ommaviy-oferta-uz.pdf` is the camp's public offer, as published on the site.
