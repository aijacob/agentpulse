import { apiOrgRole } from "@/server/authz";
import { createDemoProject } from "@/server/demo";
import { handle, json } from "@/server/http/respond";
import { audit } from "@/server/audit";

type Ctx = { params: Promise<{ orgId: string }> };

/** Creates a separate, clearly labelled demo project filled with generated sample data. */
export const POST = handle(async (request: Request, { params }: Ctx) => {
  const { orgId } = await params;
  const { user } = await apiOrgRole(request, orgId, "admin");
  const projectId = await createDemoProject(orgId);
  await audit({ orgId, projectId, actorUserId: user.id, action: "project.demo_created" });
  return json({ projectId }, { status: 201 });
});
