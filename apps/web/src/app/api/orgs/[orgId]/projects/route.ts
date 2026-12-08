import { z } from "zod";
import { apiOrgRole } from "@/server/authz";
import { createProject } from "@/server/accounts";
import { handle, json, readJson } from "@/server/http/respond";
import { audit } from "@/server/audit";

type Ctx = { params: Promise<{ orgId: string }> };

export const POST = handle(async (request: Request, { params }: Ctx) => {
  const { orgId } = await params;
  const { user } = await apiOrgRole(request, orgId, "admin");
  const input = await readJson(request, z.object({ name: z.string().trim().min(1).max(100) }));
  const project = await createProject(orgId, input.name);
  await audit({ orgId, projectId: project.id, actorUserId: user.id, action: "project.created", target: input.name });
  return json({ id: project.id }, { status: 201 });
});
