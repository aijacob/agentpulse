import { destroySession } from "@/server/auth/session";
import { assertSameOrigin } from "@/server/http/guard";
import { handle, json } from "@/server/http/respond";

export const POST = handle(async (request: Request) => {
  assertSameOrigin(request);
  await destroySession();
  return json({ ok: true });
});
