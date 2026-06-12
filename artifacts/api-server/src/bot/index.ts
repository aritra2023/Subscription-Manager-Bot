import TelegramBot from "node-telegram-bot-api";
import { logger } from "../lib/logger.js";
import { handleStart } from "./commands/start.js";
import { handleStatus } from "./commands/status.js";
import { handlePlanSelection, handlePaymentOption } from "./handlers/planSelection.js";

let bot: TelegramBot | null = null;

export function getBot(): TelegramBot {
  if (!bot) {
    if (!process.env.TELEGRAM_BOT_TOKEN) {
      throw new Error("TELEGRAM_BOT_TOKEN is required");
    }
    bot = new TelegramBot(process.env.TELEGRAM_BOT_TOKEN, { polling: false });
  }
  return bot;
}

export async function setupBotWebhook(webhookUrl: string): Promise<void> {
  const b = getBot();
  await b.setWebHook(webhookUrl);
  logger.info({ webhookUrl }, "Telegram webhook set");
}

export async function processUpdate(update: TelegramBot.Update): Promise<void> {
  const b = getBot();

  try {
    // Text messages / commands
    if (update.message) {
      const msg = update.message;
      const text = msg.text || "";
      const chatId = msg.chat.id.toString();
      const telegramId = msg.from?.id.toString() || chatId;

      if (text.startsWith("/start")) {
        await handleStart(b, msg);
      } else if (text.startsWith("/status")) {
        await handleStatus(b, msg);
      }
    }

    // Callback query (inline keyboard buttons)
    if (update.callback_query) {
      const query = update.callback_query;
      const data = query.data || "";

      if (data.startsWith("plan_")) {
        await handlePlanSelection(b, query);
      } else if (data.startsWith("pay_")) {
        await handlePaymentOption(b, query);
      }

      // Acknowledge the callback
      await b.answerCallbackQuery(query.id).catch(() => {});
    }
  } catch (err) {
    logger.error({ err }, "Error processing Telegram update");
  }
}
