const express = require("express");
const cors = require("cors");
const compression = require("compression");
const rateLimit = require("express-rate-limit");
const authRoutes = require("./routes/auth");
const entriesRoutes = require("./routes/entries");
const fftRoutes = require("./routes/fft");
const adminRoutes = require("./routes/admin");
const { startCleanupJobs } = require("./jobs/cleanup");

const app = express();
const PORT = process.env.PORT || 3001;

app.set("trust proxy", 1);

app.use(cors({
  origin: process.env.FRONTEND_URL || "http://localhost:5173",
  credentials: true,
}));

// Compress all API responses
app.use(compression({ level: 6 }));

app.use(express.json({ limit: "64kb" }));

app.use(rateLimit({
  windowMs: 60 * 1000,
  max: 200,
  standardHeaders: true,
  legacyHeaders: false,
}));

app.use("/auth", authRoutes);
app.use("/entries", entriesRoutes);
app.use("/fft", fftRoutes);
app.use("/admin", adminRoutes);

app.get("/health", (_req, res) => res.json({ ok: true }));

const server = app.listen(PORT, () => {
  console.log(`Backend listening on port ${PORT}`);
  startCleanupJobs();
});

// Match nginx keepalive so connections stay warm
server.keepAliveTimeout = 65000;
server.headersTimeout   = 66000;
