"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { snippets } from "@/lib/snippets";
import { Button, Notice, cn } from "./ui";
import { CodeBlock } from "./controls";

type Tab = "ts" | "py" | "otel" | "curl";

function Step({ n, title, done, children }: { n: number; title: string; done?: boolean; children: React.ReactNode }) {
  return (
    <li className="relative border-l border-line pb-8 pl-8 last:border-transparent last:pb-0">
      <span
        className={cn(
          "absolute -left-3 top-0 flex size-6 items-center justify-center rounded-full border text-xs font-medium",
          done ? "border-ok bg-ok-dim text-ok" : "border-line-strong bg-panel text-fg-muted",
        )}
        aria-hidden
      >
        {done ? "✓" : n}
      </span>
      <h2 className="mb-2 text-sm font-semibold">{title}</h2>
      {children}
    </li>
  );
}

export function Onboarding({ projectId, orgId, endpoint, canManageKeys }: { projectId: string; orgId: string; endpoint: string; canManageKeys: boolean }) {
  const router = useRouter();
  const [key, setKey] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("ts");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [received, setReceived] = useState(false);
  const s = snippets(endpoint, key ?? "ap_live_…");

  useEffect(() => {
    if (!key || received) return;
    const timer = setInterval(async () => {
      try {
        const res = await api<{ items: unknown[] }>(`/api/projects/${projectId}/traces?range=30d&limit=1`);
        if (res.items.length) setReceived(true);
      } catch {
        // keep polling
      }
    }, 3000);
    return () => clearInterval(timer);
  }, [key, received, projectId]);

  async function createKey() {
    setPending(true);
    setError(null);
    try {
      const res = await api<{ key: string }>(`/api/projects/${projectId}/api-keys`, { body: { name: "onboarding" } });
      setKey(res.key);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not create a key.");
    } finally {
      setPending(false);
    }
  }

  async function demo() {
    setPending(true);
    setError(null);
    try {
      const res = await api<{ projectId: string }>(`/api/orgs/${orgId}/demo`, { body: {} });
      router.push(`/p/${res.projectId}/overview`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not create demo data.");
      setPending(false);
    }
  }

  const tabs: { id: Tab; label: string; code: string; lang: string; install?: string }[] = [
    { id: "ts", label: "TypeScript", code: s.ts, lang: "TypeScript", install: s.tsInstall },
    { id: "py", label: "Python", code: s.py, lang: "Python", install: s.pyInstall },
    { id: "otel", label: "OpenTelemetry", code: s.otel, lang: "Environment" },
    { id: "curl", label: "HTTP", code: s.curl, lang: "Shell" },
  ];
  const active = tabs.find((t) => t.id === tab)!;

  return (
    <div className="mt-8">
      {error ? <div className="mb-4"><Notice tone="bad">{error}</Notice></div> : null}
      <ol>
        <Step n={1} title="Create an API key" done={!!key}>
          {key ? (
            <>
              <p className="mb-2 text-[13px] text-fg-muted">Shown only once. Add it to your application&apos;s environment:</p>
              <CodeBlock code={s.envFile} language=".env" />
            </>
          ) : canManageKeys ? (
            <Button variant="primary" onClick={createKey} disabled={pending}>{pending ? "Creating…" : "Create API key"}</Button>
          ) : (
            <Notice>Only admins can create API keys. Ask an admin for one, then continue.</Notice>
          )}
        </Step>
        <Step n={2} title="Instrument your agent" done={received}>
          <div role="tablist" className="mb-2 flex gap-1">
            {tabs.map((t) => (
              <button
                key={t.id}
                role="tab"
                type="button"
                aria-selected={tab === t.id}
                onClick={() => setTab(t.id)}
                className={cn("rounded-md px-2.5 py-1 text-[13px]", tab === t.id ? "bg-raised text-fg" : "text-fg-muted hover:text-fg")}
              >
                {t.label}
              </button>
            ))}
          </div>
          {active.install ? <p className="mb-2 font-mono text-[12px] break-words text-fg-muted">{active.install}</p> : null}
          <CodeBlock code={active.code} language={active.lang} />
        </Step>
        <Step n={3} title="Run it and watch the first trace arrive" done={received}>
          {received ? (
            <div className="flex items-center gap-3">
              <Notice tone="ok">Your first execution arrived.</Notice>
              <Button variant="primary" onClick={() => router.push(`/p/${projectId}/traces`)}>Open it</Button>
            </div>
          ) : (
            <p className="text-[13px] text-fg-muted">{key ? "Listening for data… run your agent now." : "Create a key first, then run your agent."}</p>
          )}
        </Step>
      </ol>
      <div className="mt-10 flex flex-wrap items-center gap-3 border-t border-line pt-6">
        <span className="text-[13px] text-fg-muted">Want to look around first?</span>
        <Button onClick={demo} disabled={pending}>Explore with demo data</Button>
        <span className="text-xs text-fg-faint">Creates a separate, clearly labelled demo project.</span>
      </div>
    </div>
  );
}
