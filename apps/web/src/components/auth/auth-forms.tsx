"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { Button, Field, Input, Notice } from "@/components/ui";

function safeNext(next: string | null | undefined): string {
  // Only allow same-site relative paths to prevent open redirects.
  return next && next.startsWith("/") && !next.startsWith("//") ? next : "/projects";
}

export function LoginForm({ next, signupOpen }: { next?: string; signupOpen: boolean }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    setError(null);
    try {
      await api("/api/auth/login", { body: { email: form.get("email"), password: form.get("password") } });
      router.replace(safeNext(next));
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Sign-in failed.");
      setPending(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <Field label="Email" htmlFor="email">
        <Input id="email" name="email" type="email" autoComplete="email" required autoFocus />
      </Field>
      <Field label="Password" htmlFor="password">
        <Input id="password" name="password" type="password" autoComplete="current-password" required />
      </Field>
      {error ? <Notice tone="bad">{error}</Notice> : null}
      <Button type="submit" variant="primary" size="lg" className="w-full" disabled={pending}>
        {pending ? "Signing in…" : "Sign in"}
      </Button>
      <p className="text-center text-[13px] text-fg-muted">
        {signupOpen ? (
          <>
            New here? <Link href="/signup" className="text-signal-strong hover:underline">Create the first account</Link>
          </>
        ) : (
          "Need access? Ask an admin of this instance for an invite link."
        )}
      </p>
    </form>
  );
}

export function SignupForm({ isFirstUser }: { isFirstUser: boolean }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    setError(null);
    try {
      await api("/api/auth/signup", {
        body: {
          name: form.get("name"),
          email: form.get("email"),
          password: form.get("password"),
          orgName: form.get("orgName") || undefined,
        },
      });
      router.replace("/onboarding");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Sign-up failed.");
      setPending(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      {isFirstUser ? (
        <Notice>You are creating the first account on this instance. It becomes the owner, and public sign-up closes afterwards.</Notice>
      ) : null}
      <Field label="Your name" htmlFor="name">
        <Input id="name" name="name" autoComplete="name" required maxLength={100} autoFocus />
      </Field>
      <Field label="Email" htmlFor="email">
        <Input id="email" name="email" type="email" autoComplete="email" required />
      </Field>
      <Field label="Password" htmlFor="password" hint="At least 10 characters.">
        <Input id="password" name="password" type="password" autoComplete="new-password" minLength={10} required />
      </Field>
      <Field label="Organization name" htmlFor="orgName" hint="Optional. You can rename it later.">
        <Input id="orgName" name="orgName" maxLength={100} />
      </Field>
      {error ? <Notice tone="bad">{error}</Notice> : null}
      <Button type="submit" variant="primary" size="lg" className="w-full" disabled={pending}>
        {pending ? "Creating account…" : "Create account"}
      </Button>
      <p className="text-center text-[13px] text-fg-muted">
        Already have an account? <Link href="/login" className="text-signal-strong hover:underline">Sign in</Link>
      </p>
    </form>
  );
}

export function InviteForm({ token, email, orgName, signedInAs }: { token: string; email: string; orgName: string; signedInAs: string | null }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const matches = signedInAs?.toLowerCase() === email.toLowerCase();

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    setError(null);
    try {
      await api("/api/invites/accept", {
        body: matches ? { token } : { token, name: form.get("name"), password: form.get("password") },
      });
      router.replace("/projects");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not accept the invite.");
      setPending(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <p className="text-[13px] text-fg-muted">
        You have been invited to join <span className="text-fg">{orgName}</span> as <span className="text-fg">{email}</span>.
      </p>
      {signedInAs && !matches ? (
        <Notice tone="warn">You are signed in as {signedInAs}. Sign out first to accept an invite for {email}.</Notice>
      ) : null}
      {!signedInAs ? (
        <>
          <Field label="Your name" htmlFor="name">
            <Input id="name" name="name" required maxLength={100} autoFocus />
          </Field>
          <Field label="Choose a password" htmlFor="password" hint="At least 10 characters.">
            <Input id="password" name="password" type="password" autoComplete="new-password" minLength={10} required />
          </Field>
        </>
      ) : null}
      {error ? <Notice tone="bad">{error}</Notice> : null}
      <Button type="submit" variant="primary" size="lg" className="w-full" disabled={pending || (!!signedInAs && !matches)}>
        {pending ? "Joining…" : "Accept invite"}
      </Button>
    </form>
  );
}
