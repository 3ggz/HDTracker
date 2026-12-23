import { useCallback, useSyncExternalStore } from "react";

const CHANGE_EVENT = "hd-stored-boolean";

function subscribe(callback: () => void) {
  window.addEventListener(CHANGE_EVENT, callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener(CHANGE_EVENT, callback);
    window.removeEventListener("storage", callback);
  };
}

// Per-device open/closed state that survives navigation.
//
// The server can't see localStorage, so the first client render has to
// use the default too. Reading storage during that render made the HTML
// disagree with React, which discards and rebuilds the entire page.
export function useStoredBoolean(
  key: string | undefined,
  defaultValue: boolean,
): [boolean, (next: boolean) => void] {
  const stored = useSyncExternalStore(
    subscribe,
    () => {
      if (!key) return null;
      try {
        return localStorage.getItem(key);
      } catch {
        return null;
      }
    },
    () => null,
  );
  const set = useCallback(
    (next: boolean) => {
      if (!key) return;
      try {
        localStorage.setItem(key, String(next));
      } catch {
        return;
      }
      window.dispatchEvent(new Event(CHANGE_EVENT));
    },
    [key],
  );
  return [stored === null ? defaultValue : stored === "true", set];
}
