"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Download, Trash2 } from "lucide-react";
import { api } from "@/lib/api";

import { Badge, Button, Checkbox, Field, Input, Notice, Select, Textarea, tableClass, tdClass, thClass } from "@/components/ui";
import { CopyButton, Modal } from "@/components/controls";
import { LocalTime } from "@/components/local-time";

type Role = "viewer" | "member" | "admin" | "owner";

function useAction() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  async function run(fn: () => Promise<unknown>, ok?: string) {
    setPending(true);
    setMessage(null);
    try {
      await fn();
      if (ok) setMessage({ tone: "ok", text: ok });
      router.refresh();
      return true;
    } catch (e) {
      setMessage({ tone: "bad", text: e instanceof Error ? e.message : "Something went wrong." });
      return false;
    } finally {
      setPending(false);
    }
  }
  const note: ReactNode = message ? <Notice tone={message.tone}>{message.text}</Notice> : null;
  return { pending, run, note, router };
}

export function GeneralForm({ projectId, orgId, projectName, orgName, canEdit }: { projectId: string; orgId: string; projectName: string; orgName: string; canEdit: boolean }) {
  const { pending, run, note } = useAction();
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        void run(async () => {
          if (f.get("project") !== projectName) await api(`/api/projects/${projectId}`, { method: "PATCH", body: { name: f.get("project") } });
          if (f.get("org") !== orgName) await api(`/api/orgs/${orgId}`, { method: "PATCH", body: { name: f.get("org") } });
        }, "Saved.");
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Project name" htmlFor="g-project">
          <Input id="g-project" name="project" defaultValue={projectName} required maxLength={100} disabled={!canEdit} />
        </Field>
        <Field label="Organization name" htmlFor="g-org">
          <Input id="g-org" name="org" defaultValue={orgName} required maxLength={100} disabled={!canEdit} />
        </Field>
      </div>
      <div className="flex items-center gap-2">
        <span className="text-xs text-fg-faint">Project ID</span>
        <code className="font-mono text-xs text-fg-muted">{projectId}</code>
      </div>
      {note}
      {canEdit ? <Button type="submit" variant="primary" disabled={pending}>Save names</Button> : null}
    </form>
  );
}

export function PrivacyForm({
  projectId,
  canEdit,
  settings,
  defaultKeys,
}: {
  projectId: string;
  canEdit: boolean;
  defaultKeys: string[];
  settings: { capturePayloads: boolean; redactSecrets: boolean; redactEmails: boolean; redactKeys: string[]; retentionDays: number; maxPayloadBytes: number };
}) {
  const { pending, run, note } = useAction();
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        void run(
          () =>
            api(`/api/projects/${projectId}/settings`, {
              method: "PATCH",
              body: {
                capturePayloads: f.get("capturePayloads") === "on",
                redactSecrets: f.get("redactSecrets") === "on",
                redactEmails: f.get("redactEmails") === "on",
                redactKeys: String(f.get("redactKeys") ?? "")
                  .split(/[\s,]+/)
                  .map((k) => k.trim())
                  .filter(Boolean),
                retentionDays: Number(f.get("retentionDays")),
                maxPayloadBytes: Number(f.get("maxPayloadBytes")) * 1024,
              },
            }),
          "Privacy settings saved. They apply to data received from now on.",
        );
      }}
    >
      <fieldset disabled={!canEdit} className="space-y-3">
        <Checkbox
          name="capturePayloads"
          defaultChecked={settings.capturePayloads}
          label="Store inputs and outputs"
          description="Turn off to keep only timings, tokens, costs, models and errors. Metadata is still stored, after redaction."
        />
        <Checkbox
          name="redactSecrets"
          defaultChecked={settings.redactSecrets}
          label="Redact secrets"
          description="Bearer tokens, provider API keys, JWTs, AWS and GitHub tokens and card numbers that pass a Luhn check."
        />
        <Checkbox name="redactEmails" defaultChecked={settings.redactEmails} label="Redact email addresses" />
        <Field
          label="Extra sensitive field names"
          htmlFor="redactKeys"
          hint={`Values of these keys are replaced at any depth. Always redacted: ${defaultKeys.join(", ")}.`}
        >
          <Textarea id="redactKeys" name="redactKeys" defaultValue={settings.redactKeys.join(", ")} placeholder="customer_ssn, internal_notes" className="min-h-14" />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Keep data for (days)" htmlFor="retentionDays" hint="Older traces and spans are deleted hourly.">
            <Input id="retentionDays" name="retentionDays" type="number" min={1} max={3650} defaultValue={settings.retentionDays} required />
          </Field>
          <Field label="Max payload size (KB)" htmlFor="maxPayloadBytes" hint="Larger inputs and outputs are truncated.">
            <Input id="maxPayloadBytes" name="maxPayloadBytes" type="number" min={1} max={1024} defaultValue={Math.round(settings.maxPayloadBytes / 1024)} required />
          </Field>
        </div>
      </fieldset>
      {note}
      {canEdit ? <Button type="submit" variant="primary" disabled={pending}>Save privacy settings</Button> : <p className="text-xs text-fg-faint">Only admins can change these settings.</p>}
    </form>
  );
}

interface Price {
  id: string;
  modelPattern: string;
  provider: string | null;
  inputPerMTok: number;
  outputPerMTok: number;
}

export function PricingPanel({ projectId, canEdit, prices, isDemo }: { projectId: string; canEdit: boolean; prices: Price[]; isDemo: boolean }) {
  const { pending, run, note } = useAction();
  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const f = new FormData(form);
    const ok = await run(
      () =>
        api(`/api/projects/${projectId}/prices`, {
          body: {
            modelPattern: f.get("modelPattern"),
            provider: f.get("provider") || undefined,
            inputPerMTok: Number(f.get("input")),
            outputPerMTok: Number(f.get("output")),
          },
        }),
      "Price saved and estimated costs recalculated.",
    );
    if (ok) form.reset();
  }
  return (
    <div className="space-y-4">
      {isDemo ? <Notice tone="warn">Demo prices are illustrative and do not reflect any provider&apos;s current list prices.</Notice> : null}
      {prices.length ? (
        <div className="overflow-x-auto rounded-md border border-line">
          <table className={tableClass}>
            <thead>
              <tr>
                <th className={thClass}>Model pattern</th>
                <th className={thClass}>Provider</th>
                <th className={thClass + " text-right"}>Input / 1M</th>
                <th className={thClass + " text-right"}>Output / 1M</th>
                {canEdit ? <th className={thClass} /> : null}
              </tr>
            </thead>
            <tbody>
              {prices.map((p) => (
                <tr key={p.id}>
                  <td className={tdClass}><code className="font-mono text-xs">{p.modelPattern}</code></td>
                  <td className={tdClass + " text-fg-muted"}>{p.provider ?? "—"}</td>
                  <td className={tdClass + " tabular text-right"}>${p.inputPerMTok}</td>
                  <td className={tdClass + " tabular text-right"}>${p.outputPerMTok}</td>
                  {canEdit ? (
                    <td className={tdClass + " text-right"}>
                      <Button size="sm" variant="ghost" aria-label={`Delete price for ${p.modelPattern}`} disabled={pending} onClick={() => run(() => api(`/api/projects/${projectId}/prices/${p.id}`, { method: "DELETE" }))}>
                        <Trash2 />
                      </Button>
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-[13px] text-fg-faint">No prices yet, so only provider-reported costs are shown.</p>
      )}
      {canEdit ? (
        <form onSubmit={onSubmit} className="grid items-end gap-3 sm:grid-cols-[1.4fr_1fr_1fr_1fr_auto]">
          <Field label="Model or prefix*" htmlFor="p-model">
            <Input id="p-model" name="modelPattern" required maxLength={128} placeholder="gpt-4o-mini*" />
          </Field>
          <Field label="Provider" htmlFor="p-provider">
            <Input id="p-provider" name="provider" maxLength={64} placeholder="openai" />
          </Field>
          <Field label="Input $ / 1M" htmlFor="p-in">
            <Input id="p-in" name="input" type="number" min={0} step="0.0001" required />
          </Field>
          <Field label="Output $ / 1M" htmlFor="p-out">
            <Input id="p-out" name="output" type="number" min={0} step="0.0001" required />
          </Field>
          <Button type="submit" variant="primary" disabled={pending}>Save price</Button>
        </form>
      ) : null}
      {note}
    </div>
  );
}

const ROLE_HELP: Record<Role, string> = {
  viewer: "Read everything",
  member: "Plus agents, alerts and prices",
  admin: "Plus keys, privacy, members, data deletion",
  owner: "Plus deleting projects and managing admins",
};

export function MembersPanel({
  orgId,
  currentUserId,
  role,
  members,
  invites,
}: {
  orgId: string;
  currentUserId: string;
  role: Role;
  members: { userId: string; name: string; email: string; role: Role }[];
  invites: { id: string; email: string; role: Role; expiresAt: string }[];
}) {
  const { pending, run, note } = useAction();
  const [inviteUrl, setInviteUrl] = useState<string | null>(null);
  const isAdmin = role === "admin" || role === "owner";
  const assignable: Role[] = role === "owner" ? ["viewer", "member", "admin", "owner"] : ["viewer", "member"];

  return (
    <div className="space-y-4">
      <div className="overflow-x-auto rounded-md border border-line">
        <table className={tableClass}>
          <thead>
            <tr>
              <th className={thClass}>Member</th>
              <th className={thClass}>Role</th>
              <th className={thClass} />
            </tr>
          </thead>
          <tbody>
            {members.map((m) => {
              const editable = isAdmin && m.userId !== currentUserId && (role === "owner" || (m.role !== "admin" && m.role !== "owner"));
              return (
                <tr key={m.userId}>
                  <td className={tdClass}>
                    {m.name} {m.userId === currentUserId ? <span className="text-xs text-fg-faint">(you)</span> : null}
                    <span className="block text-xs text-fg-faint">{m.email}</span>
                  </td>
                  <td className={tdClass}>
                    {editable ? (
                      <Select
                        aria-label={`Role for ${m.name}`}
                        className="w-auto"
                        defaultValue={m.role}
                        disabled={pending}
                        onChange={(e) => run(() => api(`/api/orgs/${orgId}/members/${m.userId}`, { method: "PATCH", body: { role: e.target.value } }), "Role updated.")}
                      >
                        {assignable.map((r) => (
                          <option key={r} value={r}>{r}</option>
                        ))}
                      </Select>
                    ) : (
                      <Badge>{m.role}</Badge>
                    )}
                  </td>
                  <td className={tdClass + " text-right"}>
                    {editable ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={pending}
                        onClick={() => {
                          if (confirm(`Remove ${m.name} from the organization? Their sessions end immediately.`)) void run(() => api(`/api/orgs/${orgId}/members/${m.userId}`, { method: "DELETE" }), "Member removed.");
                        }}
                      >
                        Remove
                      </Button>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <ul className="grid gap-1 text-xs text-fg-faint sm:grid-cols-2">
        {(Object.keys(ROLE_HELP) as Role[]).map((r) => (
          <li key={r}>
            <span className="text-fg-muted">{r}</span>: {ROLE_HELP[r]}
          </li>
        ))}
      </ul>
      {invites.length ? (
        <div>
          <h3 className="mb-1.5 text-[13px] font-medium">Pending invites</h3>
          <ul className="space-y-1">
            {invites.map((i) => (
              <li key={i.id} className="flex items-center justify-between gap-2 text-[13px]">
                <span>
                  {i.email} <Badge>{i.role}</Badge> <span className="text-xs text-fg-faint">expires <LocalTime iso={i.expiresAt} relative /></span>
                </span>
                {isAdmin ? (
                  <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(() => api(`/api/orgs/${orgId}/invites/${i.id}`, { method: "DELETE" }), "Invite cancelled.")}>
                    Cancel
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {isAdmin ? (
        <form
          className="grid items-end gap-3 sm:grid-cols-[1fr_160px_auto]"
          onSubmit={async (e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const f = new FormData(form);
            setInviteUrl(null);
            await run(async () => {
              const res = await api<{ url: string }>(`/api/orgs/${orgId}/invites`, { body: { email: f.get("email"), role: f.get("role") } });
              setInviteUrl(res.url);
              form.reset();
            });
          }}
        >
          <Field label="Invite by email" htmlFor="inv-email">
            <Input id="inv-email" name="email" type="email" required placeholder="teammate@example.com" />
          </Field>
          <Field label="Role" htmlFor="inv-role">
            <Select id="inv-role" name="role" defaultValue="member">
              {assignable.map((r) => (
                <option key={r} value={r}>{r}</option>
              ))}
            </Select>
          </Field>
          <Button type="submit" variant="primary" disabled={pending}>Create invite link</Button>
        </form>
      ) : null}
      {inviteUrl ? (
        <div className="space-y-1.5">
          <p className="text-xs text-fg-muted">Send this single-use link to your teammate. It expires in 7 days and is not shown again.</p>
          <div className="flex items-center gap-2 rounded-md border border-line bg-ink px-3 py-2">
            <code className="min-w-0 flex-1 truncate font-mono text-xs">{inviteUrl}</code>
            <CopyButton value={inviteUrl} />
          </div>
        </div>
      ) : null}
      {note}
    </div>
  );
}

export function ProjectsPanel({ orgId, canCreate }: { orgId: string; canCreate: boolean }) {
  const { pending, run, note, router } = useAction();
  if (!canCreate) return <p className="text-[13px] text-fg-faint">Only admins can create projects.</p>;
  return (
    <div className="space-y-3">
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={async (e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          await run(async () => {
            const res = await api<{ id: string }>(`/api/orgs/${orgId}/projects`, { body: { name: f.get("name") } });
            router.push(`/p/${res.id}/api-keys`);
          });
        }}
      >
        <Field label="New project" htmlFor="np-name">
          <Input id="np-name" name="name" required maxLength={100} placeholder="Checkout assistant" className="w-72" />
        </Field>
        <Button type="submit" variant="primary" disabled={pending}>Create project</Button>
      </form>
      <div className="flex items-center gap-3">
        <Button
          disabled={pending}
          onClick={() =>
            run(async () => {
              const res = await api<{ projectId: string }>(`/api/orgs/${orgId}/demo`, { body: {} });
              router.push(`/p/${res.projectId}/overview`);
            })
          }
        >
          {pending ? "Working…" : "Create a demo project"}
        </Button>
        <span className="text-xs text-fg-faint">A separate project filled with generated sample data, labelled as demo everywhere.</span>
      </div>
      {note}
    </div>
  );
}

const EXPORT_RANGES = ["24h", "7d", "30d"] as const;
type ExportRange = (typeof EXPORT_RANGES)[number];
const isExportRange = (value: string): value is ExportRange => (EXPORT_RANGES as readonly string[]).includes(value);

export function DataPanel({ projectId, canExport, canDelete }: { projectId: string; canExport: boolean; canDelete: boolean }) {
  const { pending, run, note } = useAction();
  const [range, setRange] = useState<ExportRange>("30d");
  const [confirmAll, setConfirmAll] = useState(false);
  if (!canExport && !canDelete) return <p className="text-[13px] text-fg-faint">Only admins can export or delete data.</p>;
  return (
    <div className="space-y-4">
      {canExport ? (
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Export traces with spans (NDJSON)" htmlFor="exp-range">
            <Select id="exp-range" value={range} onChange={(e) => setRange(isExportRange(e.target.value) ? e.target.value : "30d")} className="w-48">
              <option value="24h">Last 24 hours</option>
              <option value="7d">Last 7 days</option>
              <option value="30d">Last 30 days</option>
            </Select>
          </Field>
          <a href={`/api/projects/${encodeURIComponent(projectId)}/export?range=${encodeURIComponent(range)}`} className="inline-flex h-8 items-center gap-1.5 rounded-md border border-line-strong bg-raised px-3 text-[13px] hover:bg-hover" download>
            <Download className="size-4" /> Download export
          </a>
        </div>
      ) : null}
      {canDelete ? (
        <div className="space-y-2">
          <form
            className="flex flex-wrap items-end gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              const date = new Date(String(f.get("before")));
              if (Number.isNaN(date.getTime())) return;
              if (confirm(`Delete every trace that started before ${date.toLocaleDateString()}? This cannot be undone.`)) {
                void run(() => api(`/api/projects/${projectId}/traces`, { method: "DELETE", body: { before: date.toISOString() } }), "Traces deleted.");
              }
            }}
          >
            <Field label="Delete traces started before" htmlFor="del-before">
              <Input id="del-before" name="before" type="date" required className="w-48" />
            </Field>
            <Button type="submit" variant="danger" disabled={pending}>Delete older traces</Button>
          </form>
          <Button variant="ghost" onClick={() => setConfirmAll(true)}>Delete all trace data…</Button>
          <Modal
            open={confirmAll}
            onClose={() => setConfirmAll(false)}
            title="Delete all trace data?"
            footer={
              <>
                <Button variant="ghost" onClick={() => setConfirmAll(false)}>Cancel</Button>
                <Button
                  variant="danger"
                  disabled={pending}
                  onClick={async () => {
                    await run(() => api(`/api/projects/${projectId}/traces`, { method: "DELETE", body: { all: true } }), "All trace data deleted.");
                    setConfirmAll(false);
                  }}
                >
                  Delete everything
                </Button>
              </>
            }
          >
            <p className="text-[13px] text-fg-muted">Every trace, span and error group in this project is removed. Agents, keys, prices and alert rules are kept.</p>
          </Modal>
        </div>
      ) : null}
      {note}
    </div>
  );
}

export function AccountPanel({ email }: { email: string }) {
  const { pending, run, note } = useAction();
  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const f = new FormData(form);
        if (f.get("next") !== f.get("confirm")) {
          await run(async () => {
            throw new Error("The new passwords do not match.");
          });
          return;
        }
        const ok = await run(
          () => api("/api/account/password", { body: { currentPassword: f.get("current"), newPassword: f.get("next") } }),
          "Password changed. Your other sessions were signed out.",
        );
        if (ok) form.reset();
      }}
    >
      <p className="text-[13px] text-fg-muted">Signed in as {email}.</p>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Current password" htmlFor="pw-current">
          <Input id="pw-current" name="current" type="password" autoComplete="current-password" required />
        </Field>
        <Field label="New password" htmlFor="pw-next">
          <Input id="pw-next" name="next" type="password" autoComplete="new-password" minLength={10} required />
        </Field>
        <Field label="Confirm new password" htmlFor="pw-confirm">
          <Input id="pw-confirm" name="confirm" type="password" autoComplete="new-password" minLength={10} required />
        </Field>
      </div>
      {note}
      <Button type="submit" disabled={pending}>Change password</Button>
    </form>
  );
}

export function DangerZone({ projectId, projectName }: { projectId: string; projectName: string }) {
  const { pending, run, note, router } = useAction();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-[13px] text-fg-muted">Delete this project with all its traces, agents, keys, prices and alerts.</p>
      <Button variant="danger" onClick={() => setOpen(true)}>Delete project</Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Delete this project?"
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
            <Button
              variant="danger"
              disabled={pending || typed !== projectName}
              onClick={() =>
                run(async () => {
                  await api(`/api/projects/${projectId}`, { method: "DELETE", body: { confirmName: typed } });
                  router.replace("/projects");
                })
              }
            >
              Delete project
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-[13px] text-fg-muted">
            This cannot be undone. Type <span className="font-medium text-fg">{projectName}</span> to confirm.
          </p>
          <Input value={typed} onChange={(e) => setTyped(e.target.value)} aria-label="Project name" />
          {note}
        </div>
      </Modal>
    </div>
  );
}
