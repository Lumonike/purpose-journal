const express = require("express");
const crypto = require("crypto");
const argon2 = require("argon2");
const bcrypt = require("bcrypt");
const rateLimit = require("express-rate-limit");
const db = require("../db");
const { sendMail } = require("../lib/mail");
const { requireAuth } = require("../middleware/auth");

const router = express.Router();

const ARGON2_OPTS = {
  type: argon2.argon2id,
  memoryCost: 65536,
  timeCost: 3,
  parallelism: 1,
};

async function hashPassword(pw) {
  return argon2.hash(pw, ARGON2_OPTS);
}

async function verifyPassword(hash, pw, userId) {
  if (hash.startsWith("$2b$") || hash.startsWith("$2a$")) {
    const valid = await bcrypt.compare(pw, hash);
    if (valid && userId) {
      const newHash = await hashPassword(pw);
      db.query("UPDATE users SET password_hash = $1 WHERE id = $2", [newHash, userId]).catch(() => {});
    }
    return valid;
  }
  return argon2.verify(hash, pw);
}

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
});

// ─── POST /auth/register ──────────────────────────────────────────────────────
router.post("/register", async (req, res) => {
  const { username, password, email, phone } = req.body;

  if (!username || !password)
    return res.status(400).json({ error: "Username and password are required" });
  if (!/^[a-zA-Z0-9_]{3,50}$/.test(username))
    return res.status(400).json({ error: "Username must be 3–50 alphanumeric characters or underscores" });
  if (typeof password !== "string" || password.length < 8)
    return res.status(400).json({ error: "Password must be at least 8 characters" });

  try {
    const hash = await hashPassword(password);
    const token = crypto.randomBytes(64).toString("hex");
    const { rows } = await db.query(
      `INSERT INTO users (username, password_hash, email, phone, theme)
       VALUES ($1, $2, $3, $4, 'dark')
       RETURNING id`,
      [username.toLowerCase().trim(), hash, email || null, phone || null]
    );
    await db.query(
      "INSERT INTO sessions (user_id, token) VALUES ($1, $2)",
      [rows[0].id, token]
    );
    res.status(201).json({ token });
  } catch (err) {
    if (err.code === "23505") return res.status(409).json({ error: "Username already taken" });
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// ─── POST /auth/login ─────────────────────────────────────────────────────────
router.post("/login", loginLimiter, async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password)
    return res.status(400).json({ error: "Username and password are required" });

  const clean = username.toLowerCase().trim();
  const GENERIC_ERROR = "Invalid username or password";

  try {
    // Account-level lockout check
    const { rows: attempts } = await db.query(
      `SELECT COUNT(*) FROM login_attempts
       WHERE identifier = $1 AND attempted_at > NOW() - INTERVAL '15 minutes'`,
      [clean]
    );
    if (parseInt(attempts[0].count, 10) >= 10)
      return res.status(429).json({ error: "Too many failed attempts. Try again later." });

    const { rows } = await db.query(
      "SELECT id, password_hash, email, two_fa_enabled FROM users WHERE username = $1",
      [clean]
    );

    if (!rows.length) {
      // Dummy work to prevent timing-based username enumeration
      await argon2.hash("dummy_timing_prevention", ARGON2_OPTS).catch(() => {});
      await db.query(
        "INSERT INTO login_attempts (identifier, ip_address) VALUES ($1, $2)",
        [clean, req.ip]
      );
      return res.status(401).json({ error: GENERIC_ERROR });
    }

    const user = rows[0];
    const valid = await verifyPassword(user.password_hash, password, user.id);

    if (!valid) {
      await db.query(
        "INSERT INTO login_attempts (identifier, ip_address) VALUES ($1, $2)",
        [clean, req.ip]
      );
      return res.status(401).json({ error: GENERIC_ERROR });
    }

    if (user.two_fa_enabled && user.email) {
      const pending_token = crypto.randomBytes(32).toString("hex");
      const code = String(Math.floor(100000 + Math.random() * 900000));
      await db.query(
        "INSERT INTO two_fa_codes (user_id, pending_token, code) VALUES ($1, $2, $3)",
        [user.id, pending_token, code]
      );
      sendMail({
        to: user.email,
        subject: "Your Purpose Journal sign-in code",
        text: `Your sign-in code is: ${code}\n\nIt expires in 10 minutes.`,
      }).catch((e) => console.error("[2fa] email failed:", e.message));
      return res.json({ requires_2fa: true, pending_token });
    }

    const token = crypto.randomBytes(64).toString("hex");
    await db.query("INSERT INTO sessions (user_id, token) VALUES ($1, $2)", [user.id, token]);
    res.json({ token });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// ─── POST /auth/2fa/verify ────────────────────────────────────────────────────
router.post("/2fa/verify", async (req, res) => {
  const { pending_token, code } = req.body;
  if (!pending_token || !code)
    return res.status(400).json({ error: "pending_token and code are required" });

  try {
    const { rows } = await db.query(
      `SELECT user_id FROM two_fa_codes
       WHERE pending_token = $1 AND code = $2 AND expires_at > NOW() AND used = false`,
      [pending_token, String(code)]
    );
    if (!rows.length) return res.status(401).json({ error: "Invalid or expired code" });

    await db.query(
      "UPDATE two_fa_codes SET used = true WHERE pending_token = $1",
      [pending_token]
    );
    const token = crypto.randomBytes(64).toString("hex");
    await db.query("INSERT INTO sessions (user_id, token) VALUES ($1, $2)", [rows[0].user_id, token]);
    res.json({ token });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// ─── POST /auth/logout ────────────────────────────────────────────────────────
router.post("/logout", requireAuth, async (req, res) => {
  const token = req.headers.authorization.slice(7);
  await db.query("DELETE FROM sessions WHERE token = $1", [token]).catch(() => {});
  res.json({ ok: true });
});

// ─── GET /auth/me ─────────────────────────────────────────────────────────────
router.get("/me", requireAuth, async (req, res) => {
  try {
    const { rows } = await db.query(
      `SELECT id, username, email, phone, theme, two_fa_enabled, created_at, last_active_at
       FROM users WHERE id = $1`,
      [req.user.user_id]
    );
    if (!rows.length) return res.status(404).json({ error: "User not found" });
    res.json(rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// ─── PATCH /auth/theme ────────────────────────────────────────────────────────
router.patch("/theme", requireAuth, async (req, res) => {
  const { theme } = req.body;
  if (theme !== "light" && theme !== "dark")
    return res.status(400).json({ error: "Theme must be light or dark" });
  try {
    await db.query("UPDATE users SET theme = $1 WHERE id = $2", [theme, req.user.user_id]);
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// ─── PATCH /auth/contact ──────────────────────────────────────────────────────
router.patch("/contact", requireAuth, async (req, res) => {
  const { email, phone } = req.body;
  try {
    await db.query(
      "UPDATE users SET email = $1, phone = $2 WHERE id = $3",
      [email || null, phone || null, req.user.user_id]
    );
    res.json({ ok: true });
  } catch (err) {
    if (err.code === "23505") return res.status(409).json({ error: "Email already in use" });
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// ─── PATCH /auth/password ─────────────────────────────────────────────────────
router.patch("/password", requireAuth, async (req, res) => {
  const { current_password, new_password } = req.body;
  if (!current_password || !new_password)
    return res.status(400).json({ error: "current_password and new_password are required" });
  if (typeof new_password !== "string" || new_password.length < 8)
    return res.status(400).json({ error: "New password must be at least 8 characters" });

  try {
    const { rows } = await db.query(
      "SELECT password_hash FROM users WHERE id = $1",
      [req.user.user_id]
    );
    const valid = await verifyPassword(rows[0].password_hash, current_password);
    if (!valid) return res.status(401).json({ error: "Current password is incorrect" });

    const newHash = await hashPassword(new_password);
    await db.query("UPDATE users SET password_hash = $1 WHERE id = $2", [newHash, req.user.user_id]);
    // Invalidate all other sessions (sign out everywhere else)
    const currentToken = req.headers.authorization.slice(7);
    await db.query(
      "DELETE FROM sessions WHERE user_id = $1 AND token != $2",
      [req.user.user_id, currentToken]
    );
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// ─── POST /auth/password/reset-request ───────────────────────────────────────
router.post("/password/reset-request", async (req, res) => {
  // Always respond 200 — never reveal whether the email exists
  res.json({ ok: true });

  const email = req.body?.email?.toLowerCase?.().trim();
  if (!email) return;

  try {
    const { rows } = await db.query("SELECT id FROM users WHERE email = $1", [email]);
    if (!rows.length) return;

    const token = crypto.randomBytes(64).toString("hex");
    await db.query(
      "INSERT INTO password_reset_tokens (user_id, token) VALUES ($1, $2)",
      [rows[0].id, token]
    );
    const resetUrl = `${process.env.FRONTEND_URL}/reset-password?token=${token}`;
    await sendMail({
      to: email,
      subject: "Reset your Purpose Journal password",
      text: [
        "You requested a password reset.",
        "",
        "Click the link below to set a new password (expires in 1 hour):",
        "",
        resetUrl,
        "",
        "If you didn't request this, ignore this email.",
      ].join("\n"),
    });
  } catch (e) {
    console.error("[reset-request]", e.message);
  }
});

// ─── POST /auth/password/reset ────────────────────────────────────────────────
router.post("/password/reset", async (req, res) => {
  const { token, new_password } = req.body;
  if (!token || !new_password)
    return res.status(400).json({ error: "token and new_password are required" });
  if (typeof new_password !== "string" || new_password.length < 8)
    return res.status(400).json({ error: "Password must be at least 8 characters" });

  try {
    const { rows } = await db.query(
      `SELECT user_id FROM password_reset_tokens
       WHERE token = $1 AND expires_at > NOW() AND used = false`,
      [token]
    );
    if (!rows.length) return res.status(400).json({ error: "Invalid or expired reset link" });

    const newHash = await hashPassword(new_password);
    await db.query("UPDATE users SET password_hash = $1 WHERE id = $2", [newHash, rows[0].user_id]);
    await db.query("UPDATE password_reset_tokens SET used = true WHERE token = $1", [token]);
    await db.query("DELETE FROM sessions WHERE user_id = $1", [rows[0].user_id]);
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// ─── PATCH /auth/2fa ──────────────────────────────────────────────────────────
router.patch("/2fa", requireAuth, async (req, res) => {
  const { enabled } = req.body;
  try {
    if (enabled) {
      const { rows } = await db.query(
        "SELECT email FROM users WHERE id = $1",
        [req.user.user_id]
      );
      if (!rows[0]?.email)
        return res.status(400).json({ error: "Add an email address before enabling 2FA" });
    }
    await db.query(
      "UPDATE users SET two_fa_enabled = $1 WHERE id = $2",
      [!!enabled, req.user.user_id]
    );
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// ─── DELETE /auth/account ─────────────────────────────────────────────────────
router.delete("/account", requireAuth, async (req, res) => {
  try {
    const { rows } = await db.query(
      "SELECT email, username FROM users WHERE id = $1",
      [req.user.user_id]
    );
    const user = rows[0];

    if (user?.email) {
      try {
        const { decrypt } = require("../lib/encrypt");
        const { rows: entryRows } = await db.query(
          `SELECT e.entry_number, er.question_key, er.content
           FROM entries e
           JOIN entry_responses er ON er.entry_id = e.id
           WHERE e.user_id = $1
           ORDER BY e.entry_number ASC, er.question_key ASC`,
          [req.user.user_id]
        );
        const lines = [`Journal export for ${user.username}`, ""];
        let lastNum = null;
        for (const r of entryRows) {
          if (r.entry_number !== lastNum) {
            lines.push(`\n--- Entry ${r.entry_number} ---`);
            lastNum = r.entry_number;
          }
          lines.push(`${r.question_key}: ${decrypt(r.content)}`);
        }
        await sendMail({
          to: user.email,
          subject: "Your Purpose Journal — data export",
          text: lines.join("\n"),
        });
      } catch (e) {
        console.error("[account-delete] email failed:", e.message);
      }
    }

    await db.query("DELETE FROM users WHERE id = $1", [req.user.user_id]);
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

module.exports = router;
