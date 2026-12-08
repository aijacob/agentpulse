import { and, asc, eq, gt, isNull } from "drizzle-orm";
import { invites, memberships, modelPrices, projectSettings, users } from "@agentpulse/database";
import { DEFAULT_SENSITIVE_KEYS } from "@agentpulse/shared";
import { db } from "@/server/db";
import { can, requireProjectPage } from "@/server/authz";
import { PageHeader, Panel } from "@/components/ui";
import {
  AccountPanel,
  DangerZone,
  DataPanel,
  GeneralForm,
  MembersPanel,
  PricingPanel,
  PrivacyForm,
  ProjectsPanel,
} from "@/components/forms/settings-forms";

export const metadata = { title: "Settings" };

export default async function SettingsPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const ctx = await requireProjectPage(projectId);
  const [[settings], prices, members, pending] = await Promise.all([
    db.select().from(projectSettings).where(eq(projectSettings.projectId, projectId)),
    db.select().from(modelPrices).where(eq(modelPrices.projectId, projectId)).orderBy(asc(modelPrices.modelPattern)),
    db
      .select({ userId: users.id, name: users.name, email: users.email, role: memberships.role })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(eq(memberships.orgId, ctx.project.orgId))
      .orderBy(asc(users.name)),
    db
      .select({ id: invites.id, email: invites.email, role: invites.role, expiresAt: invites.expiresAt })
      .from(invites)
      .where(and(eq(invites.orgId, ctx.project.orgId), isNull(invites.usedAt), gt(invites.expiresAt, new Date()))),
  ]);
  const s = settings ?? {
    capturePayloads: true,
    redactSecrets: true,
    redactEmails: false,
    redactKeys: [],
    retentionDays: 30,
    maxPayloadBytes: 32768,
  };

  return (
    <>
      <PageHeader title="Settings" description={`${ctx.project.name} in ${ctx.orgName}. You are ${ctx.role === "admin" || ctx.role === "owner" ? "an" : "a"} ${ctx.role}.`} />
      <div className="max-w-4xl space-y-4">
        <Panel title="General">
          <GeneralForm projectId={projectId} orgId={ctx.project.orgId} projectName={ctx.project.name} orgName={ctx.orgName} canEdit={can(ctx.role, "manageSettings")} />
        </Panel>
        <div id="privacy" className="scroll-mt-4">
          <Panel title="Privacy and retention" description="Applied on the server before anything is stored. Changes affect new data only.">
            <PrivacyForm
              projectId={projectId}
              canEdit={can(ctx.role, "manageSettings")}
              defaultKeys={DEFAULT_SENSITIVE_KEYS}
              settings={{
                capturePayloads: s.capturePayloads,
                redactSecrets: s.redactSecrets,
                redactEmails: s.redactEmails,
                redactKeys: s.redactKeys,
                retentionDays: s.retentionDays,
                maxPayloadBytes: s.maxPayloadBytes,
              }}
            />
          </Panel>
        </div>
        <div id="pricing" className="scroll-mt-4">
          <Panel
            title="Model pricing"
            description="AgentPulse ships without prices because providers change them. Enter your current prices in USD per million tokens. A pattern ending in * matches every model starting with that text. Saving recalculates estimated costs for stored data."
          >
            <PricingPanel
              projectId={projectId}
              canEdit={can(ctx.role, "managePricing")}
              prices={prices.map((p) => ({ id: p.id, modelPattern: p.modelPattern, provider: p.provider, inputPerMTok: p.inputPerMTok, outputPerMTok: p.outputPerMTok }))}
              isDemo={ctx.project.isDemo}
            />
          </Panel>
        </div>
        <div id="members" className="scroll-mt-4">
          <Panel title="Members" description="Members belong to the organization and can see all of its projects.">
            <MembersPanel
              orgId={ctx.project.orgId}
              currentUserId={ctx.user.id}
              role={ctx.role}
              members={members}
              invites={pending.map((i) => ({ ...i, expiresAt: i.expiresAt.toISOString() }))}
            />
          </Panel>
        </div>
        <div id="projects" className="scroll-mt-4">
          <Panel title="Projects" description="Use separate projects for separate products or teams. API keys, prices and settings are per project.">
            <ProjectsPanel orgId={ctx.project.orgId} canCreate={can(ctx.role, "manageMembers")} />
          </Panel>
        </div>
        <div id="data" className="scroll-mt-4">
          <Panel title="Export and delete data">
            <DataPanel projectId={projectId} canExport={can(ctx.role, "exportData")} canDelete={can(ctx.role, "deleteData")} />
          </Panel>
        </div>
        <Panel title="Your account">
          <AccountPanel email={ctx.user.email} />
        </Panel>
        {can(ctx.role, "manageProjects") ? (
          <Panel title="Danger zone">
            <DangerZone projectId={projectId} projectName={ctx.project.name} />
          </Panel>
        ) : null}
      </div>
    </>
  );
}
