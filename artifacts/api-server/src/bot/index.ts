import TelegramBot from "node-telegram-bot-api";
import { logger } from "../lib/logger.js";
import { handleStart } from "./commands/start.js";
import { handleStatus } from "./commands/status.js";
import { handlePlanSelection, handlePaymentOption } from "./handlers/planSelection.js";
import { handleVerifyPayment } from "./handlers/verifyPayment.js";
import { handleQrPayment } from "./handlers/qrPayment.js";
import { MSG, PLANS } from "./messages.js";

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
    if (update.message) {
      const msg = update.message;
      const text = msg.text || "";

      if (text.startsWith("/start")) {
        await handleStart(b, msg);
      } else if (text.startsWith("/status")) {
        await handleStatus(b, msg);
      }
    }

    if (update.callback_query) {
      const query = update.callback_query;
      const data = query.data || "";

      if (data === "back_plans") {
        const chatId = query.message?.chat.id;
        const messageId = query.message?.message_id;
        const firstName = query.from.first_name || "there";

        if (chatId && messageId) {
          const keyboard: TelegramBot.InlineKeyboardMarkup = {
            inline_keyboard: [
              [{ text: `🧪 ${PLANS.test.name} — ${PLANS.test.priceLabel} (${PLANS.test.durationLabel})`, callback_data: "plan_test" }],
              [{ text: `🆓 ${PLANS.trial.name} — ${PLANS.trial.priceLabel}`, callback_data: "plan_trial" }],
              [{ text: `📅 ${PLANS.monthly.name} — ${PLANS.monthly.priceLabel}`, callback_data: "plan_monthly" }],
              [{ text: `📦 ${PLANS.quarterly.name} — ${PLANS.quarterly.priceLabel}`, callback_data: "plan_quarterly" }],
              [{ text: `👑 ${PLANS.yearly.name} — ${PLANS.yearly.priceLabel}`, callback_data: "plan_yearly" }],
            ],
          };
          await b.editMessageText(MSG.welcome(firstName), {
            chat_id: chatId,
            message_id: messageId,
            parse_mode: "Markdown",
            reply_markup: keyboard,
          });
        }
      } else if (data.startsWith("check_pay_")) {
        await handleVerifyPayment(b, query);
      } else if (data.startsWith("qr_pay_")) {
        await handleQrPayment(b, query);
      } else if (data.startsWith("plan_")) {
        await handlePlanSelection(b, query);
      } else if (data.startsWith("pay_")) {
        await handlePaymentOption(b, query);
      }

      await b.answerCallbackQuery(query.id).catch(() => {});
    }
  } catch (err) {
    logger.error({ err }, "Error processing Telegram update");
  }
}
