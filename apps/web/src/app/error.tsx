"use client";

import { Button } from "@/components/ui";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="flex min-h-[60vh] flex-col items-center justify-center gap-3 px-4 text-center">
      <h1 className="text-lg font-semibold">This page failed to load</h1>
      <p className="max-w-sm text-[13px] text-fg-muted">The error was logged on the server. Try again, and if it keeps happening, check the server logs.</p>
      <Button onClick={reset}>Try again</Button>
    </main>
  );
}
