import { and, eq, gt, isNull } from "drizzle-orm";
import { invites, organizations } from "@agentpulse/database";
import { db } from "@/server/db";
import { sha256 } from "@/server/crypto";
import { getSessionUser } from "@/server/auth/session";
import { InviteForm } from "@/components/auth/auth-forms";
import { Notice } from "@/components/ui";

export const metadata = { title: "Accept invite" };

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const [invite] =
    token.length <= 200
      ? await db
          .select({ email: invites.email, orgName: organizations.name })
          .from(invites)
          .innerJoin(organizations, eq(organizations.id, invites.orgId))
          .where(and(eq(invites.tokenHash, sha256(token)), isNull(invites.usedAt), gt(invites.expiresAt, new Date())))
          .limit(1)
      : [];
  const user = await getSessionUser();
  return (
    <>
      <h1 className="mb-5 text-base font-semibold">Join a team</h1>
      {invite ? (
        <InviteForm token={token} email={invite.email} orgName={invite.orgName} signedInAs={user?.email ?? null} />
      ) : (
        <Notice tone="warn">This invite link is invalid, expired or already used. Ask the person who invited you for a new one.</Notice>
      )}
    </>
  );
}
