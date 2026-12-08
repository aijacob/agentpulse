import { redirect } from "next/navigation";
import { LoginForm } from "@/components/auth/auth-forms";
import { getSessionUser } from "@/server/auth/session";
import { signupAllowed, userCount } from "@/server/accounts";

export const metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  if (await getSessionUser()) redirect("/projects");
  if ((await userCount()) === 0) redirect("/signup");
  const { next } = await searchParams;
  return (
    <>
      <h1 className="mb-5 text-base font-semibold">Sign in to AgentPulse</h1>
      <LoginForm next={next} signupOpen={await signupAllowed()} />
    </>
  );
}
