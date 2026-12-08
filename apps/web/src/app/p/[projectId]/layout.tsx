import { AppShell } from "@/components/app-shell";
import { listUserProjects, requireProjectPage } from "@/server/authz";

export default async function ProjectLayout({ children, params }: { children: React.ReactNode; params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const ctx = await requireProjectPage(projectId);
  const projects = await listUserProjects(ctx.user.id);
  const current = projects.find((p) => p.id === projectId)!;
  return (
    <AppShell projects={projects} current={current} user={{ name: ctx.user.name, email: ctx.user.email }}>
      {children}
    </AppShell>
  );
}
