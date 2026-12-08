import "server-only";
import { count, sql } from "drizzle-orm";
import { memberships, organizations, projectSettings, projects, users } from "@agentpulse/database";
import { db } from "./db";
import { env } from "./env";
import { hashPassword } from "./auth/password";

export async function userCount(): Promise<number> {
  const rows = await db.select({ n: count() }).from(users);
  return rows[0]?.n ?? 0;
}

/** Self-hosted instances close public sign-up once the first account exists. */
export async function signupAllowed(): Promise<boolean> {
  const policy = env().AGENTPULSE_ALLOW_SIGNUP;
  if (policy === "true") return true;
  if (policy === "false") return (await userCount()) === 0;
  return (await userCount()) === 0;
}

export async function findUserByEmail(email: string) {
  const rows = await db
    .select()
    .from(users)
    .where(sql`lower(${users.email}) = lower(${email})`)
    .limit(1);
  return rows[0] ?? null;
}

export async function createProject(orgId: string, name: string, isDemo = false) {
  return db.transaction(async (tx) => {
    const [project] = await tx.insert(projects).values({ orgId, name, isDemo }).returning();
    if (!project) throw new Error("Project insert failed");
    await tx.insert(projectSettings).values({ projectId: project.id });
    return project;
  });
}

/** Creates a user, their organisation (as owner) and a first project. */
export async function createAccountWithOrg(input: { name: string; email: string; password: string; orgName?: string }) {
  const passwordHash = await hashPassword(input.password);
  return db.transaction(async (tx) => {
    const [user] = await tx
      .insert(users)
      .values({ name: input.name, email: input.email.trim(), passwordHash })
      .returning({ id: users.id });
    if (!user) throw new Error("User insert failed");
    const [org] = await tx
      .insert(organizations)
      .values({ name: input.orgName?.trim() || `${input.name.split(" ")[0]}'s organization` })
      .returning({ id: organizations.id });
    if (!org) throw new Error("Organization insert failed");
    await tx.insert(memberships).values({ orgId: org.id, userId: user.id, role: "owner" });
    const [project] = await tx.insert(projects).values({ orgId: org.id, name: "My first project" }).returning({ id: projects.id });
    if (!project) throw new Error("Project insert failed");
    await tx.insert(projectSettings).values({ projectId: project.id });
    return { userId: user.id, orgId: org.id, projectId: project.id };
  });
}
