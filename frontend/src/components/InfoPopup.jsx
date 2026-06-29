import { useEffect } from "react";
import "./InfoPopup.css";

export default function InfoPopup({ onClose }) {
  // Close on Escape
  useEffect(() => {
    const handler = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [onClose]);

  return (
    <div className="overlay" onClick={onClose} role="dialog" aria-modal="true" aria-label="About Purpose Journal">
      <div className="modal info-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>About this journal</h2>
          <button className="modal-close" onClick={onClose} aria-label="Close">×</button>
        </div>

        <div className="info-section">
          <h3>The idea</h3>
          <p>
            Purpose is not the reason you started something — it's the reason
            you keep doing it. You find it through reflection, not prediction.
            This journal puts the <em>doing</em> before the <em>thinking</em>.
            Write first. Understand later.
          </p>
        </div>

        <div className="info-section">
          <h3>No dates</h3>
          <p>
            Entries don't show dates. This removes the pressure to write daily
            and makes picking back up feel natural. After 18 hours of no
            activity, a fresh entry begins automatically — you can always go
            back to edit an older one.
          </p>
        </div>

        <div className="info-section">
          <h3>The 10-minute limit</h3>
          <p>
            Each entry has a 10-minute window. Constraint helps you get to
            the point. The timer is yours — it's not a deadline, it's a
            suggestion to stop overthinking.
          </p>
        </div>

        <div className="info-section">
          <h3>Prompts</h3>
          <p>
            Three questions are highlighted each entry. You can answer any
            of the eight or skip them all. The prompts rotate so no single
            question becomes a ritual.
          </p>
          <ul className="info-list">
            <li>Feelings?</li>
            <li>Learned?</li>
            <li>Deep moments?</li>
            <li>Why?</li>
            <li>What'd you do again?</li>
            <li>Who?</li>
            <li>Root problems?</li>
            <li>Write anything!</li>
          </ul>
        </div>

        <div className="info-section">
          <h3>Fruits for Thoughts (FFT)</h3>
          <p>
            After writing, you can mail up to 2 short anonymous thoughts to
            the cloud — a sentence, a feeling, a question. Do not include
            personal information. After a 12-hour cooldown you'll receive 5
            anonymous thoughts from others. One of them is guaranteed to be
            one you sent.
          </p>
          <p>
            You can upvote or downvote the thoughts you receive. You won't
            see any counts — only your own vote. More-upvoted thoughts appear
            more often. A thought with fewer than −2 votes is only ever shown
            to the person who wrote it.
          </p>
          <p>
            Your sent thoughts are visible on the <strong>My FFTs</strong>{" "}
            page for 2 weeks, and you can permanently delete any of them.
          </p>
        </div>

        <div className="info-section">
          <h3>Account &amp; privacy</h3>
          <p>
            Your email (optional) is used only if you need to contact support.
            Your phone number (also optional) is never displayed — you can
            only get it by emailing support. If your account has no new entries
            for 2 months, your journals are emailed to you and the account is
            deleted.
          </p>
        </div>

        <div className="info-section info-section--last">
          <h3>Open source</h3>
          <p>
            This project is fully open source. You can read the code, run it
            yourself, or contribute at any time.
          </p>
        </div>

        <button className="btn-primary w-full mt-2" onClick={onClose}>
          Got it
        </button>
      </div>
    </div>
  );
}
