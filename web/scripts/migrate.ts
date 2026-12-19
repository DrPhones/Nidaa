import { Client } from "pg";
import { migrate } from "../src/server/db/migrate";

// Usage: MIGRATION_DATABASE_URL=postgres://nidaa_owner:...@host/nidaa npm run db:migrate
async function main(): Promise<void> {
  const connectionString = process.env.MIGRATION_DATABASE_URL;
  if (!connectionString) {
    throw new Error("MIGRATION_DATABASE_URL is not set (owner role, not the app role)");
  }
  const client = new Client({ connectionString, application_name: "nidaa-migrate" });
  await client.connect();
  try {
    const applied = await migrate(client);
    console.log(applied.length === 0 ? "No pending migrations." : `Applied: ${applied.join(", ")}`);
  } finally {
    await client.end();
  }
}

main().catch((error: unknown) => {
  console.error("Migration failed:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
