import { useSyncExternalStore } from "react";

const noop = () => () => {};

// False on the server and during hydration, true afterwards. Gate
// anything that depends on the device (time zone, clock) on this.
export function useHydrated(): boolean {
  return useSyncExternalStore(
    noop,
    () => true,
    () => false,
  );
}
