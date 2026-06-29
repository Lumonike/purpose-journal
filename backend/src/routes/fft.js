const express = require("express");
const db = require("../db");
const { requireAuth } = require("../middleware/auth");

const router = express.Router();
router.use(requireAuth);

const COOLDOWN_HOURS = 12;
const MAX_MAIL = 2;
const RECEIVE_COUNT = 5;
const MY_FFTS_DAYS = 14;

function msLeft(timestamp) {
  if (!timestamp) return 0;
  return Math.max(0, COOLDOWN_HOURS * 3600000 - (Date.now() - new Date(timestamp).getTime()));
}

// ─── GET /fft/cooldown ────────────────────────────────────────────────────────
router.get("/cooldown", async (req, res) => {
  const { rows } = await db.query(
    "SELECT last_mailed_at, last_received_at FROM fft_cooldowns WHERE user_id = $1",
    [req.user.user_id]
  );
  const cd = rows[0] || {};
  res.json({
    mailCooldownMs:    msLeft(cd.last_mailed_at),
    receiveCooldownMs: msLeft(cd.last_received_at),
    hasMailed:         !!cd.last_mailed_at,
  });
});

// ─── POST /fft/mail ───────────────────────────────────────────────────────────
router.post("/mail", async (req, res) => {
  try {
    const { thoughts } = req.body;
    if (!Array.isArray(thoughts) || thoughts.length === 0 || thoughts.length > MAX_MAIL)
      return res.status(400).json({ error: `Send 1–${MAX_MAIL} thoughts` });

    for (const t of thoughts) {
      if (typeof t !== "string" || t.trim().length === 0 || t.length > 500)
        return res.status(400).json({ error: "Each thought must be 1–500 characters" });
    }

    const { rows } = await db.query(
      "SELECT last_mailed_at FROM fft_cooldowns WHERE user_id = $1",
      [req.user.user_id]
    );
    const remaining = msLeft(rows[0]?.last_mailed_at);
    if (remaining > 0)
      return res.status(429).json({ error: "Cooldown active", remainingMs: remaining });

    for (const t of thoughts) {
      await db.query(
        "INSERT INTO ffts (user_id, content) VALUES ($1, $2)",
        [req.user.user_id, t.trim()]
      );
    }

    await db.query(
      `INSERT INTO fft_cooldowns (user_id, last_mailed_at)
       VALUES ($1, NOW())
       ON CONFLICT (user_id) DO UPDATE SET last_mailed_at = NOW()`,
      [req.user.user_id]
    );

    res.json({ ok: true, count: thoughts.length });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// ─── GET /fft/receive ─────────────────────────────────────────────────────────
// If within the 12h window, returns the same stored FFTs from this cycle.
// Otherwise runs a fresh weighted selection (requires having mailed at least once).
router.get("/receive", async (req, res) => {
  try {
    const { rows: cd } = await db.query(
      "SELECT last_mailed_at, last_received_at FROM fft_cooldowns WHERE user_id = $1",
      [req.user.user_id]
    );
    const cooldown = cd[0] || {};

    // Still within the 12h window — return stored FFTs
    if (msLeft(cooldown.last_received_at) > 0) {
      const { rows: stored } = await db.query(
        `SELECT f.id, f.content, f.votes,
                (f.user_id = $1) AS is_mine,
                COALESCE(v.vote, 0) AS my_vote
         FROM fft_received fr
         JOIN ffts f ON f.id = fr.fft_id
         LEFT JOIN fft_votes v ON v.fft_id = f.id AND v.user_id = $1
         WHERE fr.user_id = $1 AND f.deleted_at IS NULL
         ORDER BY fr.received_at ASC`,
        [req.user.user_id]
      );
      return res.json({ ffts: stored, resetMs: msLeft(cooldown.last_received_at) });
    }

    // Must have mailed at least once to receive
    if (!cooldown.last_mailed_at)
      return res.status(400).json({ error: "Submit thoughts first" });

    // Fetch all eligible FFTs
    const { rows: pool } = await db.query(
      `SELECT f.id, f.content, f.votes,
              (f.user_id = $1) AS is_mine,
              COALESCE(v.vote, 0) AS my_vote
       FROM ffts f
       LEFT JOIN fft_votes v ON v.fft_id = f.id AND v.user_id = $1
       WHERE f.deleted_at IS NULL AND f.votes >= -2`,
      [req.user.user_id]
    );

    if (!pool.length) {
      return res.json({ ffts: [], resetMs: 0 });
    }

    // Weighted random selection without replacement: weight = sqrt(max(0, votes + 2))
    const selected = [];
    const remaining = [...pool];

    while (selected.length < Math.min(RECEIVE_COUNT, remaining.length)) {
      const weights = remaining.map((f) => Math.sqrt(Math.max(0, Number(f.votes) + 2)));
      const total = weights.reduce((a, b) => a + b, 0);
      let r = Math.random() * total;
      let idx = remaining.length - 1;
      for (let i = 0; i < weights.length; i++) {
        r -= weights[i];
        if (r <= 0) { idx = i; break; }
      }
      selected.push(remaining.splice(idx, 1)[0]);
    }

    // Shuffle before returning
    selected.sort(() => Math.random() - 0.5);

    // Overwrite stored receive session
    await db.query("DELETE FROM fft_received WHERE user_id = $1", [req.user.user_id]);
    for (const f of selected) {
      await db.query(
        "INSERT INTO fft_received (user_id, fft_id) VALUES ($1, $2)",
        [req.user.user_id, f.id]
      );
    }

    await db.query(
      `INSERT INTO fft_cooldowns (user_id, last_received_at)
       VALUES ($1, NOW())
       ON CONFLICT (user_id) DO UPDATE SET last_received_at = NOW()`,
      [req.user.user_id]
    );

    res.json({ ffts: selected, resetMs: COOLDOWN_HOURS * 3600000 });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// ─── POST /fft/vote ───────────────────────────────────────────────────────────
router.post("/vote", async (req, res) => {
  const { fft_id, vote } = req.body;
  if (vote !== 1 && vote !== -1)
    return res.status(400).json({ error: "vote must be 1 or -1" });

  try {
    // Must be in the user's current receive session
    const { rows: check } = await db.query(
      "SELECT 1 FROM fft_received WHERE user_id = $1 AND fft_id = $2",
      [req.user.user_id, fft_id]
    );
    if (!check.length) return res.status(403).json({ error: "Not in your received set" });

    const { rows: existing } = await db.query(
      "SELECT vote FROM fft_votes WHERE user_id = $1 AND fft_id = $2",
      [req.user.user_id, fft_id]
    );

    let my_vote = 0;

    if (existing.length) {
      if (existing[0].vote === vote) {
        // Same direction — toggle off
        await db.query(
          "DELETE FROM fft_votes WHERE user_id = $1 AND fft_id = $2",
          [req.user.user_id, fft_id]
        );
        await db.query("UPDATE ffts SET votes = votes - $1 WHERE id = $2", [vote, fft_id]);
        my_vote = 0;
      } else {
        // Opposite direction — change vote (net ±2)
        await db.query(
          "UPDATE fft_votes SET vote = $1, voted_at = NOW() WHERE user_id = $2 AND fft_id = $3",
          [vote, req.user.user_id, fft_id]
        );
        await db.query("UPDATE ffts SET votes = votes + $1 WHERE id = $2", [vote * 2, fft_id]);
        my_vote = vote;
      }
    } else {
      // New vote
      await db.query(
        "INSERT INTO fft_votes (user_id, fft_id, vote) VALUES ($1, $2, $3)",
        [req.user.user_id, fft_id, vote]
      );
      await db.query("UPDATE ffts SET votes = votes + $1 WHERE id = $2", [vote, fft_id]);
      my_vote = vote;
    }

    res.json({ ok: true, my_vote });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// ─── GET /fft/mine ────────────────────────────────────────────────────────────
router.get("/mine", async (req, res) => {
  try {
    const { rows } = await db.query(
      `SELECT id, content, votes, created_at
       FROM ffts
       WHERE user_id = $1 AND deleted_at IS NULL
         AND created_at > NOW() - ($2 * INTERVAL '1 day')
       ORDER BY created_at DESC`,
      [req.user.user_id, MY_FFTS_DAYS]
    );
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// ─── DELETE /fft/:id ──────────────────────────────────────────────────────────
router.delete("/:id", async (req, res) => {
  try {
    const { rowCount } = await db.query(
      `UPDATE ffts SET deleted_at = NOW()
       WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL`,
      [req.params.id, req.user.user_id]
    );
    if (!rowCount) return res.status(404).json({ error: "FFT not found" });
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

module.exports = router;
