"use client";

import { useSyncExternalStore } from "react";
import { formatDateTime, formatRelative } from "@/lib/format";

const noop = () => () => {};

/**
 * Renders a timestamp in the viewer's own time zone. The server render uses
 * UTC; after hydration the browser's zone (and clock, for relative times)
 * takes over without a hydration mismatch.
 */
export function LocalTime({ iso, relative = false, className }: { iso: string | null | undefined; relative?: boolean; className?: string }) {
  const text = useSyncExternalStore(
    noop,
    () => (relative ? formatRelative(iso) : formatDateTime(iso)),
    () => (relative ? formatRelative(iso) : iso ? `${new Date(iso).toISOString().slice(0, 16).replace("T", " ")} UTC` : "—"),
  );
  if (!iso) return <span className={className}>{relative ? "never" : "—"}</span>;
  return (
    <time dateTime={iso} title={new Date(iso).toISOString()} className={className}>
      {text}
    </time>
  );
}
