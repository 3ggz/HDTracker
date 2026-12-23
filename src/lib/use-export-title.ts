import { useEffect } from "react";
import { exportDateLabel } from "./export-date";

// "Save as PDF" names the file after the tab title. Next.js can put its
// own title back after mount, so set it again right as printing starts.
export function useExportTitle(name: string | undefined) {
  useEffect(() => {
    if (!name) return;
    const prior = document.title;
    const apply = () => {
      document.title = `${name} - ${exportDateLabel()}`
        .replace(/[\\/:*?"<>|]+/g, "-")
        .trim();
    };
    apply();
    window.addEventListener("beforeprint", apply);
    return () => {
      window.removeEventListener("beforeprint", apply);
      document.title = prior;
    };
  }, [name]);
}
