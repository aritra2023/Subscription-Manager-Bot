import express, { type Express } from "express";
import cors from "cors";
import pinoHttp from "pino-http";
import router from "./routes/index.js";
import { logger } from "./lib/logger.js";
import { startScheduler } from "./services/scheduler.js";
import { setupBotWebhook } from "./bot/index.js";

const app: Express = express();

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);
app.use(cors());

// Razorpay webhook ke liye raw body chahiye signature verify karne ke liye
app.use("/api/razorpay/webhook", express.raw({ type: "application/json" }));
app.use((req, res, next) => {
  if (req.body && Buffer.isBuffer(req.body)) {
    try {
      req.body = JSON.parse(req.body.toString());
    } catch {
      // ignore parse error
    }
  }
  next();
});

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use("/api", router);

// Scheduler start karo (subscription expiry check)
startScheduler();

// Auto-setup webhook if REPLIT_DEV_DOMAIN is available
const devDomain = process.env.REPLIT_DEV_DOMAIN;
if (devDomain) {
  const webhookUrl = `https://${devDomain}/api/telegram/webhook`;
  setupBotWebhook(webhookUrl)
    .then(() => logger.info({ webhookUrl }, "Telegram webhook auto-configured"))
    .catch((err) => logger.warn({ err }, "Webhook auto-setup failed (set manually via /api/telegram/setup-webhook)"));
}

export default app;
