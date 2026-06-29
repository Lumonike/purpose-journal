const nodemailer = require("nodemailer");

let _transporter = null;

function getTransporter() {
  if (!_transporter) {
    _transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: parseInt(process.env.SMTP_PORT || "587", 10),
      secure: process.env.SMTP_PORT === "465",
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS,
      },
    });
  }
  return _transporter;
}

async function sendMail({ to, subject, text, attachments }) {
  await getTransporter().sendMail({
    from: process.env.MAIL_FROM,
    to,
    subject,
    text,
    ...(attachments ? { attachments } : {}),
  });
}

module.exports = { sendMail };
