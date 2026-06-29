-- ─── Email 2FA ───────────────────────────────────────────────────────────────
ALTER TABLE users ADD COLUMN IF NOT EXISTS two_fa_enabled BOOLEAN NOT NULL DEFAULT FALSE;

-- Stores a short-lived pending token + 6-digit code for mid-login 2FA verification.
-- pending_token is returned to the browser instead of a real session; the browser
-- exchanges it + the code for a real session via POST /auth/2fa/verify.
CREATE TABLE IF NOT EXISTS two_fa_codes (
    id            UUID      PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id       UUID      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    pending_token VARCHAR(128) NOT NULL UNIQUE,
    code          CHAR(6)   NOT NULL,
    expires_at    TIMESTAMPTZ NOT NULL DEFAULT NOW() + INTERVAL '10 minutes',
    used          BOOLEAN   NOT NULL DEFAULT FALSE
);
CREATE INDEX IF NOT EXISTS idx_two_fa_codes_pending ON two_fa_codes(pending_token);

-- ─── Password reset ───────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS password_reset_tokens (
    id         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token      VARCHAR(128) NOT NULL UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ NOT NULL DEFAULT NOW() + INTERVAL '1 hour',
    used       BOOLEAN     NOT NULL DEFAULT FALSE
);
CREATE INDEX IF NOT EXISTS idx_prt_token ON password_reset_tokens(token);
