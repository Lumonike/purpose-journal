# Architecture

How the Purpose Journal works, end to end.

---

## System overview

```
Browser (React SPA — compiled static files)
        │  fetch()
        ▼
  nginx (port 5173 externally → port 80 inside container)
        │  serves /dist for frontend assets
        │  (API calls go directly to backend; no nginx proxy)
        ▼
  Express backend (Node.js, port 3001)
        │  SQL queries
        ▼
  PostgreSQL 16 (Docker internal network, port 5432)
```

The frontend Dockerfile has three stages: `dev` (Vite dev server), `build` (runs `vite build`), and `prod` (nginx Alpine serving the compiled `/dist`). Docker Compose uses the `prod` target. All code changes require `docker compose up --build` — there is no hot-reload in the Docker environment.

---

## Authentication flow

```
User types username + password
        │
        ▼
POST /auth/login
  ├─ Count failed attempts in last 15 min for that username (login_attempts table)
  ├─ If ≥ 10 → 429 Too Many Requests
  ├─ Fetch user row by username
  ├─ verifyPassword(hash, plaintext, userId):
  │     if hash starts with $2b$/$2a$ → bcrypt.compare (legacy)
  │       on success → silently re-hash with Argon2id and UPDATE users
  │     else → argon2.verify
  ├─ On failure → record attempt, return generic 401
  └─ On success (no 2FA) → INSERT into sessions, return {token}
        │
        ▼ (if 2FA enabled)
  ├─ INSERT into two_fa_codes (pending_token + 6-digit code, 10-min TTL)
  ├─ Email code to user
  └─ Return {requires_2fa: true, pending_token}
        │
        ▼
POST /auth/2fa/verify  {pending_token, code}
  └─ Validate code, INSERT into sessions, return {token}
        │
        ▼
Browser stores token in localStorage as "pj_token"
Every subsequent request: Authorization: Bearer <token>
        │
        ▼
requireAuth middleware
  ├─ Reads token from header
  ├─ Joins sessions + users WHERE token = ? AND expires_at > NOW()
  ├─ If not found → 401
  └─ Attaches req.user = {user_id, username, theme}
       Also bumps users.last_active_at = NOW()
```

Sessions expire after 30 days. Logout deletes the session row — the token is immediately dead.

**Password hashing**: All new passwords use Argon2id (64 MiB memory, 3 iterations, parallelism 1). Legacy bcrypt hashes (`$2b$`/`$2a$` prefix) are detected at login time and transparently upgraded to Argon2id on the first successful login. No user action required.

---

## Entry lifecycle

```
User opens the app
        │
        ▼
GET /entries/current
  ├─ Find the newest entry for this user
  ├─ Is it < 18 hours old?
  │     YES → load and return it
  │     NO  → create a new entry (new entry_number, pick 3 new prompts)
  └─ Return: {id, entry_number, featured_prompts, all_questions, responses}
        │
        ▼
Browser shows 3 featured prompts open, rest collapsed

User types in a textarea
        │ debounce 800ms
        ▼
PUT /entries/:id  {question_key, content}
  └─ encrypt(content) → store in entry_responses
```

**Entry encryption**: Content is encrypted with AES-256-GCM before being stored in the database. The key comes from `ENTRY_ENCRYPTION_KEY` (32 bytes, provided as 64 hex chars). Stored format: `$enc$<iv_b64>:<tag_b64>:<ciphertext_b64>`. Entries saved before encryption was enabled are stored as plaintext and are returned as-is — the decrypt function passes them through unchanged.

**Prompt rotation**: When creating a new entry, the backend picks 3 random questions from the available pool, excluding those featured in the previous entry.

Entries are numbered sequentially per user (1, 2, 3 …). The number is the only label — no dates are ever surfaced in the UI.

---

## Fruits for Thoughts (FFT) flow

```
User opens FFT modal
        │
        ▼
GET /fft/cooldown
  └─ Returns {mailCooldownMs, receiveCooldownMs, hasMailed}
     mailCooldownMs: ms until next mail allowed (0 = can mail now)
     receiveCooldownMs: ms until current 5-FFT window expires

── Mail path ──────────────────────────────────────────────────
User writes 1–2 thoughts (≤ 500 chars each, ≤ 2 total)
        │
        ▼
POST /fft/mail  {thoughts: ["...", "..."]}
  ├─ Check mailCooldownMs — if > 0 → 429
  ├─ INSERT into ffts (one row per thought)
  └─ UPDATE fft_cooldowns SET last_mailed_at = NOW()
        │
        ▼ (modal immediately calls GET /fft/receive)

── Receive path ───────────────────────────────────────────────
GET /fft/receive
  ├─ If receiveCooldownMs > 0 (within 12h window):
  │     Return the same 5 FFTs stored in fft_received + resetMs
  │
  └─ Otherwise (new receive session, requires having mailed):
        ├─ Fetch all FFTs WHERE deleted_at IS NULL AND votes >= -2
        ├─ Weighted random selection (5 without replacement):
        │     weight_i = sqrt(max(0, votes_i + 2))
        ├─ DELETE old fft_received for this user, INSERT the 5 new ones
        ├─ UPDATE fft_cooldowns SET last_received_at = NOW()
        └─ Return {ffts: [...], resetMs}

── Vote path ──────────────────────────────────────────────────
User clicks ↑ or ↓ on one of the 5 shown FFTs
        │
        ▼
POST /fft/vote  {fft_id, vote}
  ├─ Verify fft_id is in fft_received for this user
  ├─ If same vote already exists → DELETE vote, subtract from ffts.votes (toggle off)
  ├─ If opposite vote exists → UPDATE vote, adjust ffts.votes by ±2 (direction change)
  └─ If no vote → INSERT vote, add to ffts.votes
```

The voted direction is shown with a colored tinted background on the vote button. Votes are changeable — clicking the same direction toggles the vote off; clicking the opposite direction switches it.

**Why `sqrt(votes + 2)`?**
The `+2` baseline gives every FFT a starting weight of `sqrt(2) ≈ 1.41` even at zero votes, preventing new thoughts from being excluded. The square root keeps growth sub-linear — a 9998-vote thought is ~35× more likely than a 6-vote thought, not 1666×. Community signal matters without drowning out fresh voices.

The 12-hour receive window means users see the same 5 FFTs on re-open until the window resets. After reset, submitting new FFTs is required to receive again.

---

## Database schema

```
users
  id (UUID PK)
  username (unique)
  password_hash
  email (nullable, unique)
  phone (nullable)
  theme ('light'|'dark', DEFAULT 'light' in SQL; register always sets 'dark')
  two_fa_enabled (boolean, DEFAULT false)
  created_at
  last_active_at

sessions
  id, user_id → users, token (unique, 128 chars), created_at, expires_at (+30 days)

login_attempts
  id, identifier (username), ip_address, attempted_at

two_fa_codes
  id, user_id → users, pending_token (unique), code (6 chars), expires_at (+10 min), used

password_reset_tokens
  id, user_id → users, token (unique), created_at, expires_at (+1 hour), used

entries
  id, user_id → users, entry_number (unique per user), created_at, last_edited_at

entry_prompts
  entry_id → entries, question_key   (3 rows per entry)

entry_responses
  id, entry_id → entries, question_key (unique per entry), content (AES-256-GCM encrypted), updated_at

ffts
  id, user_id → users, content, votes (int DEFAULT 0), created_at, deleted_at (nullable)

fft_votes
  user_id → users, fft_id → ffts, vote (-1|1), voted_at   (PK: user_id + fft_id)

fft_cooldowns
  user_id → users (PK), last_mailed_at, last_received_at

fft_received
  user_id → users, fft_id → ffts, received_at   (PK: user_id + fft_id)
  (stores the 5 FFTs for the current 12h window; overwritten each new receive session)
```

All relationships use `ON DELETE CASCADE` — deleting a user deletes everything they own.

---

## Inactivity cleanup (cron job)

Runs daily at 02:00 UTC inside the backend container (`node-cron`).

```
For each user WHERE last_active_at < NOW() - 2 months:
  IF user has email:
    Build plain-text export of all journal entries (decrypted)
    Send email with export attached
  DELETE FROM users WHERE id = ?   -- cascades everything

Also: DELETE FROM login_attempts WHERE attempted_at < NOW() - 1 day
Also: DELETE FROM two_fa_codes WHERE expires_at < NOW()
Also: DELETE FROM password_reset_tokens WHERE expires_at < NOW()
```

The `last_active_at` field is bumped on every authenticated request via `requireAuth`.

---

## Theme system

Themes are stored as `'light'` / `'dark'` per user in the database. Three parts prevent a flash of wrong theme on load:

1. `<html data-theme="dark">` in `index.html` — the default for new visitors before any JS runs.
2. An inline `<script>` in `index.html` reads `localStorage.pj_theme` and sets `data-theme` before first paint.
3. `useAuth.js` writes `pj_theme` to `localStorage` after every login, registration, 2FA verify, or `GET /auth/me` call.

CSS custom properties on `:root` (light) and `[data-theme="dark"]` handle all visual differences. No JavaScript is involved in rendering.

---

## Admin panel

The admin panel lives at `/admin` in the React SPA. It is password-protected — login POSTs to `POST /admin/login`, which compares the submitted password against `process.env.ADMIN_PASSWORD` using `crypto.timingSafeEqual` to prevent timing attacks. On success, a random 32-byte token is returned and stored in an in-memory `Map` with a 24-hour TTL. Admin sessions do not survive a backend restart.

All subsequent admin API calls send the token as `Authorization: Bearer <token>`.

The `buildExportData(userId)` helper decrypts all entry content and bundles it with FFT data into a portable JSON structure. This JSON is used both for the delete-export email attachment and for restore validation.

---

## API surface

### Auth (`/auth`)

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| POST | /auth/register | no | Create account |
| POST | /auth/login | no | Sign in; returns token or `{requires_2fa, pending_token}` |
| POST | /auth/2fa/verify | no | Exchange pending_token + code for real session token |
| POST | /auth/logout | yes | Delete session (token immediately dead) |
| GET | /auth/me | yes | Current user info |
| PATCH | /auth/theme | yes | Set theme |
| PATCH | /auth/contact | yes | Set email/phone |
| PATCH | /auth/password | yes | Change password |
| POST | /auth/2fa/enable | yes | Enable 2FA (sends code) |
| POST | /auth/2fa/confirm | yes | Confirm 2FA enable with code |
| POST | /auth/2fa/disable | yes | Disable 2FA |
| POST | /auth/forgot-password | no | Send password reset email |
| POST | /auth/reset-password | no | Apply reset token + new password |
| DELETE | /auth/account | yes | Hard delete own account |

### Entries (`/entries`)

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| GET | /entries | yes | List all entries (summary, no content) |
| GET | /entries/current | yes | Load or create current entry |
| POST | /entries | yes | Force-create new entry |
| GET | /entries/:id | yes | Load a specific entry (decrypted) |
| PUT | /entries/:id | yes | Save a response (encrypted before store) |

### Fruits for Thoughts (`/fft`)

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| GET | /fft/cooldown | yes | Check mail/receive cooldowns |
| POST | /fft/mail | yes | Submit 1–2 thoughts |
| GET | /fft/receive | yes | Get (or re-get) current 5-FFT window |
| POST | /fft/vote | yes | Toggle/change upvote or downvote |
| GET | /fft/mine | yes | My FFTs (last 14 days) |
| DELETE | /fft/:id | yes | Soft-delete my FFT |

### Admin (`/admin`)

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| POST | /admin/login | no | Verify ADMIN_PASSWORD, get session token |
| POST | /admin/logout | admin | Invalidate admin session |
| GET | /admin/stats | admin | total_users, total_entries, total_ffts, active_7d |
| GET | /admin/users | admin | All users with counts |
| GET | /admin/ffts | admin | Top 100 FFTs by votes |
| DELETE | /admin/users/:id | admin | Email export then delete account |
| POST | /admin/restore | admin | Restore account from JSON export |

---

## Rate limiting

Two layers:

1. **Global** (`express-rate-limit`): 200 requests / minute / IP.
2. **Login-specific**:
   - Account-level: 10 failed attempts / 15 min / username (database `login_attempts` table — works across horizontal scale)
3. **Admin login**: 20 attempts / 15 min / IP (separate limiter on `/admin/login`).

---

## Performance

- **Frontend**: Vite production build (esbuild minification, CSS minification, tree-shaking). Manual chunks split `react`/`react-dom` into `vendor` and `react-router-dom` into `router` to optimize cache invalidation. All pages except `Login` are lazy-loaded with `React.lazy` + `Suspense`.
- **nginx**: gzip compression (level 6) for JS, CSS, JSON, SVG, woff2. 1-year immutable cache for hashed static assets. `no-cache` for `index.html`. Keep-alive connections with security headers (X-Frame-Options, X-Content-Type-Options, Referrer-Policy).
- **Express**: `compression` middleware (level 6) on all API responses. Keep-alive timeout tuned to 65 s to match nginx upstream behavior.
- **Theme**: Inline script in `index.html` sets `data-theme` from `localStorage` before first paint — zero theme flash.

---

## Security considerations

- Passwords hashed with Argon2id (64 MiB memory, 3 iterations, parallelism 1). Legacy bcrypt hashes upgraded transparently on login.
- Journal entries encrypted at rest with AES-256-GCM. Key not stored in the database.
- Admin password compared with `crypto.timingSafeEqual` to prevent timing attacks.
- No username enumeration — login always returns the same error for bad username or bad password.
- Sessions are opaque random tokens (not JWTs) — can be invalidated instantly by deleting the row.
- FFT votes require the FFT to be in the user's current `fft_received` session — prevents mass-voting via direct API calls.
- Content length limits on all inputs: 500 chars for FFTs, 64 KB body limit globally.
- CORS restricted to `FRONTEND_URL`.
- 2FA sends a 6-digit code to the user's email; the pending token is single-use with a 10-minute TTL.
- Password reset tokens are single-use with a 1-hour TTL.
