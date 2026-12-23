// "Jan 5 2026": comma-free so it can go in a filename.
export function exportDateLabel(now: Date = new Date()): string {
  return now
    .toLocaleDateString(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
    })
    .replace(/,/g, "");
}
