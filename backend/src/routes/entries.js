const express = require("express");
const db = require("../db");
const { requireAuth } = require("../middleware/auth");
const { encrypt, decrypt } = require("../lib/encrypt");

const router = express.Router();
router.use(requireAuth);

// "entry" is the main free-write textarea key used by the Journal page.
// The rest are the rotating prompt questions shown as chips.
const ALL_QUESTIONS = [
  "entry",
  "feelings",
  "learned",
  "deep_moments",
  "why",
  "what_did_you_do",
  "who",
  "root_problems",
  "anything",
];
const PROMPT_QUESTIONS = ALL_QUESTIONS.filter((q) => q !== "entry");
const WINDOW_HOURS = 18;

async function loadEntry(entryId, userId) {
  const { rows: [entry] } = await db.query(
    `SELECT id, entry_number, created_at, last_edited_at
     FROM entries WHERE id = $1 AND user_id = $2`,
    [entryId, userId]
  );
  if (!entry) return null;

  const { rows: prompts } = await db.query(
    "SELECT question_key FROM entry_prompts WHERE entry_id = $1",
    [entryId]
  );
  const { rows: responses } = await db.query(
    "SELECT question_key, content FROM entry_responses WHERE entry_id = $1",
    [entryId]
  );

  const responseMap = {};
  for (const r of responses) responseMap[r.question_key] = decrypt(r.content);

  return {
    ...entry,
    featured_prompts: prompts.map((p) => p.question_key),
    all_questions: ALL_QUESTIONS,
    responses: responseMap,
  };
}

async function createEntry(userId) {
  // Avoid repeating the previous entry's prompts
  const { rows: last } = await db.query(
    "SELECT id FROM entries WHERE user_id = $1 ORDER BY entry_number DESC LIMIT 1",
    [userId]
  );

  let prevPrompts = [];
  if (last.length) {
    const { rows } = await db.query(
      "SELECT question_key FROM entry_prompts WHERE entry_id = $1",
      [last[0].id]
    );
    prevPrompts = rows.map((r) => r.question_key);
  }

  const pool = PROMPT_QUESTIONS.filter((q) => !prevPrompts.includes(q));
  const source = pool.length >= 3 ? pool : PROMPT_QUESTIONS;
  const shuffled = [...source].sort(() => Math.random() - 0.5);
  const featured = shuffled.slice(0, 3);

  const { rows: [newEntry] } = await db.query(
    `INSERT INTO entries (user_id, entry_number)
     SELECT $1, COALESCE(MAX(entry_number), 0) + 1 FROM entries WHERE user_id = $1
     RETURNING id, entry_number, created_at, last_edited_at`,
    [userId]
  );

  for (const key of featured) {
    await db.query(
      "INSERT INTO entry_prompts (entry_id, question_key) VALUES ($1, $2)",
      [newEntry.id, key]
    );
  }

  return {
    ...newEntry,
    featured_prompts: featured,
    all_questions: ALL_QUESTIONS,
    responses: {},
  };
}

// ─── GET /entries ─────────────────────────────────────────────────────────────
router.get("/", async (req, res) => {
  try {
    const { rows } = await db.query(
      `SELECT id, entry_number, created_at, last_edited_at
       FROM entries WHERE user_id = $1 ORDER BY entry_number DESC`,
      [req.user.user_id]
    );
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// ─── GET /entries/current ─────────────────────────────────────────────────────
router.get("/current", async (req, res) => {
  try {
    const { rows } = await db.query(
      "SELECT id, created_at FROM entries WHERE user_id = $1 ORDER BY entry_number DESC LIMIT 1",
      [req.user.user_id]
    );

    if (rows.length) {
      const ageMs = Date.now() - new Date(rows[0].created_at).getTime();
      if (ageMs < WINDOW_HOURS * 3_600_000) {
        const entry = await loadEntry(rows[0].id, req.user.user_id);
        return res.json(entry);
      }
    }

    const entry = await createEntry(req.user.user_id);
    res.json(entry);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// ─── POST /entries ────────────────────────────────────────────────────────────
router.post("/", async (req, res) => {
  try {
    const entry = await createEntry(req.user.user_id);
    res.status(201).json(entry);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// ─── GET /entries/:id ─────────────────────────────────────────────────────────
router.get("/:id", async (req, res) => {
  try {
    const entry = await loadEntry(req.params.id, req.user.user_id);
    if (!entry) return res.status(404).json({ error: "Entry not found" });
    res.json(entry);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// ─── PUT /entries/:id ─────────────────────────────────────────────────────────
router.put("/:id", async (req, res) => {
  const { question_key, content } = req.body;
  if (!question_key || !ALL_QUESTIONS.includes(question_key))
    return res.status(400).json({ error: "Invalid question_key" });

  try {
    const { rows } = await db.query(
      "SELECT id FROM entries WHERE id = $1 AND user_id = $2",
      [req.params.id, req.user.user_id]
    );
    if (!rows.length) return res.status(404).json({ error: "Entry not found" });

    const encrypted = encrypt(content ?? "");
    await db.query(
      `INSERT INTO entry_responses (entry_id, question_key, content)
       VALUES ($1, $2, $3)
       ON CONFLICT (entry_id, question_key)
       DO UPDATE SET content = EXCLUDED.content, updated_at = NOW()`,
      [req.params.id, question_key, encrypted]
    );
    await db.query(
      "UPDATE entries SET last_edited_at = NOW() WHERE id = $1",
      [req.params.id]
    );
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// ─── DELETE /entries/:id ──────────────────────────────────────────────────────
router.delete("/:id", async (req, res) => {
  try {
    const { rows } = await db.query(
      "DELETE FROM entries WHERE id = $1 AND user_id = $2 RETURNING id",
      [req.params.id, req.user.user_id]
    );
    if (!rows.length) return res.status(404).json({ error: "Entry not found" });
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

module.exports = router;
