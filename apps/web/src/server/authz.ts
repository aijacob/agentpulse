import "server-only";
import { redirect, notFound as nextNotFound } from "next/navigation";
import { and, asc, eq } from "drizzle-orm";
import { memberships, organizations, projects, type Role } from "@agentpulse/database";
import { db } from "./db";
import { getSessionUser, type SessionUser } from "./auth/session";
import { forbidden, notFound, unauthorized } from "./http/respond";
import { assertSameOrigin } from "./http/guard";

const RANK: Record<Role, number> = { viewer: 0, member: 1, admin: 2, owner: 3 };

export function roleAtLeast(role: Role, min: Role): boolean {
  return RANK[role] >= RANK[min];
}

/**
 * What each role can do. Viewers read; members manage agents, alerts and
 * pricing; admins manage keys, privacy, members and can delete data; owners
 * can delete projects and manage other admins.
 */
export const PERMISSIONS = {
  read: "viewer",
  manageAgents: "member",
  manageAlerts: "member",
  managePricing: "member",
  manageKeys: "admin",
  manageSettings: "admin",
  manageMembers: "admin",
  deleteData: "admin",
  exportData: "admin",
  manageProjects: "owner",
} as const satisfies Record<string, Role>;
export type Permission = keyof typeof PERMISSIONS;

export function can(role: Role, permission: Permission): boolean {
  return roleAtLeast(role, PERMISSIONS[permission]);
}

export interface ProjectContext {
  user: SessionUser;
  role: Role;
  project: { id: string; name: string; orgId: string; isDemo: boolean };
  orgName: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function loadContext(user: SessionUser, projectId: string): Promise<ProjectContext | null> {
  if (!UUID.test(projectId)) return null;
  const rows = await db
    .select({
      id: projects.id,
      name: projects.name,
      orgId: projects.orgId,
      isDemo: projects.isDemo,
      orgName: organizations.name,
      role: memberships.role,
    })
    .from(projects)
    .innerJoin(organizations, eq(organizations.id, projects.orgId))
    .innerJoin(memberships, and(eq(memberships.orgId, projects.orgId), eq(memberships.userId, user.id)))
    .where(eq(projects.id, projectId))
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  return {
    user,
    role: row.role,
    orgName: row.orgName,
    project: { id: row.id, name: row.name, orgId: row.orgId, isDemo: row.isDemo },
  };
}

// ---------------------------------------------------------------------------
// Pages (Server Components): redirect or 404 instead of throwing API errors.
// ---------------------------------------------------------------------------

export async function requireUser(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  return user;
}

export async function requireProjectPage(projectId: string, permission: Permission = "read"): Promise<ProjectContext> {
  const user = await requireUser();
  const ctx = await loadContext(user, projectId);
  // A project the user cannot see is reported as missing, so its existence is not leaked.
  if (!ctx || !can(ctx.role, permission)) nextNotFound();
  return ctx;
}

// ---------------------------------------------------------------------------
// Route handlers: throw ApiErrors and enforce CSRF origin checks.
// ---------------------------------------------------------------------------

export async function apiUser(request: Request): Promise<SessionUser> {
  assertSameOrigin(request);
  const user = await getSessionUser();
  if (!user) throw unauthorized();
  return user;
}

export async function apiProject(request: Request, projectId: string, permission: Permission = "read"): Promise<ProjectContext> {
  const user = await apiUser(request);
  const ctx = await loadContext(user, projectId);
  if (!ctx) throw notFound("Project not found");
  if (!can(ctx.role, permission)) throw forbidden();
  return ctx;
}

export async function apiOrgRole(request: Request, orgId: string, min: Role): Promise<{ user: SessionUser; role: Role }> {
  const user = await apiUser(request);
  if (!UUID.test(orgId)) throw notFound("Organisation not found");
  const rows = await db
    .select({ role: memberships.role })
    .from(memberships)
    .where(and(eq(memberships.orgId, orgId), eq(memberships.userId, user.id)))
    .limit(1);
  const role = rows[0]?.role;
  if (!role) throw notFound("Organisation not found");
  if (!roleAtLeast(role, min)) throw forbidden();
  return { user, role };
}

export interface UserProject {
  id: string;
  name: string;
  isDemo: boolean;
  orgId: string;
  orgName: string;
  role: Role;
}

export async function listUserProjects(userId: string): Promise<UserProject[]> {
  return db
    .select({
      id: projects.id,
      name: projects.name,
      isDemo: projects.isDemo,
      orgId: organizations.id,
      orgName: organizations.name,
      role: memberships.role,
    })
    .from(memberships)
    .innerJoin(organizations, eq(organizations.id, memberships.orgId))
    .innerJoin(projects, eq(projects.orgId, organizations.id))
    .where(eq(memberships.userId, userId))
    .orderBy(asc(organizations.name), asc(projects.isDemo), asc(projects.createdAt));
}
