"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { KeyRound } from "lucide-react";
import { api } from "@/lib/api";
import { Button, Field, Input, Notice, Select } from "@/components/ui";
import { CodeBlock, Modal } from "@/components/controls";

export function CreateKeyButton({ projectId, endpoint, onCreated, label = "Create API key" }: { projectId: string; endpoint: string; onCreated?: (key: string) => void; label?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const f = new FormData(event.currentTarget);
    const days = Number(f.get("expires"));
    setPending(true);
    setError(null);
    try {
      const res = await api<{ key: string }>(`/api/projects/${projectId}/api-keys`, { body: { name: f.get("name"), expiresInDays: days || null } });
      setKey(res.key);
      onCreated?.(res.key);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not create the key.");
    } finally {
      setPending(false);
    }
  }

  const close = () => {
    setOpen(false);
    setKey(null);
  };

  return (
    <>
      <Button variant="primary" onClick={() => setOpen(true)}>
        <KeyRound /> {label}
      </Button>
      <Modal open={open} onClose={close} title={key ? "Copy your API key" : "Create an API key"} wide={!!key}>
        {key ? (
          <div className="space-y-3">
            <Notice tone="warn">This is the only time the key is shown. Store it in your secret manager or environment now.</Notice>
            <CodeBlock code={`AGENTPULSE_API_KEY=${key}\nAGENTPULSE_ENDPOINT=${endpoint}`} language=".env" />
            <div className="flex justify-end">
              <Button variant="primary" onClick={close}>I have stored the key</Button>
            </div>
          </div>
        ) : (
          <form onSubmit={onSubmit} className="space-y-3">
            <Field label="Name" htmlFor="key-name" hint="Where the key is used, so you know what breaks if you revoke it.">
              <Input id="key-name" name="name" required maxLength={100} placeholder="production-backend" autoFocus />
            </Field>
            <Field label="Expires" htmlFor="key-exp">
              <Select id="key-exp" name="expires" defaultValue="">
                <option value="">Never</option>
                <option value="30">In 30 days</option>
                <option value="90">In 90 days</option>
                <option value="365">In 1 year</option>
              </Select>
            </Field>
            {error ? <Notice tone="bad">{error}</Notice> : null}
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={close}>Cancel</Button>
              <Button type="submit" variant="primary" disabled={pending}>{pending ? "Creating…" : "Create key"}</Button>
            </div>
          </form>
        )}
      </Modal>
    </>
  );
}

export function RevokeKeyButton({ projectId, keyId, name }: { projectId: string; keyId: string; name: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>Revoke</Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={`Revoke "${name}"?`}
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
            <Button
              variant="danger"
              disabled={pending}
              onClick={async () => {
                setPending(true);
                try {
                  await api(`/api/projects/${projectId}/api-keys/${keyId}`, { method: "DELETE" });
                  setOpen(false);
                  router.refresh();
                } catch (e) {
                  setError(e instanceof Error ? e.message : "Revoke failed.");
                } finally {
                  setPending(false);
                }
              }}
            >
              Revoke key
            </Button>
          </>
        }
      >
        <p className="text-[13px] text-fg-muted">Applications using this key stop sending data immediately. This cannot be undone.</p>
        {error ? <div className="mt-3"><Notice tone="bad">{error}</Notice></div> : null}
      </Modal>
    </>
  );
}
