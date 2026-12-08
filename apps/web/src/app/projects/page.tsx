import { redirect } from "next/navigation";
import { requireUser, listUserProjects } from "@/server/authz";

/** Sends a signed-in user to their most relevant project. */
export default async function ProjectsIndex() {
  const user = await requireUser();
  const projects = await listUserProjects(user.id);
  const first = projects.find((p) => !p.isDemo) ?? projects[0];
  if (!first) redirect("/onboarding");
  redirect(`/p/${first.id}/overview`);
}
