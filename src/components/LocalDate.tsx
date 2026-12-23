"use client";

import { useHydrated } from "@/lib/use-hydrated";
import { exportDateLabel } from "@/lib/export-date";

const FORMATS = {
  date: {},
  "date-time": {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  },
} as const satisfies Record<string, Intl.DateTimeFormatOptions>;

// The server runs in UTC, so a date formatted there shows tomorrow for
// anyone working an evening in the US. This formats on the device.
export function LocalDate({
  iso,
  format = "date",
}: {
  iso: string;
  format?: keyof typeof FORMATS;
}) {
  const hydrated = useHydrated();
  const date = new Date(iso);
  if (!hydrated || !Number.isFinite(date.getTime())) return null;
  return format === "date"
    ? date.toLocaleDateString()
    : date.toLocaleString(undefined, FORMATS[format]);
}

export function ExportDate() {
  return useHydrated() ? exportDateLabel() : null;
}
