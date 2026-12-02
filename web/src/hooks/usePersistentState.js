import { useEffect, useState } from 'react';

// Keeps a small UI preference in local storage while exposing normal React state.
export function usePersistentState(key, fallback) {
  const [value, setValue] = useState(() => {
    try {
      return localStorage.getItem(key) ?? fallback;
    } catch {
      return fallback;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(key, value);
    } catch {
      // Preferences remain usable for the current session if storage is unavailable.
    }
  }, [key, value]);

  return [value, setValue];
}
