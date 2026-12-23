import { useCallback, useEffect, useRef } from "react";

// A callback whose identity never changes but which always runs the
// latest closure, so memoized children aren't re-rendered by handlers.
// For event handlers only: don't call it while rendering.
export function useStableCallback<Args extends unknown[], R>(
  fn: (...args: Args) => R,
): (...args: Args) => R {
  const ref = useRef(fn);
  useEffect(() => {
    ref.current = fn;
  });
  return useCallback((...args: Args) => ref.current(...args), []);
}
