"use strict";

const path = require("path");
const crypto = require("crypto");
const express = require("express");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const bcrypt = require("bcryptjs");
const { Pool } = require("pg");

const app = express();
app.set("trust proxy", 1);

const PORT = Number(process.env.PORT || 3000);
const DATABASE_URL = process.env.DATABASE_URL;
const SESSION_SECRET = process.env.SESSION_SECRET;

if (!DATABASE_URL) {
  console.error("Missing DATABASE_URL environment variable.");
  process.exit(1);
}
if (!SESSION_SECRET || SESSION_SECRET.length < 32) {
  console.error("SESSION_SECRET must be set to a random value of at least 32 characters.");
  process.exit(1);
}

const pool = new Pool({
  connectionString: DATABASE_URL,
  ssl: { rejectUnauthorized: false },
  max: 5,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000
});

const PUBLIC = path.join(__dirname, "public");
const PRIVATE = path.join(__dirname, "private");
const COOKIE_NAME = "eg_session";
const SESSION_DAYS = 7;

app.disable("x-powered-by");
app.use(helmet({
  crossOriginEmbedderPolicy: false,
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", "data:", "https:"],
      connectSrc: ["'self'"],
      frameAncestors: ["'none'"],
      objectSrc: ["'none'"],
      upgradeInsecureRequests: process.env.NODE_ENV === "production" ? [] : null
    }
  }
}));
app.use(express.json({ limit: "32kb" }));

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "ログイン試行回数が多すぎます。しばらく待ってから再試行してください。" }
});

function hashToken(token) {
  return crypto.createHmac("sha256", SESSION_SECRET).update(token).digest("hex");
}
function parseCookies(header = "") {
  const out = {};
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index < 0) continue;
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    try { out[key] = decodeURIComponent(value); } catch {}
  }
  return out;
}
function setSessionCookie(res, token) {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  res.setHeader("Set-Cookie",
    `${COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${SESSION_DAYS * 86400}${secure}`);
}
function clearSessionCookie(res) {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  res.setHeader("Set-Cookie",
    `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secure}`);
}
async function getUserFromRequest(req) {
  const token = parseCookies(req.headers.cookie)[COOKIE_NAME];
  if (!token || token.length > 200) return null;
  const tokenHash = hashToken(token);
  const result = await pool.query(
    `SELECT u.id, u.username, u.role, u.status
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = $1 AND s.expires_at > NOW()`,
    [tokenHash]
  );
  const user = result.rows[0];
  if (!user || user.status !== "active") return null;
  return user;
}
async function requireAuth(req, res, next) {
  try {
    req.user = await getUserFromRequest(req);
    if (!req.user) return res.status(401).json({ error: "ログインが必要です。" });
    next();
  } catch (error) { next(error); }
}
async function requireAdmin(req, res, next) {
  try {
    req.user = await getUserFromRequest(req);
    if (!req.user || req.user.role !== "admin") {
      // Do not disclose whether an admin endpoint or other accounts exist.
      return res.status(404).end();
    }
    next();
  } catch (error) { next(error); }
}
function requireSameOrigin(req, res, next) {
  const origin = req.get("origin");
  const expected = `${req.protocol}://${req.get("host")}`;
  if (!origin || origin !== expected) {
    return res.status(403).json({ error: "リクエスト元を確認できませんでした。" });
  }
  next();
}
function normalizeUrl(raw) {
  if (typeof raw !== "string" || !raw.trim() || raw.length > 2048) {
    throw new Error("URLを入力してください（最大2048文字）。");
  }
  let value = raw.trim();
  if (!/^[a-z][a-z0-9+.-]*:/i.test(value)) value = "https://" + value;
  let url;
  try { url = new URL(value); } catch { throw new Error("URLの形式が正しくありません。"); }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || !url.hostname) {
    throw new Error("HTTPまたはHTTPSのURLを入力してください。");
  }
  return url.href;
}

async function initializeDatabase() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id BIGSERIAL PRIMARY KEY,
      username VARCHAR(40) NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role VARCHAR(10) NOT NULL DEFAULT 'user' CHECK (role IN ('admin','user')),
      status VARCHAR(10) NOT NULL DEFAULT 'active' CHECK (status IN ('active','disabled')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash CHAR(64) PRIMARY KEY,
      user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS sessions_user_id_idx ON sessions(user_id);
    CREATE INDEX IF NOT EXISTS sessions_expires_at_idx ON sessions(expires_at);
    CREATE TABLE IF NOT EXISTS favorites (
      id BIGSERIAL PRIMARY KEY,
      user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      url TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(user_id, url)
    );
    CREATE INDEX IF NOT EXISTS favorites_user_id_idx ON favorites(user_id);
    CREATE TABLE IF NOT EXISTS history (
      id BIGSERIAL PRIMARY KEY,
      user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      url TEXT NOT NULL,
      opened_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS history_user_opened_idx ON history(user_id, opened_at DESC);
  `);
  await pool.query("DELETE FROM sessions WHERE expires_at < NOW()");
  console.log("Database schema is ready.");
}

const healthHandler = async (_req, res) => {
  try {
    await pool.query("SELECT 1");
    res.status(200).json({ status: "ok", database: "connected" });
  } catch {
    res.status(503).json({ status: "error", database: "unavailable" });
  }
};

// Public health endpoint for UptimeRobot and existing Render/API monitors.
app.get("/health", healthHandler);
app.get("/api/health", healthHandler);

app.post("/api/auth/login", loginLimiter, requireSameOrigin, async (req, res, next) => {
  try {
    const username = typeof req.body.username === "string" ? req.body.username.trim() : "";
    const password = typeof req.body.password === "string" ? req.body.password : "";
    if (!username || !password || username.length > 40 || password.length > 200) {
      return res.status(400).json({ error: "ユーザーIDとパスワードを入力してください。" });
    }
    const result = await pool.query(
      "SELECT id, username, password_hash, role, status FROM users WHERE username = $1",
      [username]
    );
    const user = result.rows[0];
    const valid = user && user.status === "active" && await bcrypt.compare(password, user.password_hash);
    if (!valid) return res.status(401).json({ error: "ユーザーIDまたはパスワードが正しくありません。" });

    const token = crypto.randomBytes(32).toString("base64url");
    const expiresAt = new Date(Date.now() + SESSION_DAYS * 86400000);
    await pool.query(
      "INSERT INTO sessions(token_hash, user_id, expires_at) VALUES($1,$2,$3)",
      [hashToken(token), user.id, expiresAt]
    );
    setSessionCookie(res, token);
    res.json({ user: { username: user.username, role: user.role } });
  } catch (error) { next(error); }
});

app.post("/api/auth/logout", requireSameOrigin, async (req, res, next) => {
  try {
    const token = parseCookies(req.headers.cookie)[COOKIE_NAME];
    if (token) await pool.query("DELETE FROM sessions WHERE token_hash = $1", [hashToken(token)]);
    clearSessionCookie(res);
    res.json({ ok: true });
  } catch (error) { next(error); }
});

app.get("/api/auth/me", async (req, res, next) => {
  try {
    const user = await getUserFromRequest(req);
    if (!user) return res.status(401).json({ error: "ログインしていません。" });
    res.json({ user: { username: user.username, role: user.role } });
  } catch (error) { next(error); }
});

app.get("/api/favorites", requireAuth, async (req, res, next) => {
  try {
    const result = await pool.query(
      "SELECT id, url, created_at FROM favorites WHERE user_id = $1 ORDER BY created_at DESC",
      [req.user.id]
    );
    res.json({ items: result.rows });
  } catch (error) { next(error); }
});
app.post("/api/favorites", requireAuth, requireSameOrigin, async (req, res, next) => {
  try {
    const url = normalizeUrl(req.body.url);
    const result = await pool.query(
      `INSERT INTO favorites(user_id,url) VALUES($1,$2)
       ON CONFLICT(user_id,url) DO NOTHING RETURNING id,url,created_at`,
      [req.user.id, url]
    );
    if (!result.rowCount) return res.status(409).json({ error: "既にお気に入りに登録されています。" });
    res.status(201).json({ item: result.rows[0] });
  } catch (error) {
    if (error.message.startsWith("URL")) return res.status(400).json({ error: error.message });
    next(error);
  }
});
app.delete("/api/favorites/:id", requireAuth, requireSameOrigin, async (req, res, next) => {
  try {
    await pool.query("DELETE FROM favorites WHERE id=$1 AND user_id=$2", [req.params.id, req.user.id]);
    res.json({ ok: true });
  } catch (error) { next(error); }
});

app.get("/api/history", requireAuth, async (req, res, next) => {
  try {
    const result = await pool.query(
      "SELECT id,url,opened_at FROM history WHERE user_id=$1 ORDER BY opened_at DESC LIMIT 30",
      [req.user.id]
    );
    res.json({ items: result.rows });
  } catch (error) { next(error); }
});
app.post("/api/history", requireAuth, requireSameOrigin, async (req, res, next) => {
  try {
    const url = normalizeUrl(req.body.url);
    await pool.query("INSERT INTO history(user_id,url) VALUES($1,$2)", [req.user.id, url]);
    await pool.query(
      `DELETE FROM history WHERE user_id=$1 AND id NOT IN
       (SELECT id FROM history WHERE user_id=$1 ORDER BY opened_at DESC,id DESC LIMIT 30)`,
      [req.user.id]
    );
    res.status(201).json({ ok: true });
  } catch (error) {
    if (error.message.startsWith("URL")) return res.status(400).json({ error: error.message });
    next(error);
  }
});
app.delete("/api/history", requireAuth, requireSameOrigin, async (req, res, next) => {
  try {
    await pool.query("DELETE FROM history WHERE user_id=$1", [req.user.id]);
    res.json({ ok: true });
  } catch (error) { next(error); }
});

// Admin pages and APIs are deliberately separated from the ordinary user surface.
app.get("/admin", requireAdmin, (_req, res) => res.sendFile(path.join(PRIVATE, "admin.html")));
app.get("/api/admin/users", requireAdmin, async (_req, res, next) => {
  try {
    const result = await pool.query(
      "SELECT id,username,role,status,created_at FROM users ORDER BY created_at DESC"
    );
    res.json({ users: result.rows });
  } catch (error) { next(error); }
});
app.post("/api/admin/users", requireAdmin, requireSameOrigin, async (req, res, next) => {
  try {
    const username = typeof req.body.username === "string" ? req.body.username.trim() : "";
    const password = typeof req.body.password === "string" ? req.body.password : "";
    const role = req.body.role === "admin" ? "admin" : "user";
    if (!/^[A-Za-z0-9._-]{3,40}$/.test(username)) {
      return res.status(400).json({ error: "IDは英数字と . _ - を使った3〜40文字にしてください。" });
    }
    if (password.length < 12 || password.length > 200) {
      return res.status(400).json({ error: "パスワードは12文字以上にしてください。" });
    }
    const passwordHash = await bcrypt.hash(password, 12);
    const result = await pool.query(
      `INSERT INTO users(username,password_hash,role) VALUES($1,$2,$3)
       RETURNING id,username,role,status,created_at`,
      [username, passwordHash, role]
    );
    res.status(201).json({ user: result.rows[0] });
  } catch (error) {
    if (error.code === "23505") return res.status(409).json({ error: "そのユーザーIDは既に使われています。" });
    next(error);
  }
});
app.patch("/api/admin/users/:id", requireAdmin, requireSameOrigin, async (req, res, next) => {
  try {
    const status = req.body.status;
    if (!["active", "disabled"].includes(status)) return res.status(400).json({ error: "状態が正しくありません。" });
    if (String(req.user.id) === String(req.params.id)) return res.status(400).json({ error: "自分自身の利用状態は変更できません。" });
    const result = await pool.query(
      "UPDATE users SET status=$1,updated_at=NOW() WHERE id=$2 RETURNING id,username,role,status,created_at",
      [status, req.params.id]
    );
    if (!result.rowCount) return res.status(404).json({ error: "ユーザーが見つかりません。" });
    if (status === "disabled") await pool.query("DELETE FROM sessions WHERE user_id=$1", [req.params.id]);
    res.json({ user: result.rows[0] });
  } catch (error) { next(error); }
});
app.delete("/api/admin/users/:id", requireAdmin, requireSameOrigin, async (req, res, next) => {
  try {
    if (String(req.user.id) === String(req.params.id)) return res.status(400).json({ error: "自分自身は削除できません。" });
    const target = await pool.query("SELECT role FROM users WHERE id=$1", [req.params.id]);
    if (!target.rowCount) return res.status(404).json({ error: "ユーザーが見つかりません。" });
    if (target.rows[0].role === "admin") {
      const admins = await pool.query("SELECT COUNT(*)::int AS count FROM users WHERE role='admin' AND status='active'");
      if (admins.rows[0].count <= 1) return res.status(400).json({ error: "最後の有効な管理者は削除できません。" });
    }
    await pool.query("DELETE FROM users WHERE id=$1", [req.params.id]);
    res.json({ ok: true });
  } catch (error) { next(error); }
});

app.use(express.static(PUBLIC, {
  index: "index.html",
  setHeaders(res, filePath) {
    if (filePath.endsWith("sw.js")) {
      res.setHeader("Service-Worker-Allowed", "/pay/");
      res.setHeader("Cache-Control", "no-cache");
    }
    if (filePath.endsWith(".json")) res.setHeader("Cache-Control", "no-cache");
  }
}));

app.use((err, _req, res, _next) => {
  console.error(err);
  if (res.headersSent) return;
  res.status(500).json({ error: "サーバー内部でエラーが発生しました。" });
});

initializeDatabase().then(() => {
  const server = app.listen(PORT, () => console.log(`Neon listening on ${PORT}`));
  const shutdown = async () => {
    server.close(async () => { await pool.end(); process.exit(0); });
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}).catch((error) => {
  console.error("Database initialization failed:", error);
  process.exit(1);
});
