import { useState, useEffect } from "react";
import { api } from "../api/client";
import "./FFTS.css";

function timeAgo(iso) {
  const diff = Date.now() - new Date(iso).getTime();
  const d = Math.floor(diff / 86400000);
  const h = Math.floor(diff / 3600000);
  const m = Math.floor(diff / 60000);
  if (d >= 1) return `${d}d ago`;
  if (h >= 1) return `${h}h ago`;
  if (m >= 1) return `${m}m ago`;
  return "just now";
}

export default function FFTS() {
  const [ffts, setFfts]       = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError]     = useState("");
  const [deleting, setDeleting] = useState(null);

  useEffect(() => {
    api.myFFTs()
      .then(setFfts)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  async function handleDelete(id) {
    if (!confirm("Permanently delete this thought?")) return;
    setDeleting(id);
    try {
      await api.deleteFFT(id);
      setFfts((f) => f.filter((x) => x.id !== id));
    } catch (e) {
      alert(e.message);
    } finally {
      setDeleting(null);
    }
  }

  return (
    <div className="ffts-page">
      <div className="ffts-inner">
        <div className="ffts-header">
          <h2>My Fruits for Thoughts</h2>
          <p className="text-muted">Thoughts you've sent in the past two weeks.</p>
        </div>

        {loading && <p className="text-muted" style={{ fontStyle: "italic" }}>Loading…</p>}
        {error   && <p className="field-error">{error}</p>}

        {!loading && ffts.length === 0 && !error && (
          <div className="ffts-empty">
            <p>You haven't sent any thoughts yet.</p>
            <p className="text-faint">Use the ☁ button in your journal to send some.</p>
          </div>
        )}

        <ul className="ffts-list">
          {ffts.map((f) => (
            <li key={f.id} className="ffts-item">
              <p className="ffts-content">{f.content}</p>
              <div className="ffts-item-footer">
                <span className="text-faint">{timeAgo(f.created_at)}</span>
                <button
                  className="btn-danger ffts-delete"
                  onClick={() => handleDelete(f.id)}
                  disabled={deleting === f.id}
                >
                  {deleting === f.id ? "…" : "Delete"}
                </button>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
