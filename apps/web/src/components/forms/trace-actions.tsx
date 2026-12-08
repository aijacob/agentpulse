"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { api } from "@/lib/api";
import { Button, Notice } from "@/components/ui";
import { Modal } from "@/components/controls";

export function DeleteTraceButton({ projectId, traceId }: { projectId: string; traceId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  return (
    <>
      <Button variant="ghost" onClick={() => setOpen(true)}>
        <Trash2 /> Delete trace
      </Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Delete this trace?"
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
            <Button
              variant="danger"
              disabled={pending}
              onClick={async () => {
                setPending(true);
                try {
                  await api(`/api/projects/${projectId}/traces/${encodeURIComponent(traceId)}`, { method: "DELETE" });
                  router.replace(`/p/${projectId}/traces`);
                  router.refresh();
                } catch (e) {
                  setError(e instanceof Error ? e.message : "Delete failed.");
                  setPending(false);
                }
              }}
            >
              Delete trace
            </Button>
          </>
        }
      >
        <p className="text-[13px] text-fg-muted">The execution and all of its spans and payloads are removed permanently. Error group counts are kept.</p>
        {error ? <div className="mt-3"><Notice tone="bad">{error}</Notice></div> : null}
      </Modal>
    </>
  );
}
