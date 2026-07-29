import "dotenv/config";
import { neon } from "@neondatabase/serverless";

async function main() {
  const sql = neon(process.env.DATABASE_URL!);

  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS morning_summary_enabled boolean DEFAULT true NOT NULL`;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS morning_summary_time text DEFAULT '08:00'`;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS lesson_check_enabled boolean DEFAULT true NOT NULL`;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS package_alerts_enabled boolean DEFAULT true NOT NULL`;

  console.log("Done");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
