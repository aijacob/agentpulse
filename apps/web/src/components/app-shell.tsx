"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  Activity,
  Bell,
  Bot,
  ChevronDown,
  CircleDollarSign,
  Cpu,
  KeyRound,
  LayoutDashboard,
  ListTree,
  LogOut,
  Menu,
  Plug,
  Plus,
  Settings,
  TriangleAlert,
  X,
} from "lucide-react";
import { LogoMark } from "./logo";
import { cn } from "./ui";
import { api } from "@/lib/api";

export interface ShellProject {
  id: string;
  name: string;
  isDemo: boolean;
  orgId: string;
  orgName: string;
}

const NAV = [
  { group: "Monitor", items: [
    { href: "overview", label: "Overview", icon: LayoutDashboard },
    { href: "live", label: "Live activity", icon: Activity },
    { href: "traces", label: "Traces", icon: ListTree },
    { href: "agents", label: "Agents", icon: Bot },
  ] },
  { group: "Analyze", items: [
    { href: "llm", label: "LLM usage", icon: Cpu },
    { href: "costs", label: "Costs", icon: CircleDollarSign },
    { href: "errors", label: "Errors", icon: TriangleAlert },
    { href: "alerts", label: "Alerts", icon: Bell },
  ] },
  { group: "Configure", items: [
    { href: "integrations", label: "Integrations", icon: Plug },
    { href: "api-keys", label: "API keys", icon: KeyRound },
    { href: "settings", label: "Settings", icon: Settings },
  ] },
];

function ProjectSwitcher({ projects, current }: { projects: ShellProject[]; current: ShellProject }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const byOrg = projects.reduce<Record<string, ShellProject[]>>((acc, p) => {
    (acc[p.orgName] ??= []).push(p);
    return acc;
  }, {});

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="listbox"
        className="flex w-full items-center gap-2 rounded-md border border-line bg-raised px-2.5 py-1.5 text-left hover:bg-hover"
      >
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[11px] text-fg-faint">{current.orgName}</span>
          <span className="block truncate text-[13px] font-medium text-fg">{current.name}</span>
        </span>
        {current.isDemo ? <span className="rounded-sm bg-warn-dim px-1 text-[10px] text-warn">Demo</span> : null}
        <ChevronDown className="size-3.5 text-fg-muted" />
      </button>
      {open ? (
        <div role="listbox" className="absolute left-0 right-0 z-30 mt-1 max-h-80 overflow-auto rounded-md border border-line-strong bg-raised p-1 shadow-xl shadow-black/40">
          {Object.entries(byOrg).map(([org, list]) => (
            <div key={org} className="py-1">
              <div className="px-2 pb-1 text-[11px] text-fg-faint">{org}</div>
              {list.map((p) => (
                <Link
                  key={p.id}
                  href={`/p/${p.id}/overview`}
                  onClick={() => setOpen(false)}
                  role="option"
                  aria-selected={p.id === current.id}
                  className={cn("flex items-center justify-between rounded px-2 py-1.5 text-[13px] hover:bg-hover", p.id === current.id ? "text-fg" : "text-fg-muted")}
                >
                  <span className="truncate">{p.name}</span>
                  {p.isDemo ? <span className="text-[10px] text-warn">Demo</span> : null}
                </Link>
              ))}
            </div>
          ))}
          <Link
            href={`/p/${current.id}/settings#projects`}
            onClick={() => setOpen(false)}
            className="mt-1 flex items-center gap-1.5 border-t border-line px-2 pt-2 pb-1.5 text-[13px] text-fg-muted hover:text-fg"
          >
            <Plus className="size-3.5" /> New project
          </Link>
        </div>
      ) : null}
    </div>
  );
}

export function AppShell({
  projects,
  current,
  user,
  children,
}: {
  projects: ShellProject[];
  current: ShellProject;
  user: { name: string; email: string };
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const base = `/p/${current.id}`;

  async function signOut() {
    await api("/api/auth/logout", { method: "POST" }).catch(() => {});
    router.replace("/login");
    router.refresh();
  }

  const sidebar = (
    <nav aria-label="Main" className="flex h-full flex-col gap-4 px-3 py-3">
      <div className="flex items-center gap-2 px-1">
        <LogoMark className="size-5" />
        <span className="text-[13px] font-semibold tracking-tight">AgentPulse</span>
      </div>
      <ProjectSwitcher projects={projects} current={current} />
      <div className="flex-1 space-y-4 overflow-y-auto">
        {NAV.map((section) => (
          <div key={section.group}>
            <div className="px-2 pb-1 text-[11px] text-fg-faint">{section.group}</div>
            <ul className="space-y-px">
              {section.items.map((item) => {
                const href = `${base}/${item.href}`;
                const active = pathname === href || pathname.startsWith(href + "/");
                const Icon = item.icon;
                return (
                  <li key={item.href}>
                    <Link
                      href={href}
                      onClick={() => setMobileOpen(false)}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "flex items-center gap-2.5 rounded-md px-2 py-1.5 text-[13px]",
                        active ? "bg-raised text-fg" : "text-fg-muted hover:bg-raised/60 hover:text-fg",
                      )}
                    >
                      <Icon className={cn("size-4", active ? "text-signal" : "")} />
                      {item.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
      <div className="flex items-center gap-2 border-t border-line px-1 pt-3">
        <div className="flex size-7 shrink-0 items-center justify-center rounded-full bg-raised text-xs font-medium text-fg-muted">
          {user.name.slice(0, 1).toUpperCase()}
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] text-fg">{user.name}</div>
          <div className="truncate text-[11px] text-fg-faint">{user.email}</div>
        </div>
        <button type="button" onClick={signOut} className="rounded p-1.5 text-fg-muted hover:bg-hover hover:text-fg" aria-label="Sign out" title="Sign out">
          <LogOut className="size-4" />
        </button>
      </div>
    </nav>
  );

  return (
    <div className="flex min-h-dvh">
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 border-r border-line bg-panel lg:block">{sidebar}</aside>
      {mobileOpen ? (
        <div className="fixed inset-0 z-40 lg:hidden">
          <button type="button" className="absolute inset-0 bg-black/60" aria-label="Close menu" onClick={() => setMobileOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-64 border-r border-line bg-panel">{sidebar}</aside>
        </div>
      ) : null}
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="sticky top-0 z-20 flex items-center gap-2 border-b border-line bg-ink/95 px-4 py-2 backdrop-blur lg:hidden">
          <button type="button" onClick={() => setMobileOpen(true)} className="rounded p-1.5 text-fg-muted hover:bg-hover" aria-label="Open menu">
            {mobileOpen ? <X className="size-5" /> : <Menu className="size-5" />}
          </button>
          <span className="truncate text-[13px] font-medium">{current.name}</span>
        </div>
        {current.isDemo ? (
          <div className="border-b border-warn/20 bg-warn-dim px-4 py-1.5 text-xs text-warn sm:px-6">
            Demo project: every number here comes from generated sample data, not from a real application.
          </div>
        ) : null}
        <main className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-5 sm:px-6">{children}</main>
      </div>
    </div>
  );
}
