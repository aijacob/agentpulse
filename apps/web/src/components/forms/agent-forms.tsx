"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Archive, Pencil, Plus, RotateCcw } from "lucide-react";
import { api } from "@/lib/api";
import { Button, Field, Input, Notice, Select, Textarea } from "@/components/ui";
import { Modal } from "@/components/controls";

export function RegisterAgentButton({ projectId }: { projectId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const f = new FormData(event.currentTarget);
    setPending(true);
    setError(null);
    try {
      const res = await api<{ id: string }>(`/api/projects/${projectId}/agents`, {
        body: {
          name: f.get("name"),
          environment: f.get("environment"),
          description: f.get("description") || undefined,
          framework: f.get("framework") || undefined,
          model: f.get("model") || undefined,
        },
      });
      setOpen(false);
      router.push(`/p/${projectId}/agents/${res.id}`);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not register the agent.");
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <Button variant="primary" onClick={() => setOpen(true)}>
        <Plus /> Register agent
      </Button>
      <Modal open={open} onClose={() => setOpen(false)} title="Register an agent">
        <form onSubmit={onSubmit} className="space-y-3">
          <Field label="Name" htmlFor="ag-name" hint="Use the same name your SDK sends, so traces attach to this agent.">
            <Input id="ag-name" name="name" required maxLength={200} autoFocus />
          </Field>
          <Field label="Environment" htmlFor="ag-env">
            <Select id="ag-env" name="environment" defaultValue="production">
              <option value="development">development</option>
              <option value="staging">staging</option>
              <option value="production">production</option>
            </Select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Framework" htmlFor="ag-fw">
              <Input id="ag-fw" name="framework" placeholder="langchain" maxLength={64} />
            </Field>
            <Field label="Model" htmlFor="ag-model">
              <Input id="ag-model" name="model" maxLength={128} />
            </Field>
          </div>
          <Field label="Description" htmlFor="ag-desc">
            <Textarea id="ag-desc" name="description" maxLength={2000} />
          </Field>
          {error ? <Notice tone="bad">{error}</Notice> : null}
          <div className="flex justify-end gap-2 pt-1">
            <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={pending}>{pending ? "Registering…" : "Register agent"}</Button>
          </div>
        </form>
      </Modal>
    </>
  );
}

export function AgentActions({
  projectId,
  agent,
}: {
  projectId: string;
  agent: { id: string; description: string | null; framework: string | null; model: string | null; status: "active" | "archived" };
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const url = `/api/projects/${projectId}/agents/${agent.id}`;

  async function patch(body: Record<string, unknown>) {
    setPending(true);
    setError(null);
    try {
      await api(url, { method: "PATCH", body });
      setOpen(false);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Update failed.");
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <Pencil /> Edit
      </Button>
      <Button variant="ghost" disabled={pending} onClick={() => patch({ status: agent.status === "active" ? "archived" : "active" })}>
        {agent.status === "active" ? <Archive /> : <RotateCcw />}
        {agent.status === "active" ? "Archive" : "Restore"}
      </Button>
      <Modal open={open} onClose={() => setOpen(false)} title="Edit agent">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            void patch({
              description: (f.get("description") as string) || null,
              framework: (f.get("framework") as string) || null,
              model: (f.get("model") as string) || null,
            });
          }}
          className="space-y-3"
        >
          <Field label="Description" htmlFor="ea-desc">
            <Textarea id="ea-desc" name="description" defaultValue={agent.description ?? ""} maxLength={2000} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Framework" htmlFor="ea-fw">
              <Input id="ea-fw" name="framework" defaultValue={agent.framework ?? ""} maxLength={64} />
            </Field>
            <Field label="Model" htmlFor="ea-model">
              <Input id="ea-model" name="model" defaultValue={agent.model ?? ""} maxLength={128} />
            </Field>
          </div>
          <p className="text-xs text-fg-faint">Name and environment come from your SDK and identify the agent, so they cannot be edited here.</p>
          {error ? <Notice tone="bad">{error}</Notice> : null}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={pending}>Save changes</Button>
          </div>
        </form>
      </Modal>
      {error && !open ? <span className="text-xs text-bad">{error}</span> : null}
    </>
  );
}
