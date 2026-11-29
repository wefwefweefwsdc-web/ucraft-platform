-- UCraft Camp Bukhara 2026 — ma'lumotlar bazasi tuzilishi
-- Barcha vaqtlar: INTEGER unix epoch (UTC, sekundlarda).

-- ---------------------------------------------------------------- users
CREATE TABLE IF NOT EXISTS users (
    user_id             INTEGER PRIMARY KEY,

    -- Telegram profil nusxasi (har bir harakatda yangilanadi)
    username            TEXT,
    first_name          TEXT    NOT NULL DEFAULT '',
    last_name           TEXT,
    language_code       TEXT,
    is_premium          INTEGER NOT NULL DEFAULT 0,
    has_photo           INTEGER,              -- NULL = tekshirilmagan
    profile_seen_at     INTEGER,

    -- hisob yoshi
    created_at_lower    INTEGER,              -- id_frontier dan ISBOTLANGAN quyi chegara
    account_age_bucket  TEXT    NOT NULL DEFAULT 'unknown',
    age_confidence      TEXT    NOT NULL DEFAULT 'none'
                        CHECK (age_confidence IN ('none','anchor','frontier')),

    -- telefon
    phone_hash          TEXT,                 -- HMAC-SHA256(pepper, E.164)
    phone_cc            TEXT,
    phone_op            TEXT,
    phone_last2         TEXT,
    phone_verified_at   INTEGER,

    -- captcha
    captcha_passed      INTEGER NOT NULL DEFAULT 0,
    captcha_ms          INTEGER,
    captcha_attempts    INTEGER NOT NULL DEFAULT 0,
    captcha_lockouts    INTEGER NOT NULL DEFAULT 0,
    captcha_locked_until INTEGER,

    -- ishonch va moderatsiya
    trust_score         INTEGER NOT NULL DEFAULT 50,
    trust_computed_at   INTEGER,
    trust_detail        TEXT,                 -- JSON: qaysi signal necha ball berdi
    trust_override      INTEGER NOT NULL DEFAULT 0,
    status              TEXT    NOT NULL DEFAULT 'active'
                        CHECK (status IN ('active','flagged','banned')),
    status_reason       TEXT,
    status_changed_at   INTEGER,

    -- tiriklik (sweeper boshqaradi)
    liveness            TEXT    NOT NULL DEFAULT 'unknown'
                        CHECK (liveness IN ('unknown','alive','blocked','deactivated',
                                            'notfound','never_started')),
    liveness_checked_at INTEGER,
    liveness_fail_count INTEGER NOT NULL DEFAULT 0,

    -- obuna (sweeper boshqaradi)
    subs_ok             INTEGER NOT NULL DEFAULT 0,
    subs_missing        TEXT,                 -- JSON ro'yxat
    subs_checked_at     INTEGER,

    -- hayot sikli
    inviter_id          INTEGER REFERENCES users(user_id),
    registered_at       INTEGER NOT NULL,
    last_seen_at        INTEGER,
    heartbeat_at        INTEGER,              -- 24 soatdan keyin qaytib kelgani

    -- keshlar (haqiqat = points_ledger; /recount qayta hisoblaydi)
    points_confirmed    INTEGER NOT NULL DEFAULT 0,
    points_pending      INTEGER NOT NULL DEFAULT 0
);

CREATE UNIQUE INDEX IF NOT EXISTS ux_users_phone
    ON users(phone_hash) WHERE phone_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_users_board  ON users(points_confirmed DESC, registered_at ASC);
CREATE INDEX IF NOT EXISTS ix_users_sweep  ON users(status, liveness_checked_at);
CREATE INDEX IF NOT EXISTS ix_users_status ON users(status);

-- ------------------------------------------------------- referral_codes
CREATE TABLE IF NOT EXISTS referral_codes (
    code        TEXT    PRIMARY KEY,
    owner_id    INTEGER NOT NULL REFERENCES users(user_id),
    created_at  INTEGER NOT NULL,
    active      INTEGER NOT NULL DEFAULT 1,
    killed      INTEGER NOT NULL DEFAULT 0,
    uses        INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS ix_codes_owner ON referral_codes(owner_id, active);

-- ------------------------------------------------------------ referrals
CREATE TABLE IF NOT EXISTS referrals (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    inviter_id       INTEGER NOT NULL REFERENCES users(user_id),
    invitee_id       INTEGER NOT NULL REFERENCES users(user_id),
    code_used        TEXT    REFERENCES referral_codes(code),
    created_at       INTEGER NOT NULL,
    stage            TEXT    NOT NULL DEFAULT 'captcha'
                     CHECK (stage IN ('captcha','subscribe','phone','escrow','settled')),
    status           TEXT    NOT NULL DEFAULT 'pending'
                     CHECK (status IN ('pending','confirmed','suspended','revoked')),
    hold_until       INTEGER,
    confirmed_at     INTEGER,
    suspended_at     INTEGER,
    suspend_reason   TEXT,
    revoked_at       INTEGER,
    revoke_reason    TEXT,
    points           INTEGER NOT NULL DEFAULT 50,
    trust_at_confirm INTEGER,
    checks_passed    INTEGER NOT NULL DEFAULT 0,
    last_check_at    INTEGER,
    epoch            INTEGER NOT NULL DEFAULT 0,
    CHECK (inviter_id <> invitee_id)          -- o'z-o'zini taklif qilish mumkin emas
);

-- Bitta odam faqat BIR MARTA taklif qilinishi mumkin. Bu eski koddagi
-- ikki marta ball berish xatosini butunlay yo'q qiladi.
CREATE UNIQUE INDEX IF NOT EXISTS ux_referrals_invitee ON referrals(invitee_id);
CREATE INDEX IF NOT EXISTS ix_referrals_due      ON referrals(status, hold_until);
CREATE INDEX IF NOT EXISTS ix_referrals_inviter  ON referrals(inviter_id, status);
CREATE INDEX IF NOT EXISTS ix_referrals_time     ON referrals(inviter_id, created_at);

-- --------------------------------------------------------- points_ledger
-- Faqat qo'shiladi. Hech qachon UPDATE yoki DELETE qilinmaydi.
CREATE TABLE IF NOT EXISTS points_ledger (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id     INTEGER NOT NULL REFERENCES users(user_id),
    delta       INTEGER NOT NULL,
    kind        TEXT    NOT NULL
                CHECK (kind IN ('referral_confirm','referral_revoke','admin_adjust',
                                'ban_cascade','unban_restore','bonus')),
    referral_id INTEGER REFERENCES referrals(id),
    epoch       INTEGER NOT NULL DEFAULT 0,
    reason      TEXT,
    actor       TEXT    NOT NULL DEFAULT 'system',
    created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_ledger_user ON points_ledger(user_id, created_at);

-- Bir taklif bir epoch ichida ikki marta yozilmaydi:
-- /ban ni ikki marta bossangiz ham ball ikki marta ayirilmaydi.
CREATE UNIQUE INDEX IF NOT EXISTS ux_ledger_once
    ON points_ledger(referral_id, kind, epoch) WHERE referral_id IS NOT NULL;

-- ---------------------------------------------------------- fraud_events
CREATE TABLE IF NOT EXISTS fraud_events (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id     INTEGER,
    related_id  INTEGER,
    referral_id INTEGER,
    kind        TEXT    NOT NULL,
    severity    INTEGER NOT NULL DEFAULT 1 CHECK (severity BETWEEN 1 AND 5),
    detail      TEXT,
    created_at  INTEGER NOT NULL,
    resolved    INTEGER NOT NULL DEFAULT 0,
    resolution  TEXT
);
CREATE INDEX IF NOT EXISTS ix_fraud_user ON fraud_events(user_id, created_at);
CREATE INDEX IF NOT EXISTS ix_fraud_open ON fraud_events(kind, resolved, severity);

-- ----------------------------------------------------------- id_frontier
-- user_id -> sana egri chizig'i. O'zi kalibrlanadi.
CREATE TABLE IF NOT EXISTS id_frontier (
    day         TEXT    PRIMARY KEY,          -- 'YYYY-MM-DD'
    min_user_id INTEGER NOT NULL,
    max_user_id INTEGER NOT NULL,
    n_seen      INTEGER NOT NULL DEFAULT 0
);

-- ------------------------------------------------------ captcha_attempts
CREATE TABLE IF NOT EXISTS captcha_attempts (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id     INTEGER NOT NULL,
    kind        TEXT    NOT NULL,
    issued_at   INTEGER NOT NULL,
    answered_at INTEGER,
    ms          INTEGER,
    correct     INTEGER
);
CREATE INDEX IF NOT EXISTS ix_captcha_user ON captcha_attempts(user_id, issued_at);

-- ---------------------------------------------------------- sweeper_runs
CREATE TABLE IF NOT EXISTS sweeper_runs (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    kind        TEXT    NOT NULL,
    started_at  INTEGER NOT NULL,
    finished_at INTEGER,
    scanned     INTEGER NOT NULL DEFAULT 0,
    changed     INTEGER NOT NULL DEFAULT 0,
    errors      INTEGER NOT NULL DEFAULT 0,
    rate_used   REAL,
    notes       TEXT
);

-- -------------------------------------------------------------------- kv
CREATE TABLE IF NOT EXISTS kv (
    k TEXT PRIMARY KEY,
    v TEXT NOT NULL
);
