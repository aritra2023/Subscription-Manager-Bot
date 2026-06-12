import TelegramBot from "node-telegram-bot-api";
import { db } from "@workspace/db";
import { usersTable, subscriptionsTable } from "@workspace/db";
import { eq, and } from "drizzle-orm";
import { MSG, PLANS, type PlanType } from "../messages.js";
import { createSubscription } from "../../services/razorpay.js";
import { logger } from "../../lib/logger.js";

export async function handlePlanSelection(
  bot: TelegramBot,
  query: TelegramBot.CallbackQuery
): Promise<void> {
  const telegramId = query.from.id.toString();
  const chatId = query.message?.chat.id;
  const messageId = query.message?.message_id;
  const planType = query.data?.replace("plan_", "") as PlanType;

  if (!chatId || !planType || !PLANS[planType]) return;

  const plan = PLANS[planType];

  try {
    // Edit message to show payment options
    const keyboard: TelegramBot.InlineKeyboardMarkup = {
      inline_keyboard: [
        [{ text: "💳 Web pe Payment Karo", callback_data: `pay_web_${planType}` }],
        [{ text: "⬅️ Wapas Jaao", callback_data: "back_plans" }],
      ],
    };

    await bot.editMessageText(MSG.paymentOptions(plan.name), {
      chat_id: chatId,
      message_id: messageId,
      parse_mode: "Markdown",
      reply_markup: keyboard,
    });
  } catch (err) {
    logger.error({ err, telegramId, planType }, "Error in plan selection handler");
  }
}

export async function handlePaymentOption(
  bot: TelegramBot,
  query: TelegramBot.CallbackQuery
): Promise<void> {
  const telegramId = query.from.id.toString();
  const chatId = query.message?.chat.id;
  const messageId = query.message?.message_id;

  if (!chatId) return;

  // pay_web_monthly format
  const parts = query.data?.split("_") || [];
  const planType = parts.slice(2).join("_") as PlanType;

  if (!planType || !PLANS[planType]) return;

  const plan = PLANS[planType];

  try {
    // Loading message
    await bot.editMessageText(
      `⏳ *Payment link ban raha hai...*\n\n_${plan.name} ke liye link generate ho raha hai_`,
      {
        chat_id: chatId,
        message_id: messageId,
        parse_mode: "Markdown",
      }
    );

    // Get/create user
    const users = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.telegramId, telegramId));

    if (users.length === 0) {
      await bot.sendMessage(chatId, "❌ Pehle /start karo!", { parse_mode: "Markdown" });
      return;
    }

    const user = users[0];

    // Razorpay subscription create karo
    const { subscriptionId, shortUrl } = await createSubscription(planType, telegramId);

    // DB mein save karo (pending state)
    await db.insert(subscriptionsTable).values({
      userId: user.id,
      planType,
      status: "pending",
      razorpaySubscriptionId: subscriptionId,
    });

    // Payment link bhejo
    await bot.editMessageText(
      MSG.paymentLink(shortUrl, plan.name, plan.priceLabel),
      {
        chat_id: chatId,
        message_id: messageId,
        parse_mode: "Markdown",
        reply_markup: {
          inline_keyboard: [
            [{ text: "💳 Payment Karo", url: shortUrl }],
            [{ text: "⬅️ Wapas Plans Pe", callback_data: "plan_" + planType }],
          ],
        },
      }
    );

    logger.info({ telegramId, planType, subscriptionId }, "Payment link sent to user");
  } catch (err) {
    logger.error({ err, telegramId, planType }, "Error creating payment");
    await bot.sendMessage(chatId, MSG.error(), { parse_mode: "Markdown" });
  }
}
