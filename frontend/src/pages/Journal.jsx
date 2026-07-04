import { useState, useEffect, useCallback, useRef } from "react";
import { api } from "../api/client";
import EntryTimer from "../components/EntryTimer";
import FFTModal from "../components/FFTModal";
import "./Journal.css";

const QUESTION_LABELS = {
  feelings:        "Feelings?",
  learned:         "Learned?",
  deep_moments:    "Deep moments?",
  why:             "Why?",
  what_did_you_do: "What'd you do again?",
  who:             "Who?",
  root_problems:   "Root problems?",
  anything:        "Write anything!",
};

export default function Journal() {
  const [entry, setEntry]         = useState(null);
  const [entries, setEntries]     = useState([]);
  const [content, setContent]     = useState("");
  const [loading, setLoading]     = useState(true);
  const [error, setError]         = useState("");
  const [showFFT, setShowFFT]     = useState(false);
  const [timerDone, setTimerDone] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const saveTimer = useRef(null);

  const loadEntry = useCallback(async (id) => {
    setLoading(true);
    setError("");
    setTimerDone(false);
    try {
      const data = id ? await api.getEntry(id) : await api.currentEntry();
      setEntry(data);
      setContent(data.responses?.["entry"] ?? "");
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadList = useCallback(async () => {
    try { setEntries(await api.listEntries()); } catch {}
  }, []);

  useEffect(() => { loadEntry(null); loadList(); }, [loadEntry, loadList]);

  function handleChange(e) {
    const val = e.target.value;
    setContent(val);
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      api.saveResponse(entry.id, "entry", val).catch(() => {});
    }, 800);
  }

  async function handleDeleteEntry(id) {
    if (!window.confirm("Delete this entry? This can't be undone.")) return;
    try {
      await api.deleteEntry(id);
      if (entry?.id === id) {
        await loadEntry(null);
      }
      await loadList();
    } catch (e) {
      setError(e.message);
    }
  }

  async function handleNewEntry() {
    setLoading(true);
    try {
      const data = await api.newEntry();
      setEntry(data);
      setContent(data.responses?.["entry"] ?? "");
      setTimerDone(false);
      await loadList();
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  if (loading) return <div className="journal-loading">Opening your journal…</div>;
  if (error)   return (
    <div className="journal-error">
      <p>{error}</p>
      <button className="btn-ghost mt-2" onClick={() => loadEntry(null)}>Try again</button>
    </div>
  );

  const prompts = (entry.featured_prompts || []).map((k) => QUESTION_LABELS[k]).filter(Boolean);

  return (
    <div className="journal-layout">

      {/* ── Sidebar ── */}
      <aside className={`journal-sidebar ${sidebarOpen ? "journal-sidebar--open" : ""}`}>
        <div className="sidebar-header">
          <span className="sidebar-title">entries</span>
          <button className="btn-icon sidebar-new" onClick={handleNewEntry} aria-label="New entry">+</button>
        </div>
        <ul className="sidebar-list">
          {entries.map((e) => (
            <li key={e.id} className="sidebar-entry">
              <button
                className={`sidebar-item ${entry?.id === e.id ? "sidebar-item--active" : ""}`}
                onClick={() => { loadEntry(e.id); setSidebarOpen(false); }}
              >
                {e.entry_number}
              </button>
              <button
                className="sidebar-delete"
                onClick={() => handleDeleteEntry(e.id)}
                aria-label={`Delete entry ${e.entry_number}`}
              >×</button>
            </li>
          ))}
        </ul>
      </aside>

      <button
        className="sidebar-toggle"
        onClick={() => setSidebarOpen((o) => !o)}
        aria-label="Toggle entry list"
      >{sidebarOpen ? "✕" : "☰"}</button>

      {/* ── Writing area ── */}
      <main className="journal-main">
        <div className="journal-inner">

          {/* Top row */}
          <div className="journal-header">
            <span className="journal-entry-label">Entry {entry.entry_number}</span>
            <EntryTimer onExpire={() => setTimerDone(true)} />
          </div>

          {/* Persistent prompts — always visible, don't disappear */}
          {prompts.length > 0 && (
            <div className="journal-prompts" aria-label="Today's prompts">
              {prompts.map((p) => (
                <span key={p} className="journal-prompt-chip">{p}</span>
              ))}
            </div>
          )}

          {/* The one text box */}
          <textarea
            className="journal-textarea"
            value={content}
            onChange={handleChange}
            placeholder="…"
            disabled={timerDone}
            aria-label="Journal entry"
            autoFocus
          />

          {timerDone && (
            <p className="journal-time-notice">10 minutes — your entry is saved.</p>
          )}

          {/* FFT button */}
          <div className="journal-footer">
            <button className="fft-btn" onClick={() => setShowFFT(true)}>
              ☁ Fruits for Thoughts
            </button>
          </div>

        </div>
      </main>

      {showFFT && <FFTModal onClose={() => setShowFFT(false)} />}
    </div>
  );
}
