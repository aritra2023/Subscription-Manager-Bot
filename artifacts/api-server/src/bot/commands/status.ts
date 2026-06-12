import TelegramBot from "node-telegram-bot-api";
import { db } from "@workspace/db";
import { usersTable, subscriptionsTable } from "@workspace/db";
import { eq, and } from "drizzle-orm";
import { MSG } from "../messages.js";
import { logger } from "../../lib/logger.js";

export async function handleStatus(bot: TelegramBot, msg: TelegramBot.Message): Promise<void> {
  const telegramId = msg.from?.id.toString();
  const chatId = msg.chat.id;

  if (!telegramId) return;

  try {
    const users = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.telegramId, telegramId));

    if (users.length === 0) {
      await bot.sendMessage(chatId, MSG.noSubscription(), { parse_mode: "Markdown" });
      return;
    }

    const user = users[0];

    const subs = await db
      .select()
      .from(subscriptionsTable)
      .where(
        and(
          eq(subscriptionsTable.userId, user.id),
          eq(subscriptionsTable.status, "active")
        )
      );

    if (subs.length === 0) {
      await bot.sendMessage(chatId, MSG.noSubscription(), { parse_mode: "Markdown" });
      return;
    }

    const sub = subs[0];
    await bot.sendMessage(chatId, MSG.status(sub), {
      parse_mode: "Markdown",
      reply_markup: {
        inline_keyboard: [
          [{ text: "🔄 Plan Renew Karo", callback_data: `plan_${sub.planType}` }],
        ],
      },
    });
  } catch (err) {
    logger.error({ err, telegramId }, "Error in /status handler");
    await bot.sendMessage(chatId, MSG.error());
  }
}
