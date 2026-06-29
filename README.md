# Purpose Journal

> *Write first. Understand later.*

A minimal journaling app built around one idea: **purpose is not why you started — it's why you keep going.** You find it by reflecting, not by predicting. This journal makes that reflection more systematic without doing the reflecting for you.

---

## Design decisions

| Decision | Why |
|---|---|
| No dates on entries | Removes daily pressure. Picking back up should feel seamless, not like catching up. |
| Auto-new entry after 18 h | Assumption: you slept. New day, new entry. You can always go back. |
| 10-minute timer | Optional constraint. Prevents overthinking. Write fast, edit never. |
| 3 featured prompts | Rotation prevents any single question becoming a ritual. You can answer all 8. |
| Anonymous FFT | Thoughts shared with the world; identity stays yours. |
| Weighted FFT algorithm | `weight = sqrt(votes + 2)` — good thoughts surface gently, not virally. |
| No Tailwind | Utility classes produce uniform AI-looking UIs. Hand-written CSS produces a journal. |
| PostgreSQL, not a NoSQL store | Relational data (users → entries → responses) fits SQL. Simple, auditable schema. |
| Sessions in DB, not JWT | JWTs can't be invalidated without extra infra. DB sessions can just be deleted. |
| Same error message for bad username/password | Prevents username enumeration. |
| Argon2id for passwords | Best-in-class password hashing: memory-hard (64 MiB), resistant to GPU cracking. |
| AES-256-GCM for entries | Journal entries are encrypted at rest. The server never stores them as plaintext. |

---

## Stack

| Layer | Tech |
|---|---|
| Frontend | React 18 + Vite, compiled to static files, served by nginx |
| Backend | Node.js + Express |
| Database | PostgreSQL 16 (Docker) |
| Styling | Hand-written CSS — no framework |
| Email | Nodemailer (any SMTP) |
| Auth | Bearer token in `Authorization` header, stored in `localStorage`; sessions in DB |
| Password hashing | Argon2id (64 MiB memory, 3 iterations, parallelism 1); bcrypt verified for legacy hashes |
| Entry encryption | AES-256-GCM with a 32-byte key from `ENTRY_ENCRYPTION_KEY` |
| Deploy | Docker Compose (single `docker-compose.yml`) |

---

## Quick start (Docker — Windows or Linux)

### Prerequisites

- [Docker Desktop](https://www.docker.com/products/docker-desktop/) (Windows / Mac) or Docker + Docker Compose v2 (Linux)
- Git

### 1. Clone

```bash
git clone https://github.com/yourname/purpose-journal.git
cd purpose-journal
```

### 2. Create `.env`

```
DB_USER=journal_user
DB_PASSWORD=a_strong_password_here
DB_NAME=purpose_journal

# Generate with: node -e "console.log(require('crypto').randomBytes(64).toString('hex'))"
SESSION_SECRET=128_random_hex_chars

# SMTP — any provider works. Gmail example:
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=you@gmail.com
SMTP_PASS=your_gmail_app_password
MAIL_FROM="Purpose Journal <noreply@yourdomain.com>"

FRONTEND_URL=http://localhost:5173
VITE_API_URL=http://localhost:3001

# Generate with: node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
ENTRY_ENCRYPTION_KEY=64_random_hex_chars

# Choose a strong admin password (used to access /admin)
ADMIN_PASSWORD=your_admin_password_here
```

> **Gmail App Password**: go to https://myaccount.google.com → Security → 2-Step Verification → App passwords.

> **ENTRY_ENCRYPTION_KEY** must be exactly 64 hex characters (= 32 bytes). All new journal entries are encrypted with this key. Do not lose it — existing entries cannot be decrypted without it.

### 3. Start

```bash
docker compose up --build -d
```

Always use `--build`. The frontend is a compiled nginx image — without `--build`, code changes are not picked up. There is no hot-reload in Docker; every code change requires a rebuild.

- Frontend (nginx): http://localhost:5173
- Backend API: http://localhost:3001
- Database: PostgreSQL on port 5432 (internal only)

The schema is created automatically on first start via the migration files in `backend/src/db/migrations/`.

### 4. Stop

```bash
docker compose down          # keeps data
docker compose down -v       # also deletes the database volume
```

---

## Admin page

Visit `/admin` in the browser. Enter the value of `ADMIN_PASSWORD` from `.env`.

The admin panel provides:

- **Users tab** — all accounts with contact info, 2FA status, entry/FFT counts, join date, last active. Delete any account (sends the user a JSON data export by email if they have one).
- **Top FFTs tab** — top 100 Fruits for Thoughts ranked by vote score with author and date.
- **Restore tab** — upload a `.json` export file to restore a deleted account (re-encrypts entries; votes reset to 0; sends password reset email if the account has one, otherwise shows a temporary password).

Admin sessions last 24 hours and are stored in memory — they do not survive a backend restart.

---

## Environment variables reference

| Variable | Required | Description |
|---|---|---|
| `DB_USER` | yes | PostgreSQL username |
| `DB_PASSWORD` | yes | PostgreSQL password |
| `DB_NAME` | yes | PostgreSQL database name |
| `SESSION_SECRET` | yes | Random hex string for session tokens (use 128+ hex chars) |
| `FRONTEND_URL` | yes | Full URL of the frontend (used for CORS and password reset links) |
| `VITE_API_URL` | yes | Full URL of the backend API (baked into the frontend bundle at build time) |
| `ENTRY_ENCRYPTION_KEY` | yes | 64 hex chars (32 bytes) — AES-256-GCM key for journal entry encryption |
| `ADMIN_PASSWORD` | yes | Password for the `/admin` page |
| `SMTP_HOST` | no | SMTP server hostname. If omitted, email features are disabled. |
| `SMTP_PORT` | no | `587` (STARTTLS) or `465` (SSL) |
| `SMTP_USER` | no | SMTP login username |
| `SMTP_PASS` | no | SMTP login password / app password |
| `MAIL_FROM` | no | Sender address shown in outgoing emails |

---

## Project structure

```
purpose-journal/
├── docker-compose.yml
├── .env
│
├── backend/
│   ├── Dockerfile
│   ├── package.json
│   └── src/
│       ├── index.js            # Express entry point
│       ├── db/
│       │   ├── index.js        # pg Pool wrapper
│       │   └── migrations/
│       │       ├── 001_initial.sql      # Core schema
│       │       └── 002_auth_upgrades.sql  # 2FA + password reset
│       ├── lib/
│       │   ├── encrypt.js      # AES-256-GCM encrypt/decrypt
│       │   └── mail.js         # Nodemailer wrapper
│       ├── middleware/
│       │   └── auth.js         # requireAuth middleware
│       ├── routes/
│       │   ├── auth.js         # /auth/*
│       │   ├── entries.js      # /entries/*
│       │   ├── fft.js          # /fft/*
│       │   └── admin.js        # /admin/*
│       └── jobs/
│           └── cleanup.js      # Inactivity export + purge (cron)
│
└── frontend/
    ├── Dockerfile              # Multi-stage: dev → build → nginx prod
    ├── vite.config.js
    ├── nginx-spa.conf          # nginx config (gzip, caching, SPA fallback)
    ├── index.html              # Includes inline theme script (no flash)
    └── src/
        ├── main.jsx
        ├── App.jsx             # Router + lazy loading + auth state
        ├── api/
        │   └── client.js       # All fetch calls in one place
        ├── hooks/
        │   ├── useAuth.js      # Auth state (caches theme to localStorage)
        │   └── useAutosave.js  # Debounced save per textarea
        ├── styles/
        │   ├── variables.css   # CSS custom properties (light/dark themes)
        │   └── global.css      # Reset, typography, buttons, utilities
        ├── components/
        │   ├── Navbar.jsx/css
        │   ├── Prompt.jsx/css
        │   ├── EntryTimer.jsx/css
        │   ├── FFTModal.jsx/css
        │   └── InfoPopup.jsx/css
        └── pages/
            ├── Login.jsx/css
            ├── Journal.jsx/css
            ├── FFTS.jsx/css
            ├── Settings.jsx/css
            ├── ResetPassword.jsx/css
            └── Admin.jsx/css
```

---

## Contributing

This project is intentionally simple. Before adding a feature, ask: *does this help someone find their purpose?* If the answer isn't clear, the feature probably doesn't belong here.

- Keep CSS hand-written. No utility frameworks.
- Keep the backend route files thin — business logic belongs in helpers, not route handlers.
- Every new feature should have a clear entry in the "Design decisions" table above.

---

## License

MIT
