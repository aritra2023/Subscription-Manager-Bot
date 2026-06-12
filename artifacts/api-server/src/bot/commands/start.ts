import TelegramBot from "node-telegram-bot-api";
import { db } from "@workspace/db";
import { usersTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { MSG, PLANS } from "../messages.js";
import { logger } from "../../lib/logger.js";

export async function handleStart(bot: TelegramBot, msg: TelegramBot.Message): Promise<void> {
  const telegramId = msg.from?.id.toString();
  const firstName = msg.from?.first_name || "dost";
  const chatId = msg.chat.id;

  if (!telegramId) return;

  try {
    // Upsert user
    const existingUsers = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.telegramId, telegramId));

    if (existingUsers.length === 0) {
      await db.insert(usersTable).values({
        telegramId,
        telegramUsername: msg.from?.username,
        firstName: msg.from?.first_name,
        lastName: msg.from?.last_name,
      });
    }

    // Plan selection keyboard — test plan top pe
    const keyboard: TelegramBot.InlineKeyboardMarkup = {
      inline_keyboard: [
        [{ text: `${PLANS.test.name} — ${PLANS.test.priceLabel} (${PLANS.test.durationLabel})`, callback_data: "plan_test" }],
        [{ text: `${PLANS.trial.name} — ${PLANS.trial.priceLabel}`, callback_data: "plan_trial" }],
        [{ text: `${PLANS.monthly.name} — ${PLANS.monthly.priceLabel}`, callback_data: "plan_monthly" }],
        [{ text: `${PLANS.quarterly.name} — ${PLANS.quarterly.priceLabel}`, callback_data: "plan_quarterly" }],
        [{ text: `${PLANS.yearly.name} — ${PLANS.yearly.priceLabel}`, callback_data: "plan_yearly" }],
      ],
    };

    await bot.sendMessage(chatId, MSG.welcome(firstName), {
      parse_mode: "Markdown",
      reply_markup: keyboard,
    });
  } catch (err) {
    logger.error({ err, telegramId }, "Error in /start handler");
    await bot.sendMessage(chatId, MSG.error());
  }
}
