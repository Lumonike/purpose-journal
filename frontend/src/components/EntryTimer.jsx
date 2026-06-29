import { useState, useEffect, useRef } from "react";
import "./EntryTimer.css";

const TOTAL_SECONDS = 10 * 60;

export default function EntryTimer({ onExpire }) {
  const [secondsLeft, setSecondsLeft] = useState(TOTAL_SECONDS);
  const intervalRef = useRef(null);

  useEffect(() => {
    intervalRef.current = setInterval(() => {
      setSecondsLeft((s) => {
        if (s <= 1) {
          clearInterval(intervalRef.current);
          onExpire?.();
          return 0;
        }
        return s - 1;
      });
    }, 1000);
    return () => clearInterval(intervalRef.current);
  }, [onExpire]);

  const minutes = Math.floor(secondsLeft / 60);
  const seconds = secondsLeft % 60;
  const pct = secondsLeft / TOTAL_SECONDS;
  const isLow = pct < 0.15;
  const isDone = secondsLeft === 0;

  return (
    <div className={`entry-timer ${isLow ? "entry-timer--low" : ""}`}>
      <span
        className="timer-display"
        aria-live="polite"
        aria-label={isDone ? "Time up" : `${minutes} minutes ${seconds} seconds remaining`}
      >
        {isDone ? "—" : `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`}
      </span>
      <div
        className="timer-bar-track"
        role="progressbar"
        aria-valuenow={secondsLeft}
        aria-valuemax={TOTAL_SECONDS}
      >
        <div className="timer-bar-fill" style={{ width: `${pct * 100}%` }} />
      </div>
    </div>
  );
}
