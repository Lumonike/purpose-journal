# Deploying to a domain with nginx + Let's Encrypt

This guide takes you from a fresh Linux VPS to a running HTTPS deployment.

> **Important**: The frontend is compiled into a static nginx image at build time. Every code change — frontend or backend — requires `docker compose up --build`. There is no hot-reload. `docker compose restart` alone will not pick up code changes.

---

## Prerequisites

- A Linux VPS (Ubuntu 22.04 recommended — any distro with Docker works)
- A domain name pointing to your server's IP (`A` record)
- SSH access to the server

---

## Step 1 — Install Docker on the server

**Ubuntu / Debian:**

```bash
# Remove old versions
sudo apt-get remove docker docker-engine docker.io containerd runc

# Install dependencies
sudo apt-get update
sudo apt-get install -y ca-certificates curl gnupg

# Add Docker's GPG key
sudo install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg | sudo gpg --dearmor -o /etc/apt/keyrings/docker.gpg
sudo chmod a+r /etc/apt/keyrings/docker.gpg

# Add Docker repository
echo \
  "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] \
  https://download.docker.com/linux/ubuntu \
  $(. /etc/os-release && echo "$VERSION_CODENAME") stable" | \
  sudo tee /etc/apt/sources.list.d/docker.list > /dev/null

# Install Docker
sudo apt-get update
sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin

# Add your user to the docker group (so you don't need sudo)
sudo usermod -aG docker $USER
newgrp docker

# Verify
docker --version
docker compose version
```

**Fedora / RHEL / Rocky:**

```bash
sudo dnf install -y dnf-plugins-core
sudo dnf config-manager --add-repo https://download.docker.com/linux/fedora/docker-ce.repo
sudo dnf install -y docker-ce docker-ce-cli containerd.io docker-compose-plugin
sudo systemctl enable --now docker
sudo usermod -aG docker $USER
newgrp docker
```

---

## Step 2 — Clone and configure

```bash
git clone https://github.com/yourname/purpose-journal.git
cd purpose-journal
```

Create `.env` and fill in all values:

```env
DB_USER=journal_user
DB_PASSWORD=a_strong_random_password
DB_NAME=purpose_journal

# node -e "console.log(require('crypto').randomBytes(64).toString('hex'))"
SESSION_SECRET=128_hex_chars

SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=you@gmail.com
SMTP_PASS=your_app_password
MAIL_FROM="Purpose Journal <noreply@yourdomain.com>"

# Production values — use your actual domain
FRONTEND_URL=https://yourdomain.com
VITE_API_URL=https://yourdomain.com/api

# node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
ENTRY_ENCRYPTION_KEY=64_hex_chars

ADMIN_PASSWORD=a_strong_admin_password
```

> **`ENTRY_ENCRYPTION_KEY`**: must be exactly 64 hex characters (32 bytes). This key encrypts all journal entries. If you lose it, existing entries cannot be decrypted. Back it up securely alongside your database backup.

> **`VITE_API_URL`**: baked into the frontend bundle at build time. In production, set it to `https://yourdomain.com/api` if you are proxying the API through nginx, or `https://api.yourdomain.com` if the backend is on a subdomain. It must be the URL the **browser** uses to reach the backend.

> **Gmail App Password**: go to https://myaccount.google.com → Security → 2-Step Verification → App passwords.

---

## Step 3 — Set up an nginx reverse proxy (for HTTPS)

The Docker Compose stack exposes:
- Port **5173** — the compiled frontend (nginx serving static files)
- Port **3001** — the Express backend API

In production you typically run an nginx (or Caddy) reverse proxy on the host that handles SSL termination and routes traffic:

- `https://yourdomain.com` → `http://localhost:5173`
- `https://yourdomain.com/api` → `http://localhost:3001`

Example host nginx config (`/etc/nginx/sites-available/purpose-journal`):

```nginx
server {
    listen 80;
    server_name yourdomain.com;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl;
    server_name yourdomain.com;

    ssl_certificate     /etc/letsencrypt/live/yourdomain.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/yourdomain.com/privkey.pem;
    include             /etc/letsencrypt/options-ssl-nginx.conf;
    ssl_dhparam         /etc/letsencrypt/ssl-dhparams.pem;

    location /api/ {
        proxy_pass http://localhost:3001/;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    location / {
        proxy_pass http://localhost:5173;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
    }
}
```

---

## Step 4 — Get the SSL certificate (first-time only)

```bash
# Install certbot
sudo apt-get install -y certbot python3-certbot-nginx

# Get cert (nginx must already be running on port 80 serving HTTP)
sudo certbot --nginx -d yourdomain.com

# Auto-renew is set up automatically by certbot
sudo systemctl status certbot.timer
```

---

## Step 5 — Start the application

```bash
docker compose up --build -d
```

Visit `https://yourdomain.com`. Done.

---

## Step 6 — Keeping the app up to date

When you push new code:

```bash
git pull
docker compose up --build -d
```

`--build` is always required. The frontend is a compiled nginx image — without it, code changes are silently ignored. The backend image is also rebuilt. The database volume (`postgres_data`) persists across rebuilds.

---

## Firewall

Open only the ports you need:

```bash
# Ubuntu (ufw)
sudo ufw allow 22    # SSH
sudo ufw allow 80    # HTTP (Let's Encrypt challenges + redirect)
sudo ufw allow 443   # HTTPS
sudo ufw enable
```

Ports 5173 and 3001 are only needed if you are accessing the services directly without a host reverse proxy. In production they are internal.

---

## Backups

Back up the Postgres volume and your `.env` file (especially `ENTRY_ENCRYPTION_KEY`). Simple dump:

```bash
# Dump
docker exec $(docker compose ps -q db) \
  pg_dump -U $DB_USER $DB_NAME > backup_$(date +%Y%m%d).sql

# Restore
docker exec -i $(docker compose ps -q db) \
  psql -U $DB_USER $DB_NAME < backup_20240101.sql
```

Without the matching `ENTRY_ENCRYPTION_KEY`, a database backup is useless — the entry content is ciphertext. Back them up together.

---

## Troubleshooting

**Code changes not showing up**
You ran `docker compose restart` instead of `docker compose up --build`. Always rebuild:
```bash
docker compose up --build -d
```

**"502 Bad Gateway"**
The backend isn't responding. Check its logs:
```bash
docker compose logs backend
```

**Database connection error in backend logs**
The DB might not be healthy yet. The healthcheck retries 10 times with 5-second intervals. If it keeps failing:
```bash
docker compose logs db
```

**Admin page won't accept password**
Check that `ADMIN_PASSWORD` is set in `.env` and that you ran `docker compose up --build` after setting it. Admin sessions are in memory — a backend restart clears all active admin sessions.

**Entries showing as raw `$enc$…` strings**
`ENTRY_ENCRYPTION_KEY` is missing or wrong. Set it in `.env` to the key used when the entries were written and rebuild.

**Emails not sending**
- Double-check `SMTP_*` values in `.env`
- For Gmail, use an App Password, not your login password
- Check backend logs for nodemailer errors:
```bash
docker compose logs backend | grep nodemailer
```

**Out of disk space**
Clean up old Docker images:
```bash
docker system prune -f
```
