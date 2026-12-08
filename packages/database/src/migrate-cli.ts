import path from "node:path";
import { fileURLToPath } from "node:url";
import { runMigrations } from "./migrate";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is not set");
  process.exit(1);
}
const folder = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../drizzle");
runMigrations(url, folder)
  .then(() => console.log("Migrations applied"))
  .catch((error: unknown) => {
    console.error("Migration failed:", error instanceof Error ? error.message : error);
    process.exit(1);
  });
