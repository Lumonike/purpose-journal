const express = require("express");
const crypto = require("crypto");
const argon2 = require("argon2");
const rateLimit = require("express-rate-limit");
const db = require("../db");
const { sendMail } = require("../lib/mail");
const { encrypt, decrypt } = require("../lib/encrypt");

const router = express.Router();

const ARGON2_OPTS = {
  type: argon2.argon2id,
  memoryCost: 65536,
  timeCost: 3,
  parallelism: 1,
};

// In-memory admin sessions (token → expiresAt ms)
const adminSessions = new Map();
const SESSION_HOURS = 24;

const adminLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many attempts." },
});

function requireAdmin(req, res, next) {
  const auth = req.headers.authorization;
  if (!auth?.startsWith("Bearer ")) return res.status(401).json({ error: "Unauthorized" });
  const token = auth.slice(7);
  const exp = adminSessions.get(token);
  if (!exp || Date.now() > exp) {
    adminSessions.delete(token);
    return res.status(401).json({ error: "Session expired" });
  }
  next();
}

// ─── Build full export JSON for a user ───────────────────────────────────────
async function buildExportData(userId) {
  const { rows: [user] } = await db.query(
    `SELECT username, email, phone, theme, two_fa_enabled, created_at, last_active_at
     FROM users WHERE id = $1`,
    [userId]
  );

  const { rows: entries } = await db.query(
    `SELECT id, entry_number, created_at, last_edited_at
     FROM entries WHERE user_id = $1 ORDER BY entry_number ASC`,
    [userId]
  );

  const entryData = [];
  for (const entry of entries) {
    const { rows: prompts } = await db.query(
      "SELECT question_key FROM entry_prompts WHERE entry_id = $1",
      [entry.id]
    );
    const { rows: responses } = await db.query(
      "SELECT question_key, content FROM entry_responses WHERE entry_id = $1",
      [entry.id]
    );
    const responseMap = {};
    for (const r of responses) responseMap[r.question_key] = decrypt(r.content);
    entryData.push({
      entry_number: entry.entry_number,
      created_at: entry.created_at,
      last_edited_at: entry.last_edited_at,
      prompts: prompts.map((p) => p.question_key),
      responses: responseMap,
    });
  }

  const { rows: ffts } = await db.query(
    `SELECT content, votes, created_at FROM ffts
     WHERE user_id = $1 AND deleted_at IS NULL ORDER BY created_at ASC`,
    [userId]
  );

  return { ...user, entries: entryData, ffts };
}

// ─── POST /admin/login ────────────────────────────────────────────────────────
router.post("/login", adminLimiter, (req, res) => {
  const { password } = req.body;
  const adminPw = process.env.ADMIN_PASSWORD;

  if (!adminPw)
    return res.status(503).json({ error: "Admin access is not configured on this server." });

  let match = false;
  try {
    const a = Buffer.from(password ?? "", "utf8");
    const b = Buffer.from(adminPw, "utf8");
    if (a.length === b.length) match = crypto.timingSafeEqual(a, b);
  } catch {}

  if (!match) return res.status(401).json({ error: "Invalid password" });

  const token = crypto.randomBytes(32).toString("hex");
  adminSessions.set(token, Date.now() + SESSION_HOURS * 3600000);
  res.json({ token });
});

// ─── POST /admin/logout ───────────────────────────────────────────────────────
router.post("/logout", requireAdmin, (req, res) => {
  adminSessions.delete(req.headers.authorization.slice(7));
  res.json({ ok: true });
});

// ─── GET /admin/stats ─────────────────────────────────────────────────────────
router.get("/stats", requireAdmin, async (req, res) => {
  try {
    const { rows } = await db.query(`
      SELECT
        (SELECT COUNT(*) FROM users)::int                         AS total_users,
        (SELECT COUNT(*) FROM entries)::int                       AS total_entries,
        (SELECT COUNT(*) FROM ffts WHERE deleted_at IS NULL)::int AS total_ffts,
        (SELECT COUNT(*) FROM users
         WHERE last_active_at > NOW() - INTERVAL '7 days')::int  AS active_7d
    `);
    res.json(rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// ─── GET /admin/users ─────────────────────────────────────────────────────────
router.get("/users", requireAdmin, async (req, res) => {
  try {
    const { rows } = await db.query(`
      SELECT
        u.id, u.username, u.email, u.phone, u.theme,
        u.two_fa_enabled, u.created_at, u.last_active_at,
        COUNT(DISTINCT e.id)::int AS entry_count,
        COUNT(DISTINCT f.id)::int AS fft_count
      FROM users u
      LEFT JOIN entries e ON e.user_id = u.id
      LEFT JOIN ffts f    ON f.user_id = u.id AND f.deleted_at IS NULL
      GROUP BY u.id
      ORDER BY u.created_at DESC
    `);
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// ─── GET /admin/ffts ─────────────────────────────────────────────────────────
// Top FFTs by upvotes
router.get("/ffts", requireAdmin, async (req, res) => {
  try {
    const { rows } = await db.query(`
      SELECT f.id, f.content, f.votes, f.created_at,
             u.username AS author
      FROM ffts f
      JOIN users u ON u.id = f.user_id
      WHERE f.deleted_at IS NULL
      ORDER BY f.votes DESC, f.created_at ASC
      LIMIT 100
    `);
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// ─── DELETE /admin/users/:id ──────────────────────────────────────────────────
// Emails full data export as JSON attachment, then deletes the account
router.delete("/users/:id", requireAdmin, async (req, res) => {
  try {
    const { rows: [user] } = await db.query(
      "SELECT username, email FROM users WHERE id = $1",
      [req.params.id]
    );
    if (!user) return res.status(404).json({ error: "User not found" });

    let emailSent = false;
    if (user.email) {
      try {
        const data = await buildExportData(req.params.id);
        const json = JSON.stringify(data, null, 2);
        await sendMail({
          to: user.email,
          subject: "Your Purpose Journal — data export",
          text: [
            `Hello ${user.username},`,
            "",
            "Your account has been deleted by an administrator.",
            "Attached is a complete export of your data (journal entries and Fruits for Thoughts) in JSON format.",
            "You can use this file to restore your account if you get access again.",
            "",
            "— Purpose Journal",
          ].join("\n"),
          attachments: [{ filename: "purpose_journal_export.json", content: json }],
        });
        emailSent = true;
      } catch (e) {
        console.error("[admin] Export email failed:", e.message);
      }
    }

    await db.query("DELETE FROM users WHERE id = $1", [req.params.id]);
    res.json({ ok: true, email_sent: emailSent, had_email: !!user.email });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// ─── POST /admin/restore ──────────────────────────────────────────────────────
// Restore an account from an exported JSON file
router.post("/restore", requireAdmin, express.json({ limit: "20mb" }), async (req, res) => {
  try {
    const { username, email, phone, theme, two_fa_enabled, created_at, entries, ffts } = req.body;

    if (!username)
      return res.status(400).json({ error: "username is required in the JSON" });

    const clean = username.toLowerCase().trim();
    if (!/^[a-zA-Z0-9_]{3,50}$/.test(clean))
      return res.status(400).json({ error: "Username is invalid" });

    const { rows: existing } = await db.query(
      "SELECT id FROM users WHERE username = $1",
      [clean]
    );
    if (existing.length)
      return res.status(409).json({ error: `Username "${clean}" is already taken. Rename it in the JSON and try again.` });

    const tempPw = crypto.randomBytes(10).toString("hex");
    const hash = await argon2.hash(tempPw, ARGON2_OPTS);

    const { rows: [newUser] } = await db.query(
      `INSERT INTO users (username, password_hash, email, phone, theme, two_fa_enabled, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, COALESCE($7::timestamptz, NOW()))
       RETURNING id`,
      [clean, hash, email || null, phone || null, theme || "dark", !!two_fa_enabled, created_at || null]
    );

    for (const entry of (entries ?? [])) {
      const { rows: [newEntry] } = await db.query(
        `INSERT INTO entries (user_id, entry_number, created_at, last_edited_at)
         VALUES ($1, $2, COALESCE($3::timestamptz, NOW()), COALESCE($4::timestamptz, NOW()))
         RETURNING id`,
        [newUser.id, entry.entry_number, entry.created_at || null, entry.last_edited_at || null]
      );

      for (const key of (entry.prompts ?? [])) {
        await db.query(
          "INSERT INTO entry_prompts (entry_id, question_key) VALUES ($1, $2) ON CONFLICT DO NOTHING",
          [newEntry.id, key]
        );
      }

      for (const [key, content] of Object.entries(entry.responses ?? {})) {
        await db.query(
          `INSERT INTO entry_responses (entry_id, question_key, content)
           VALUES ($1, $2, $3)
           ON CONFLICT (entry_id, question_key) DO NOTHING`,
          [newEntry.id, key, encrypt(content || "")]
        );
      }
    }

    // Restore FFTs (votes reset to 0 — can't restore community votes)
    for (const fft of (ffts ?? [])) {
      if (!fft.content?.trim()) continue;
      await db.query(
        "INSERT INTO ffts (user_id, content, created_at) VALUES ($1, $2, COALESCE($3::timestamptz, NOW()))",
        [newUser.id, fft.content.trim(), fft.created_at || null]
      );
    }

    let emailSent = false;
    if (email) {
      try {
        const resetToken = crypto.randomBytes(64).toString("hex");
        await db.query(
          "INSERT INTO password_reset_tokens (user_id, token) VALUES ($1, $2)",
          [newUser.id, resetToken]
        );
        const resetUrl = `${process.env.FRONTEND_URL}/reset-password?token=${resetToken}`;
        await sendMail({
          to: email,
          subject: "Your Purpose Journal account has been restored",
          text: [
            `Hello ${clean},`,
            "",
            "Your Purpose Journal account has been restored, including all your journal entries and Fruits for Thoughts.",
            "",
            "Set your new password using the link below (expires in 1 hour):",
            "",
            resetUrl,
            "",
            "— Purpose Journal",
          ].join("\n"),
        });
        emailSent = true;
      } catch (e) {
        console.error("[admin] Restore email failed:", e.message);
      }
    }

    res.json({
      ok: true,
      username: clean,
      entries_restored: (entries ?? []).length,
      ffts_restored: (ffts ?? []).length,
      email_sent: emailSent,
      // Only returned when no email — admin must share this with the user
      temp_password: emailSent ? null : tempPw,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

module.exports = router;
