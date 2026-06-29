const cron = require("node-cron");
const db = require("../db");
const { sendMail } = require("../lib/mail");
const { decrypt } = require("../lib/encrypt");

async function buildJournalText(userId, username) {
  const { rows } = await db.query(
    `SELECT e.entry_number, er.question_key, er.content
     FROM entries e
     JOIN entry_responses er ON er.entry_id = e.id
     WHERE e.user_id = $1
     ORDER BY e.entry_number ASC, er.question_key ASC`,
    [userId]
  );

  if (!rows.length) return null;

  const lines = [`Journal export for ${username}`, ""];
  let lastNum = null;
  for (const r of rows) {
    if (r.entry_number !== lastNum) {
      lines.push(`\n--- Entry ${r.entry_number} ---`);
      lastNum = r.entry_number;
    }
    lines.push(`${r.question_key}: ${decrypt(r.content)}`);
  }
  return lines.join("\n");
}

async function runCleanup() {
  console.log("[cleanup] starting");
  try {
    const { rows: inactive } = await db.query(
      `SELECT id, username, email FROM users
       WHERE last_active_at < NOW() - INTERVAL '2 months'`
    );

    for (const user of inactive) {
      if (user.email) {
        try {
          const text = await buildJournalText(user.id, user.username);
          await sendMail({
            to: user.email,
            subject: "Your Purpose Journal — goodbye, and here's your data",
            text: [
              `Hello ${user.username},`,
              "",
              "Your Purpose Journal account is being deleted due to 2 months of inactivity.",
              "Here is an export of your journal entries:",
              "",
              text || "(no entries)",
              "",
              "— Purpose Journal",
            ].join("\n"),
          });
        } catch (e) {
          console.error(`[cleanup] email failed for ${user.username}:`, e.message);
        }
      }
      await db.query("DELETE FROM users WHERE id = $1", [user.id]);
      console.log(`[cleanup] deleted inactive user: ${user.username}`);
    }

    // Purge expired records to keep tables lean
    await db.query("DELETE FROM login_attempts WHERE attempted_at < NOW() - INTERVAL '1 day'");
    await db.query("DELETE FROM two_fa_codes WHERE expires_at < NOW()");
    await db.query("DELETE FROM password_reset_tokens WHERE expires_at < NOW()");

    console.log("[cleanup] done");
  } catch (err) {
    console.error("[cleanup] error:", err);
  }
}

function startCleanupJobs() {
  cron.schedule("0 2 * * *", runCleanup, { timezone: "UTC" });
  console.log("[cleanup] cron scheduled (daily 02:00 UTC)");
}

module.exports = { startCleanupJobs };
