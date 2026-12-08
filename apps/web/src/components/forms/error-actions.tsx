"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { Button } from "@/components/ui";

export function ErrorStatusActions({ projectId, groupId, status }: { projectId: string; groupId: string; status: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = async (next: string) => {
    setPending(true);
    setError(null);
    try {
      await api(`/api/projects/${projectId}/errors/${groupId}`, { method: "PATCH", body: { status: next } });
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Update failed.");
    } finally {
      setPending(false);
    }
  };
  return (
    <div className="flex items-center gap-2">
      {error ? <span className="text-xs text-bad">{error}</span> : null}
      {status !== "resolved" ? <Button variant="primary" disabled={pending} onClick={() => set("resolved")}>Mark resolved</Button> : null}
      {status !== "open" ? <Button disabled={pending} onClick={() => set("open")}>Reopen</Button> : null}
      {status !== "ignored" ? <Button variant="ghost" disabled={pending} onClick={() => set("ignored")}>Ignore</Button> : null}
    </div>
  );
}
