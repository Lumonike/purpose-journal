import { useCallback, useRef } from "react";
import { api } from "../api/client";

// Debounced autosave — waits 800ms after the last keystroke
export function useAutosave(entryId) {
  const timers = useRef({});

  const save = useCallback(
    (questionKey, content) => {
      clearTimeout(timers.current[questionKey]);
      timers.current[questionKey] = setTimeout(() => {
        api.saveResponse(entryId, questionKey, content).catch((err) =>
          console.warn("Autosave failed:", err.message)
        );
      }, 800);
    },
    [entryId]
  );

  const flush = useCallback(
    (questionKey, content) => {
      clearTimeout(timers.current[questionKey]);
      return api.saveResponse(entryId, questionKey, content);
    },
    [entryId]
  );

  return { save, flush };
}
