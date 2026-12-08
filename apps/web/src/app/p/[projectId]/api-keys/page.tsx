import { desc, eq } from "drizzle-orm";
import { apiKeys, users } from "@agentpulse/database";
import { db } from "@/server/db";
import { can, requireProjectPage } from "@/server/authz";
import { publicOrigin } from "@/server/origin";

import { Badge, EmptyState, Notice, PageHeader, Panel, tableClass, tdClass, thClass } from "@/components/ui";
import { CreateKeyButton, RevokeKeyButton } from "@/components/forms/key-forms";
import { LocalTime } from "@/components/local-time";

export const metadata = { title: "API keys" };

function isPast(date: Date | null): boolean {
  return date !== null && date.getTime() < Date.now();
}

export default async function ApiKeysPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const ctx = await requireProjectPage(projectId);
  if (!can(ctx.role, "manageKeys")) {
    return (
      <>
        <PageHeader title="API keys" />
        <Notice>Only admins and owners can see and manage API keys. Ask one of them for a key.</Notice>
      </>
    );
  }
  const keys = await db
    .select({
      id: apiKeys.id,
      name: apiKeys.name,
      prefix: apiKeys.prefix,
      createdAt: apiKeys.createdAt,
      lastUsedAt: apiKeys.lastUsedAt,
      expiresAt: apiKeys.expiresAt,
      revokedAt: apiKeys.revokedAt,
      createdBy: users.name,
    })
    .from(apiKeys)
    .leftJoin(users, eq(users.id, apiKeys.createdBy))
    .where(eq(apiKeys.projectId, projectId))
    .orderBy(desc(apiKeys.createdAt));
  const origin = await publicOrigin();

  return (
    <>
      <PageHeader
        title="API keys"
        description="Keys let your applications send traces to this project. They can only write data, never read it. AgentPulse stores a hash, so a key is shown once, when you create it."
        actions={<CreateKeyButton projectId={projectId} endpoint={origin} />}
      />
      {keys.length ? (
        <Panel bodyClassName="p-0 overflow-x-auto">
          <table className={tableClass}>
            <thead>
              <tr>
                <th className={thClass}>Name</th>
                <th className={thClass}>Key</th>
                <th className={thClass}>Status</th>
                <th className={thClass}>Last used</th>
                <th className={thClass}>Created</th>
                <th className={thClass} />
              </tr>
            </thead>
            <tbody>
              {keys.map((k) => {
                const expired = isPast(k.expiresAt);
                return (
                  <tr key={k.id} className={k.revokedAt ? "opacity-60" : ""}>
                    <td className={tdClass}>{k.name}</td>
                    <td className={tdClass}><code className="font-mono text-xs text-fg-muted">{k.prefix}…</code></td>
                    <td className={tdClass}>
                      {k.revokedAt ? <Badge tone="bad">Revoked</Badge> : expired ? <Badge tone="warn">Expired</Badge> : <Badge tone="ok">Active</Badge>}
                      {k.expiresAt && !k.revokedAt && !expired ? <span className="ml-2 text-[11px] text-fg-faint">expires <LocalTime iso={k.expiresAt.toISOString()} relative /></span> : null}
                    </td>
                    <td className={tdClass + " text-fg-muted"}>{k.lastUsedAt ? <LocalTime iso={k.lastUsedAt.toISOString()} relative /> : "Never"}</td>
                    <td className={tdClass + " text-fg-muted"}>
                      <LocalTime iso={k.createdAt.toISOString()} />
                      {k.createdBy ? <span className="block text-[11px] text-fg-faint">by {k.createdBy}</span> : null}
                    </td>
                    <td className={tdClass + " text-right"}>{!k.revokedAt ? <RevokeKeyButton projectId={projectId} keyId={k.id} name={k.name} /> : null}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Panel>
      ) : (
        <EmptyState title="No API keys yet">Create a key, put it in your application&apos;s environment, and send your first trace.</EmptyState>
      )}
      <p className="mt-4 text-xs text-fg-faint">
        To rotate a key: create a new one, deploy it, then revoke the old one. Revocation takes effect immediately.
      </p>
    </>
  );
}
