const db = require("../db");

async function requireAuth(req, res, next) {
  const auth = req.headers.authorization;
  if (!auth?.startsWith("Bearer ")) return res.status(401).json({ error: "Unauthorized" });
  const token = auth.slice(7);
  try {
    const { rows } = await db.query(
      `SELECT s.user_id, u.username, u.theme
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token = $1 AND s.expires_at > NOW()`,
      [token]
    );
    if (!rows.length) return res.status(401).json({ error: "Unauthorized" });
    req.user = rows[0];
    // Fire-and-forget to avoid adding latency on every request
    db.query("UPDATE users SET last_active_at = NOW() WHERE id = $1", [rows[0].user_id]).catch(() => {});
    next();
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
}

module.exports = { requireAuth };
