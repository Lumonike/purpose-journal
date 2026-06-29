const crypto = require("crypto");

const KEY_HEX = process.env.ENTRY_ENCRYPTION_KEY;
const KEY = KEY_HEX ? Buffer.from(KEY_HEX, "hex") : null;

function encrypt(text) {
  if (!KEY || text == null) return text ?? "";
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", KEY, iv);
  const enc = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `$enc$${iv.toString("base64")}:${tag.toString("base64")}:${enc.toString("base64")}`;
}

function decrypt(str) {
  if (!KEY || !str || !str.startsWith("$enc$")) return str ?? "";
  try {
    const [ivB64, tagB64, encB64] = str.slice(5).split(":");
    const iv  = Buffer.from(ivB64,  "base64");
    const tag = Buffer.from(tagB64, "base64");
    const enc = Buffer.from(encB64, "base64");
    const decipher = crypto.createDecipheriv("aes-256-gcm", KEY, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(enc), decipher.final()]).toString("utf8");
  } catch {
    return str;
  }
}

module.exports = { encrypt, decrypt };
