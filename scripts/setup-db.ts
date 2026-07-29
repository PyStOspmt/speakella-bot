import "dotenv/config";
import { drizzle } from "drizzle-orm/neon-http";
import { neon } from "@neondatabase/serverless";
import { migrate } from "drizzle-orm/neon-http/migrator";
import { resolve } from "path";

async function main() {
  if (!process.env.DATABASE_URL) {
    console.error("DATABASE_URL is required. Set it in .env");
    process.exit(1);
  }

  const sql = neon(process.env.DATABASE_URL);
  const db = drizzle({ client: sql });

  const migrationsFolder = resolve(process.cwd(), "drizzle");

  console.log("Running migrations...");
  try {
    await migrate(db, { migrationsFolder });
    console.log("✅ Migrations complete!");
  } catch (err) {
    console.error("❌ Migration failed:", err);
    process.exit(1);
  }

  process.exit(0);
}

main();
