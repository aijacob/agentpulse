/**
 * Runs once when the server starts: applies database migrations and starts
 * the background worker (alerts, notification retries, retention).
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { boot } = await import("./server/boot");
  await boot();
}
