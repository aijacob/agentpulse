import { redirect } from "next/navigation";
import { SignupForm } from "@/components/auth/auth-forms";
import { getSessionUser } from "@/server/auth/session";
import { signupAllowed, userCount } from "@/server/accounts";
import { Notice } from "@/components/ui";
import Link from "next/link";

export const metadata = { title: "Create account" };

export default async function SignupPage() {
  if (await getSessionUser()) redirect("/projects");
  const open = await signupAllowed();
  return (
    <>
      <h1 className="mb-5 text-base font-semibold">Create your account</h1>
      {open ? (
        <SignupForm isFirstUser={(await userCount()) === 0} />
      ) : (
        <div className="space-y-4">
          <Notice>Sign-up is closed on this instance. Ask an admin for an invite link.</Notice>
          <Link href="/login" className="text-[13px] text-signal-strong hover:underline">Back to sign in</Link>
        </div>
      )}
    </>
  );
}
