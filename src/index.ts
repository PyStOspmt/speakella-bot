import "dotenv/config";
import { Bot } from "grammy";
import { registerCommands } from "./bot/commands.js";
import { startScheduler } from "./services/scheduler.js";
import type { BotContext } from "./bot/session.js";
import { db } from "./db/client.js";
import { botErrors } from "./db/schema.js";

const BOT_TOKEN = process.env.BOT_TOKEN!;
const PORT = parseInt(process.env.PORT || "3000", 10);
const WEBHOOK_URL = process.env.WEBHOOK_URL;
const WEBHOOK_SECRET = process.env.BOT_WEBHOOK_SECRET;

if (!BOT_TOKEN) {
  console.error("BOT_TOKEN is required. Set it in .env");
  process.exit(1);
}

if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is required. Set it in .env");
  process.exit(1);
}

const bot = new Bot<BotContext>(BOT_TOKEN);

bot.catch(async (err) => {
  console.error("Bot error:", err.error);
  try {
    const ctx = err.ctx;
    const userId = ctx.session?.user?.id;
    const errorObj = err.error as Error;
    await db.insert(botErrors).values({
      error: errorObj.message || String(err.error),
      stack: errorObj.stack || undefined,
      userId: userId || undefined,
      context: {
        dialog: ctx.session?.dialog ?? null,
        step: ctx.session?.step ?? null,
        updateType: ctx.update?.update_id ?? null,
      },
    });
  } catch (logErr) {
    console.error("Failed to log error to DB:", logErr);
  }
});

registerCommands(bot);
startScheduler(bot);

async function main() {
  if (WEBHOOK_URL) {
    await startHealthServer();

    await bot.api.setWebhook(WEBHOOK_URL, {
      secret_token: WEBHOOK_SECRET,
    });
    console.log(`Webhook set: ${WEBHOOK_URL}`);
  } else {
    console.log("Starting polling mode...");
    await bot.start({
      onStart: () => console.log("Bot started (polling)"),
    });
  }
}

async function startHealthServer() {
  const { createServer } = await import("http");

  const server = createServer((req, res) => {
    if (req.url === "/health") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ status: "ok", timestamp: new Date().toISOString() }));
      return;
    }

    if (req.url === `/${WEBHOOK_SECRET}` && req.method === "POST") {
      let body = "";
      req.on("data", (chunk) => (body += chunk));
      req.on("end", async () => {
        try {
          const update = JSON.parse(body);
          await bot.handleUpdate(update);
          res.writeHead(200);
          res.end("ok");
        } catch (err) {
          console.error("Webhook error:", err);
          res.writeHead(500);
          res.end("error");
        }
      });
      return;
    }

    res.writeHead(404);
    res.end("Not found");
  });

  server.listen(PORT, () => {
    console.log(`Health check: http://localhost:${PORT}/health`);
  });

  return server;
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
