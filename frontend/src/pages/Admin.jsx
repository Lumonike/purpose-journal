import { useState, useEffect, useRef } from "react";
import "./Admin.css";

const BASE = import.meta.env.VITE_API_URL || "http://localhost:3001";

async function adminRequest(method, path, body, token) {
  const res = await fetch(`${BASE}/admin${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}

function fmt(iso) {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

// ─── Login ────────────────────────────────────────────────────────────────────
function LoginForm({ onLogin }) {
  const [pw, setPw] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const { token } = await adminRequest("POST", "/login", { password: pw });
      onLogin(token);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="admin-login-wrap">
      <div className="admin-login-box">
        <h1 className="admin-login-title">Admin</h1>
        <form onSubmit={handleSubmit}>
          <div className="field">
            <label htmlFor="admin-pw">Password</label>
            <input id="admin-pw" type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoFocus required />
          </div>
          {error && <p className="field-error mb-1">{error}</p>}
          <button type="submit" className="btn-primary w-full" disabled={loading}>
            {loading ? "…" : "Sign in"}
          </button>
        </form>
      </div>
    </div>
  );
}

// ─── Users tab ────────────────────────────────────────────────────────────────
function UsersTab({ token }) {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [deleting, setDeleting] = useState(null);
  const [deleteMsg, setDeleteMsg] = useState("");

  useEffect(() => {
    adminRequest("GET", "/users", null, token)
      .then(setUsers)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [token]);

  async function handleDelete(id, username, hasEmail) {
    const warn = hasEmail
      ? `Delete "${username}"? Their data will be emailed to them first.`
      : `Delete "${username}"? They have no email — data cannot be sent.`;
    if (!confirm(warn)) return;
    setDeleting(id);
    setDeleteMsg("");
    try {
      const r = await adminRequest("DELETE", `/users/${id}`, null, token);
      setUsers((u) => u.filter((x) => x.id !== id));
      setDeleteMsg(r.email_sent ? `Deleted. Export emailed to ${username}.` : `Deleted. No email on file — data was not sent.`);
    } catch (e) {
      alert(e.message);
    } finally {
      setDeleting(null);
    }
  }

  if (loading) return <p className="text-muted">Loading…</p>;
  if (error)   return <p className="field-error">{error}</p>;

  return (
    <>
      {deleteMsg && <p className="admin-banner">{deleteMsg}</p>}
      <div className="admin-table-wrap">
        <table className="admin-table">
          <thead>
            <tr>
              <th>Username</th><th>Email</th><th>Phone</th><th>2FA</th>
              <th>Entries</th><th>FFTs</th><th>Joined</th><th>Last active</th><th></th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <td className="admin-username">{u.username}</td>
                <td className="admin-contact">{u.email ?? <span className="text-faint">—</span>}</td>
                <td className="admin-contact">{u.phone ?? <span className="text-faint">—</span>}</td>
                <td>{u.two_fa_enabled ? <span className="admin-2fa-on">on</span> : <span className="text-faint">off</span>}</td>
                <td className="admin-num">{u.entry_count}</td>
                <td className="admin-num">{u.fft_count}</td>
                <td className="admin-date">{fmt(u.created_at)}</td>
                <td className="admin-date">{fmt(u.last_active_at)}</td>
                <td>
                  <button
                    className="btn-danger admin-delete"
                    onClick={() => handleDelete(u.id, u.username, !!u.email)}
                    disabled={deleting === u.id}
                  >
                    {deleting === u.id ? "…" : "Delete"}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

// ─── Top FFTs tab ─────────────────────────────────────────────────────────────
function FFTsTab({ token }) {
  const [ffts, setFfts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    adminRequest("GET", "/ffts", null, token)
      .then(setFfts)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [token]);

  if (loading) return <p className="text-muted">Loading…</p>;
  if (error)   return <p className="field-error">{error}</p>;
  if (!ffts.length) return <p className="text-muted">No FFTs yet.</p>;

  return (
    <div className="admin-table-wrap">
      <table className="admin-table">
        <thead>
          <tr><th>#</th><th>Thought</th><th>Votes</th><th>Author</th><th>Date</th></tr>
        </thead>
        <tbody>
          {ffts.map((f, i) => (
            <tr key={f.id}>
              <td className="admin-rank">{i + 1}</td>
              <td className="admin-fft-content">{f.content}</td>
              <td className="admin-num admin-votes">{f.votes > 0 ? `+${f.votes}` : f.votes}</td>
              <td className="admin-contact">{f.author}</td>
              <td className="admin-date">{fmt(f.created_at)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ─── Restore tab ──────────────────────────────────────────────────────────────
function RestoreTab({ token }) {
  const [preview, setPreview]   = useState(null);
  const [parsed, setParsed]     = useState(null);
  const [result, setResult]     = useState(null);
  const [error, setError]       = useState("");
  const [loading, setLoading]   = useState(false);
  const fileRef = useRef();

  function handleFile(e) {
    const file = e.target.files[0];
    if (!file) return;
    setError(""); setPreview(null); setParsed(null); setResult(null);
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const data = JSON.parse(ev.target.result);
        if (!data.username) throw new Error("Missing username field");
        setParsed(data);
        setPreview({
          username: data.username,
          email: data.email ?? "—",
          entries: (data.entries ?? []).length,
          ffts: (data.ffts ?? []).length,
        });
      } catch (e) {
        setError("Invalid JSON file: " + e.message);
      }
    };
    reader.readAsText(file);
  }

  async function handleRestore() {
    if (!parsed) return;
    setLoading(true);
    setError("");
    setResult(null);
    try {
      const r = await adminRequest("POST", "/restore", parsed, token);
      setResult(r);
      setParsed(null);
      setPreview(null);
      if (fileRef.current) fileRef.current.value = "";
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="admin-restore">
      <p className="text-muted admin-restore-desc">
        Upload a <code>purpose_journal_export.json</code> file to restore an account.
        Journal entries and Fruits for Thoughts will be recreated. FFT vote counts are not restored.
      </p>

      <label className="admin-file-label">
        <input ref={fileRef} type="file" accept=".json,application/json" onChange={handleFile} className="admin-file-input" />
        <span className="btn-ghost">Choose file…</span>
        {preview && <span className="admin-file-name">{preview.username}.json</span>}
      </label>

      {error && <p className="field-error mt-1">{error}</p>}

      {preview && (
        <div className="admin-restore-preview">
          <div className="admin-restore-row"><span>Username</span><strong>{preview.username}</strong></div>
          <div className="admin-restore-row"><span>Email</span><span>{preview.email}</span></div>
          <div className="admin-restore-row"><span>Entries</span><span>{preview.entries}</span></div>
          <div className="admin-restore-row"><span>FFTs</span><span>{preview.ffts}</span></div>
          <button className="btn-primary mt-2" onClick={handleRestore} disabled={loading}>
            {loading ? "Restoring…" : "Restore account"}
          </button>
        </div>
      )}

      {result && (
        <div className="admin-restore-result">
          <p><strong>Restored:</strong> @{result.username}</p>
          <p>{result.entries_restored} entries · {result.ffts_restored} FFTs</p>
          {result.email_sent && <p className="admin-ok">Password reset link emailed.</p>}
          {result.temp_password && (
            <div className="admin-temp-pw">
              <p>No email on file. Give this temporary password to the user:</p>
              <code>{result.temp_password}</code>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ─── Dashboard ────────────────────────────────────────────────────────────────
function Dashboard({ token, onLogout }) {
  const [tab, setTab]   = useState("users");
  const [stats, setStats] = useState(null);

  useEffect(() => {
    adminRequest("GET", "/stats", null, token).then(setStats).catch(() => {});
  }, [token]);

  async function handleLogout() {
    await adminRequest("POST", "/logout", null, token).catch(() => {});
    onLogout();
  }

  return (
    <div className="admin-page">
      <div className="admin-inner">
        <div className="admin-header">
          <h1>Admin</h1>
          <button className="btn-ghost" onClick={handleLogout}>Sign out</button>
        </div>

        {stats && (
          <div className="admin-stats">
            {[
              ["users",    stats.total_users],
              ["entries",  stats.total_entries],
              ["FFTs",     stats.total_ffts],
              ["active 7d",stats.active_7d],
            ].map(([label, val]) => (
              <div key={label} className="admin-stat">
                <span className="admin-stat-val">{val}</span>
                <span className="admin-stat-label">{label}</span>
              </div>
            ))}
          </div>
        )}

        <div className="admin-tabs">
          {[["users","Users"],["ffts","Top FFTs"],["restore","Restore"]].map(([key, label]) => (
            <button
              key={key}
              className={`admin-tab ${tab === key ? "admin-tab--active" : ""}`}
              onClick={() => setTab(key)}
            >{label}</button>
          ))}
        </div>

        <div className="admin-tab-content">
          {tab === "users"   && <UsersTab   token={token} />}
          {tab === "ffts"    && <FFTsTab    token={token} />}
          {tab === "restore" && <RestoreTab token={token} />}
        </div>
      </div>
    </div>
  );
}

// ─── Root ─────────────────────────────────────────────────────────────────────
export default function Admin() {
  const [token, setToken] = useState(() => localStorage.getItem("admin_token") ?? null);

  function handleLogin(t) { localStorage.setItem("admin_token", t); setToken(t); }
  function handleLogout()  { localStorage.removeItem("admin_token"); setToken(null); }

  if (!token) return <LoginForm onLogin={handleLogin} />;
  return <Dashboard token={token} onLogout={handleLogout} />;
}
