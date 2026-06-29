-- Enable UUID generation
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ─── Users ───────────────────────────────────────────────────────────────────
CREATE TABLE users (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    username        VARCHAR(50)  UNIQUE NOT NULL,
    password_hash   VARCHAR(255) NOT NULL,
    email           VARCHAR(255) UNIQUE,
    phone           VARCHAR(30),
    theme           VARCHAR(10)  NOT NULL DEFAULT 'light' CHECK (theme IN ('light','dark')),
    created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    last_active_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- ─── Sessions ────────────────────────────────────────────────────────────────
CREATE TABLE sessions (
    id          UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     UUID         NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token       VARCHAR(128) NOT NULL UNIQUE,
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    expires_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW() + INTERVAL '30 days'
);
CREATE INDEX idx_sessions_token   ON sessions(token);
CREATE INDEX idx_sessions_user_id ON sessions(user_id);

-- ─── Login rate limiting ─────────────────────────────────────────────────────
-- Stores each failed attempt so we can count them in a rolling window.
CREATE TABLE login_attempts (
    id           UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    identifier   VARCHAR(255) NOT NULL,   -- username attempted
    ip_address   INET,
    attempted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_login_attempts_identifier ON login_attempts(identifier, attempted_at);
CREATE INDEX idx_login_attempts_ip         ON login_attempts(ip_address, attempted_at);

-- ─── Journal entries ─────────────────────────────────────────────────────────
-- Each "day" is one entry. No date is ever surfaced to the user.
-- entry_number is the user-facing sequential number (1, 2, 3 …).
CREATE TABLE entries (
    id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id       UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    entry_number  INTEGER     NOT NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_edited_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE(user_id, entry_number)
);
CREATE INDEX idx_entries_user_id ON entries(user_id, created_at DESC);

-- Which 3 prompts were randomly chosen for this entry
CREATE TABLE entry_prompts (
    entry_id     UUID        NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
    question_key VARCHAR(30) NOT NULL,
    PRIMARY KEY (entry_id, question_key)
);

-- One row per prompt answered (user may answer more than the 3 featured ones)
CREATE TABLE entry_responses (
    id           UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    entry_id     UUID        NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
    question_key VARCHAR(30) NOT NULL,
    content      TEXT        NOT NULL DEFAULT '',
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE(entry_id, question_key)
);

-- ─── Fruits for Thoughts ─────────────────────────────────────────────────────
CREATE TABLE ffts (
    id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    content     TEXT        NOT NULL,
    votes       INTEGER     NOT NULL DEFAULT 0,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    -- author can permanently delete within 2 weeks
    deleted_at  TIMESTAMPTZ
);
CREATE INDEX idx_ffts_user_id    ON ffts(user_id, created_at DESC);
CREATE INDEX idx_ffts_votes      ON ffts(votes);

-- Tracks each user's vote on each FFT (prevents double-voting)
CREATE TABLE fft_votes (
    user_id  UUID    NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    fft_id   UUID    NOT NULL REFERENCES ffts(id)  ON DELETE CASCADE,
    vote     SMALLINT NOT NULL CHECK (vote IN (-1, 1)),
    voted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, fft_id)
);

-- Tracks cooldown windows per user
CREATE TABLE fft_cooldowns (
    user_id          UUID        PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    last_mailed_at   TIMESTAMPTZ,   -- when they last submitted FFTs
    last_received_at TIMESTAMPTZ    -- when they last pulled their 5
);

-- Which 5 FFTs a user was shown in their last receive session (no repeats)
CREATE TABLE fft_received (
    user_id    UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    fft_id     UUID        NOT NULL REFERENCES ffts(id)  ON DELETE CASCADE,
    received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, fft_id)
);

-- ─── Cleanup: purge expired login attempts periodically ──────────────────────
-- The backend cron job does this; index makes the WHERE fast.
CREATE INDEX idx_login_attempts_time ON login_attempts(attempted_at);
