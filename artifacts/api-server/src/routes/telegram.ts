import { Router } from "express";
import type { Request, Response } from "express";
import { processUpdate, setupBotWebhook } from "../bot/index.js";
import { logger } from "../lib/logger.js";

const router = Router();

// Telegram webhook - yahan se saare updates aayenge
router.post("/telegram/webhook", async (req: Request, res: Response) => {
  try {
    const update = req.body;
    res.status(200).json({ ok: true });
    // Process async - Telegram ko quick response chahiye
    setImmediate(() => processUpdate(update).catch((err) => {
      logger.error({ err }, "Async update processing error");
    }));
  } catch (err) {
    logger.error({ err }, "Telegram webhook error");
    res.status(500).json({ ok: false });
  }
});

// Webhook set karne ka route (setup ke liye ek baar call karo)
router.get("/telegram/setup-webhook", async (req: Request, res: Response) => {
  try {
    const host = req.headers.host || process.env.REPLIT_DEV_DOMAIN;
    const protocol = host?.includes("replit") ? "https" : "http";
    const webhookUrl = `${protocol}://${host}/api/telegram/webhook`;
    await setupBotWebhook(webhookUrl);
    res.json({ ok: true, webhookUrl });
  } catch (err) {
    logger.error({ err }, "Webhook setup error");
    res.status(500).json({ ok: false, error: String(err) });
  }
});

export default router;
