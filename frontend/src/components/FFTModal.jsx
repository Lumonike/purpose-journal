import { useState, useEffect } from "react";
import { api } from "../api/client";
import "./FFTModal.css";

function ms2h(ms) {
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

export default function FFTModal({ onClose }) {
  // view: "loading" | "mail" | "receive" | "wait"
  const [view, setView]         = useState("loading");
  const [thoughts, setThoughts] = useState(["", ""]);
  const [ffts, setFfts]         = useState([]);
  const [votes, setVotes]       = useState({});
  const [resetMs, setResetMs]   = useState(0);
  const [mailResetMs, setMailResetMs] = useState(0);
  const [error, setError]       = useState("");
  const [sending, setSending]   = useState(false);
  const [loadingFFTs, setLoadingFFTs] = useState(false);

  useEffect(() => {
    api.fftCooldown().then((d) => {
      if (d.mailCooldownMs === 0) {
        setView("mail");
      } else if (d.receiveCooldownMs > 0) {
        // Already received this cycle — load stored FFTs
        setMailResetMs(d.mailCooldownMs);
        loadReceived();
      } else {
        // Mailed but not yet received (e.g. closed modal mid-flow)
        setMailResetMs(d.mailCooldownMs);
        loadReceived();
      }
    });
  }, []);

  async function loadReceived() {
    setLoadingFFTs(true);
    try {
      const data = await api.receiveFFT();
      setFfts(data.ffts);
      setResetMs(data.resetMs ?? 0);
      const v = {};
      data.ffts.forEach((f) => { v[f.id] = f.my_vote; });
      setVotes(v);
      setView("receive");
    } catch (e) {
      setError(e.message);
      setView("mail");
    } finally {
      setLoadingFFTs(false);
    }
  }

  function setThought(i, val) {
    setThoughts((t) => { const n = [...t]; n[i] = val; return n; });
  }

  async function handleSend() {
    const toSend = thoughts.map((t) => t.trim()).filter(Boolean);
    if (!toSend.length) { setError("Write at least one thought."); return; }
    setSending(true);
    setError("");
    try {
      await api.mailFFT(toSend);
      await loadReceived();
    } catch (e) {
      setError(e.message);
      setSending(false);
    }
  }

  async function handleVote(id, dir) {
    const prev = votes[id] || 0;
    setVotes((v) => ({ ...v, [id]: prev === dir ? 0 : dir }));
    try {
      const res = await api.voteFFT(id, dir);
      setVotes((v) => ({ ...v, [id]: res.my_vote }));
    } catch {
      setVotes((v) => ({ ...v, [id]: prev }));
    }
  }

  const title = view === "receive" ? "From the cloud" : "Fruits for Thoughts";

  return (
    <div className="overlay" onClick={onClose} role="dialog" aria-modal="true">
      <div className="modal fft-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>{title}</h2>
          <button className="modal-close" onClick={onClose} aria-label="Close">×</button>
        </div>

        {view === "loading" && <div className="fft-body fft-loading">…</div>}

        {view === "mail" && (
          <div className="fft-body">
            <p className="fft-sub">
              Send up to 2 anonymous thoughts to the cloud.{" "}
              <strong>No personal information.</strong>
            </p>
            <div className="fft-inputs">
              {thoughts.map((t, i) => (
                <textarea
                  key={i}
                  className="fft-textarea"
                  value={t}
                  onChange={(e) => setThought(i, e.target.value)}
                  placeholder={`Thought ${i + 1}…`}
                  maxLength={500}
                  rows={3}
                />
              ))}
            </div>
            {error && <p className="field-error mt-1">{error}</p>}
            <div className="fft-actions">
              <button className="btn-ghost" onClick={onClose}>Cancel</button>
              <button className="btn-primary" onClick={handleSend} disabled={sending || loadingFFTs}>
                {sending || loadingFFTs ? "…" : "Send"}
              </button>
            </div>
          </div>
        )}

        {view === "receive" && (
          <div className="fft-body">
            {resetMs > 0 && (
              <p className="fft-sub fft-reset-note">
                Resets in <strong>{ms2h(resetMs)}</strong>
                {mailResetMs > 0 && <> · can send again in <strong>{ms2h(mailResetMs)}</strong></>}
              </p>
            )}
            {ffts.length === 0 ? (
              <p className="fft-sub">Nothing in the cloud yet — be the first to add thoughts.</p>
            ) : (
              <ul className="fft-list">
                {ffts.map((f) => (
                  <li key={f.id} className={`fft-item ${f.is_mine ? "fft-item--mine" : ""}`}>
                    <p className="fft-content">{f.content}</p>
                    <div className="fft-item-footer">
                      {f.is_mine && <span className="fft-mine-label">yours</span>}
                      <div className="fft-vote-group">
                        <button
                          className={`btn-icon fft-vote ${votes[f.id] === 1 ? "fft-vote--up fft-vote--active" : ""}`}
                          onClick={() => handleVote(f.id, 1)}
                          aria-label="Upvote"
                          aria-pressed={votes[f.id] === 1}
                        >↑</button>
                        <button
                          className={`btn-icon fft-vote ${votes[f.id] === -1 ? "fft-vote--down fft-vote--active" : ""}`}
                          onClick={() => handleVote(f.id, -1)}
                          aria-label="Downvote"
                          aria-pressed={votes[f.id] === -1}
                        >↓</button>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <button className="btn-primary w-full mt-2" onClick={onClose}>Done</button>
          </div>
        )}
      </div>
    </div>
  );
}
