import { useState } from "react";
import { useAutosave } from "../hooks/useAutosave";
import "./Prompt.css";

const QUESTION_LABELS = {
  feelings:       "Feelings?",
  learned:        "Learned?",
  deep_moments:   "Deep moments?",
  why:            "Why?",
  what_did_you_do:"What'd you do again?",
  who:            "Who?",
  root_problems:  "Root problems?",
  anything:       "Write anything!",
};

export default function Prompt({ entryId, questionKey, initialValue = "", featured, disabled }) {
  const [value, setValue] = useState(initialValue);
  const [open, setOpen] = useState(featured);
  const { save } = useAutosave(entryId);

  function handleChange(e) {
    const next = e.target.value;
    setValue(next);
    save(questionKey, next);
  }

  return (
    <div className={`prompt ${featured ? "prompt--featured" : "prompt--extra"} ${open ? "prompt--open" : ""}`}>
      <button
        className="prompt-toggle"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
      >
        <span className="prompt-label">{QUESTION_LABELS[questionKey]}</span>
        {featured && <span className="prompt-badge">suggested</span>}
        <span className="prompt-arrow" aria-hidden="true">{open ? "−" : "+"}</span>
      </button>

      {open && (
        <textarea
          value={value}
          onChange={handleChange}
          placeholder="…"
          disabled={disabled}
          aria-label={QUESTION_LABELS[questionKey]}
          autoFocus={featured && !value}
        />
      )}
    </div>
  );
}
