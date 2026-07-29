import "dotenv/config";
import { db } from "../src/db/client.js";

async function main() {
  console.log("Adding status, reviewed_by, reviewed_at columns to holidays...");

  await db.execute(`
    ALTER TABLE holidays
    ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'pending',
    ADD COLUMN IF NOT EXISTS reviewed_by UUID REFERENCES users(id),
    ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;
  `);

  console.log("Done! All existing holidays set to 'approved' (backward compat).");

  await db.execute(`
    UPDATE holidays SET status = 'approved' WHERE status = 'pending' AND reviewed_by IS NULL;
  `);

  console.log("Migration complete.");
  process.exit(0);
}

main().catch((err) => {
  console.error("Migration failed:", err);
  process.exit(1);
});
