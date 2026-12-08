import { redirect } from "next/navigation";
import Link from "next/link";
import { listUserProjects, requireUser, roleAtLeast } from "@/server/authz";
import { publicOrigin } from "@/server/origin";
import { Logo } from "@/components/logo";
import { Onboarding } from "@/components/onboarding";

export const metadata = { title: "Get started" };

export default async function OnboardingPage() {
  const user = await requireUser();
  const projects = await listUserProjects(user.id);
  const project = projects.find((p) => !p.isDemo) ?? projects[0];
  if (!project) redirect("/login");
  const origin = await publicOrigin();
  return (
    <main className="mx-auto max-w-3xl px-4 py-10">
      <div className="mb-8 flex items-center justify-between">
        <Logo />
        <Link href={`/p/${project.id}/overview`} className="text-[13px] text-fg-muted hover:text-fg">Skip to dashboard</Link>
      </div>
      <h1 className="text-2xl font-semibold tracking-tight">Connect your first agent</h1>
      <p className="mt-1 text-[13px] text-fg-muted">
        Three steps, about five minutes. Data goes into <span className="text-fg">{project.name}</span> in {project.orgName}.
      </p>
      <Onboarding
        projectId={project.id}
        orgId={project.orgId}
        endpoint={origin}
        canManageKeys={roleAtLeast(project.role, "admin")}
      />
    </main>
  );
}
