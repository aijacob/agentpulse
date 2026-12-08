"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Plus, Send, Trash2 } from "lucide-react";
import { api } from "@/lib/api";
import { Button, Checkbox, Field, Input, Notice, Select } from "@/components/ui";
import { CopyButton, Modal } from "@/components/controls";

export type RuleTypeKey = "error_rate" | "latency_p95" | "budget" | "inactivity" | "token_spike" | "error_count";

const RULE_TYPES: { value: RuleTypeKey; label: string; help: string }[] = [
  { value: "error_rate", label: "High failure rate", help: "Share of finished executions that failed in a rolling window." },
  { value: "latency_p95", label: "Excessive latency", help: "95th percentile execution time or LLM latency in a rolling window." },
  { value: "budget", label: "Budget threshold", help: "Spend in the current UTC day or month reaches a share of a budget." },
  { value: "inactivity", label: "Agent inactivity", help: "No executions for a while. Only fires once an agent has run at least once." },
  { value: "token_spike", label: "Unusual token consumption", help: "Tokens in a window are a multiple of the recent average." },
  { value: "error_count", label: "Repeated errors", help: "The same error occurs many times in a window." },
];

interface ChannelOption {
  id: string;
  name: string;
  type: string;
}

interface AgentOption {
  id: string;
  name: string;
  environment: string;
}

function num(f: FormData, key: string): number | undefined {
  const v = f.get(key);
  if (v === null || v === "") return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

function buildConfig(type: RuleTypeKey, f: FormData): Record<string, unknown> {
  const agentId = (f.get("agentId") as string) || undefined;
  switch (type) {
    case "error_rate":
      return { threshold: (num(f, "thresholdPct") ?? 10) / 100, windowMinutes: num(f, "windowMinutes"), minExecutions: num(f, "minExecutions"), agentId };
    case "latency_p95":
      return { thresholdMs: num(f, "thresholdMs"), windowMinutes: num(f, "windowMinutes"), target: f.get("target"), agentId };
    case "budget":
      return { period: f.get("period"), amountUsd: num(f, "amountUsd"), thresholdPct: num(f, "thresholdPct"), agentId };
    case "inactivity":
      return { windowMinutes: num(f, "windowMinutes"), agentId };
    case "token_spike":
      return { windowMinutes: num(f, "windowMinutes"), multiplier: num(f, "multiplier"), baselineHours: num(f, "baselineHours"), minTokens: num(f, "minTokens"), agentId };
    case "error_count":
      return { threshold: num(f, "threshold"), windowMinutes: num(f, "windowMinutes"), agentId };
  }
}

function ConfigFields({ type }: { type: RuleTypeKey }) {
  const windowField = (d: number) => (
    <Field label="Window (minutes)" htmlFor="windowMinutes">
      <Input id="windowMinutes" name="windowMinutes" type="number" min={1} max={10080} defaultValue={d} required />
    </Field>
  );
  switch (type) {
    case "error_rate":
      return (
        <div className="grid grid-cols-3 gap-3">
          <Field label="Failure rate above (%)" htmlFor="thresholdPct">
            <Input id="thresholdPct" name="thresholdPct" type="number" min={0} max={100} step="0.1" defaultValue={10} required />
          </Field>
          {windowField(15)}
          <Field label="Min executions" htmlFor="minExecutions">
            <Input id="minExecutions" name="minExecutions" type="number" min={1} defaultValue={5} required />
          </Field>
        </div>
      );
    case "latency_p95":
      return (
        <div className="grid grid-cols-3 gap-3">
          <Field label="Measure" htmlFor="target">
            <Select id="target" name="target" defaultValue="execution">
              <option value="execution">Execution time</option>
              <option value="llm">LLM latency</option>
            </Select>
          </Field>
          <Field label="p95 above (ms)" htmlFor="thresholdMs">
            <Input id="thresholdMs" name="thresholdMs" type="number" min={1} defaultValue={10000} required />
          </Field>
          {windowField(15)}
        </div>
      );
    case "budget":
      return (
        <div className="grid grid-cols-3 gap-3">
          <Field label="Period" htmlFor="period">
            <Select id="period" name="period" defaultValue="monthly">
              <option value="daily">Daily</option>
              <option value="monthly">Monthly</option>
            </Select>
          </Field>
          <Field label="Budget (USD)" htmlFor="amountUsd">
            <Input id="amountUsd" name="amountUsd" type="number" min={0.01} step="0.01" defaultValue={100} required />
          </Field>
          <Field label="Alert at (% of budget)" htmlFor="thresholdPct">
            <Input id="thresholdPct" name="thresholdPct" type="number" min={1} max={1000} defaultValue={80} required />
          </Field>
        </div>
      );
    case "inactivity":
      return <div className="grid grid-cols-3 gap-3">{windowField(60)}</div>;
    case "token_spike":
      return (
        <div className="grid grid-cols-2 gap-3">
          {windowField(60)}
          <Field label="Multiplier" htmlFor="multiplier">
            <Input id="multiplier" name="multiplier" type="number" min={1.1} step="0.1" defaultValue={3} required />
          </Field>
          <Field label="Baseline (hours)" htmlFor="baselineHours">
            <Input id="baselineHours" name="baselineHours" type="number" min={2} defaultValue={24} required />
          </Field>
          <Field label="Ignore below (tokens)" htmlFor="minTokens">
            <Input id="minTokens" name="minTokens" type="number" min={0} defaultValue={1000} required />
          </Field>
        </div>
      );
    case "error_count":
      return (
        <div className="grid grid-cols-3 gap-3">
          <Field label="Occurrences" htmlFor="threshold">
            <Input id="threshold" name="threshold" type="number" min={1} defaultValue={10} required />
          </Field>
          {windowField(15)}
        </div>
      );
  }
}

export function NewRuleButton({
  projectId,
  presetType,
  label = "New alert rule",
  compact,
  channels,
  agents,
}: {
  projectId: string;
  presetType?: RuleTypeKey;
  label?: string;
  compact?: boolean;
  channels?: ChannelOption[];
  agents?: AgentOption[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<RuleTypeKey>(presetType ?? "error_rate");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [loaded, setLoaded] = useState<{ channels: ChannelOption[]; agents: AgentOption[] } | null>(
    channels && agents ? { channels, agents } : null,
  );

  async function openModal() {
    setOpen(true);
    if (!loaded) {
      try {
        const [c, a] = await Promise.all([
          api<{ channels: ChannelOption[] }>(`/api/projects/${projectId}/channels`),
          api<{ agents: AgentOption[] }>(`/api/projects/${projectId}/agents?range=30d`),
        ]);
        setLoaded({ channels: c.channels, agents: a.agents });
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not load channels.");
      }
    }
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const f = new FormData(event.currentTarget);
    setPending(true);
    setError(null);
    try {
      await api(`/api/projects/${projectId}/alerts`, {
        body: {
          name: f.get("name"),
          type,
          config: buildConfig(type, f),
          channelIds: f.getAll("channelIds"),
          cooldownMinutes: num(f, "cooldownMinutes") ?? 60,
        },
      });
      setOpen(false);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save the rule.");
    } finally {
      setPending(false);
    }
  }

  const help = RULE_TYPES.find((r) => r.value === type)?.help;

  return (
    <>
      <Button variant={compact ? "secondary" : "primary"} size={compact ? "sm" : "md"} onClick={openModal}>
        <Plus /> {label}
      </Button>
      <Modal open={open} onClose={() => setOpen(false)} title={presetType === "budget" ? "Add a budget" : "New alert rule"} wide>
        <form onSubmit={onSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Name" htmlFor="rule-name">
              <Input id="rule-name" name="name" required maxLength={120} defaultValue={presetType === "budget" ? "Monthly AI budget" : ""} autoFocus />
            </Field>
            <Field label="Condition" htmlFor="rule-type" hint={help}>
              <Select id="rule-type" value={type} onChange={(e) => setType(e.target.value as RuleTypeKey)} disabled={!!presetType}>
                {RULE_TYPES.map((r) => (
                  <option key={r.value} value={r.value}>{r.label}</option>
                ))}
              </Select>
            </Field>
          </div>
          <ConfigFields type={type} />
          <div className="grid grid-cols-2 gap-3">
            <Field label="Scope" htmlFor="agentId">
              <Select id="agentId" name="agentId" defaultValue="">
                <option value="">Whole project</option>
                {loaded?.agents.map((a) => (
                  <option key={a.id} value={a.id}>{a.name} ({a.environment})</option>
                ))}
              </Select>
            </Field>
            <Field label="Cooldown (minutes)" htmlFor="cooldownMinutes" hint="Minimum time between repeat notifications while firing.">
              <Input id="cooldownMinutes" name="cooldownMinutes" type="number" min={1} max={10080} defaultValue={60} />
            </Field>
          </div>
          <fieldset>
            <legend className="mb-1.5 text-[13px] font-medium">Notify</legend>
            {loaded?.channels.length ? (
              <div className="space-y-1.5">
                {loaded.channels.map((c) => (
                  <Checkbox key={c.id} name="channelIds" value={c.id} label={`${c.name} (${c.type})`} />
                ))}
              </div>
            ) : (
              <p className="text-xs text-fg-faint">No notification channels yet. The rule still records alert events; add a channel on the Alerts page to be notified.</p>
            )}
          </fieldset>
          {error ? <Notice tone="bad">{error}</Notice> : null}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={pending}>{pending ? "Saving…" : "Save rule"}</Button>
          </div>
        </form>
      </Modal>
    </>
  );
}

export function RuleRowActions({ projectId, ruleId, enabled }: { projectId: string; ruleId: string; enabled: boolean }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const call = async (method: "PATCH" | "DELETE", body?: unknown) => {
    setPending(true);
    setError(null);
    try {
      await api(`/api/projects/${projectId}/alerts/${ruleId}`, { method, body: body ?? {} });
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed.");
    } finally {
      setPending(false);
    }
  };
  return (
    <div className="flex items-center justify-end gap-1">
      {error ? <span className="text-xs text-bad">{error}</span> : null}
      <Button size="sm" variant="ghost" disabled={pending} onClick={() => call("PATCH", { enabled: !enabled })}>
        {enabled ? "Pause" : "Resume"}
      </Button>
      <Button
        size="sm"
        variant="ghost"
        disabled={pending}
        aria-label="Delete rule"
        onClick={() => {
          if (confirm("Delete this alert rule? Its history is deleted too.")) void call("DELETE");
        }}
      >
        <Trash2 />
      </Button>
    </div>
  );
}

export function NewChannelButton({ projectId }: { projectId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [type, setType] = useState("slack");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [secret, setSecret] = useState<string | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const f = new FormData(event.currentTarget);
    const config =
      type === "email"
        ? { to: String(f.get("to") ?? "").split(/[\s,;]+/).filter(Boolean) }
        : { url: String(f.get("url") ?? "").trim() };
    setPending(true);
    setError(null);
    try {
      const res = await api<{ id: string; signingSecret?: string }>(`/api/projects/${projectId}/channels`, {
        body: { name: f.get("name"), type, config },
      });
      router.refresh();
      if (res.signingSecret) setSecret(res.signingSecret);
      else setOpen(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save the channel.");
    } finally {
      setPending(false);
    }
  }

  const close = () => {
    setOpen(false);
    setSecret(null);
  };

  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}>
        <Plus /> Add channel
      </Button>
      <Modal open={open} onClose={close} title="Add a notification channel">
        {secret ? (
          <div className="space-y-3">
            <Notice tone="ok">Channel saved.</Notice>
            <p className="text-[13px] text-fg-muted">
              Every webhook request is signed. Verify the <code className="font-mono">X-AgentPulse-Signature</code> header with this secret. It is shown only once.
            </p>
            <div className="flex items-center gap-2 rounded-md border border-line bg-ink px-3 py-2">
              <code className="min-w-0 flex-1 truncate font-mono text-xs">{secret}</code>
              <CopyButton value={secret} />
            </div>
            <div className="flex justify-end">
              <Button variant="primary" onClick={close}>Done</Button>
            </div>
          </div>
        ) : (
          <form onSubmit={onSubmit} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Type" htmlFor="ch-type">
                <Select id="ch-type" value={type} onChange={(e) => setType(e.target.value)}>
                  <option value="slack">Slack</option>
                  <option value="discord">Discord</option>
                  <option value="webhook">Webhook</option>
                  <option value="email">Email</option>
                </Select>
              </Field>
              <Field label="Name" htmlFor="ch-name">
                <Input id="ch-name" name="name" required maxLength={100} placeholder="#ai-alerts" />
              </Field>
            </div>
            {type === "email" ? (
              <Field label="Recipients" htmlFor="ch-to" hint="Comma-separated. Requires SMTP_URL and SMTP_FROM on the server.">
                <Input id="ch-to" name="to" required placeholder="oncall@example.com" />
              </Field>
            ) : (
              <Field
                label={type === "webhook" ? "Endpoint URL" : "Incoming webhook URL"}
                htmlFor="ch-url"
                hint="Stored encrypted. Only the host is shown afterwards."
              >
                <Input id="ch-url" name="url" type="url" required placeholder={type === "slack" ? "https://hooks.slack.com/services/…" : type === "discord" ? "https://discord.com/api/webhooks/…" : "https://example.com/agentpulse"} />
              </Field>
            )}
            {error ? <Notice tone="bad">{error}</Notice> : null}
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={close}>Cancel</Button>
              <Button type="submit" variant="primary" disabled={pending}>{pending ? "Saving…" : "Save channel"}</Button>
            </div>
          </form>
        )}
      </Modal>
    </>
  );
}

export function ChannelRowActions({ projectId, channelId, enabled }: { projectId: string; channelId: string; enabled: boolean }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const run = async (fn: () => Promise<unknown>, done?: string) => {
    setPending(true);
    setMessage(null);
    try {
      await fn();
      if (done) setMessage(done);
      router.refresh();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Failed.");
    } finally {
      setPending(false);
    }
  };
  const base = `/api/projects/${projectId}/channels/${channelId}`;
  return (
    <div className="flex items-center justify-end gap-1">
      {message ? <span className="text-xs text-fg-muted">{message}</span> : null}
      <Button size="sm" variant="ghost" disabled={pending || !enabled} onClick={() => run(() => api(`${base}/test`, { method: "POST", body: {} }), "Test sent, see the delivery log")}>
        <Send /> Test
      </Button>
      <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(() => api(base, { method: "PATCH", body: { enabled: !enabled } }))}>
        {enabled ? "Disable" : "Enable"}
      </Button>
      <Button
        size="sm"
        variant="ghost"
        aria-label="Delete channel"
        disabled={pending}
        onClick={() => {
          if (confirm("Delete this channel? Rules that use it stop notifying it.")) void run(() => api(base, { method: "DELETE" }));
        }}
      >
        <Trash2 />
      </Button>
    </div>
  );
}
