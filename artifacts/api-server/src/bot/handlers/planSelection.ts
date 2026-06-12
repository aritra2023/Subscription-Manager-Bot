import TelegramBot from "node-telegram-bot-api";
import { db } from "@workspace/db";
import { usersTable, subscriptionsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { MSG, PLANS, type PlanType } from "../messages.js";
import { createSubscription, createOneTimePaymentLink } from "../../services/razorpay.js";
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
    const keyboard: TelegramBot.InlineKeyboardMarkup = {
      inline_keyboard: [
        [{ text: "💳 Payment Karo", callback_data: `pay_web_${planType}` }],
        [{ text: "⬅️ Wapas Jaao", callback_data: "back_plans" }],
      ],
    };

    const autopayNote = plan.autopay
      ? "\n🔄 _Autopay enabled — cancel anytime_"
      : "\n1️⃣ _One-time payment, no autopay_";

    await bot.editMessageText(
      `✅ *${plan.name}* select kiya!\n\n💰 Amount: *${plan.priceLabel}*\n⏱ Duration: *${plan.durationLabel}*${autopayNote}\n\nPayment karne ke liye button dabao 👇`,
      {
        chat_id: chatId,
        message_id: messageId,
        parse_mode: "Markdown",
        reply_markup: keyboard,
      }
    );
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

  // pay_web_monthly → planType = monthly
  const parts = query.data?.split("_") || [];
  const planType = parts.slice(2).join("_") as PlanType;

  if (!planType || !PLANS[planType]) return;

  const plan = PLANS[planType];

  try {
    await bot.editMessageText(
      `⏳ *Payment link ban raha hai...*\n\n_${plan.name} ke liye link generate ho raha hai_`,
      {
        chat_id: chatId,
        message_id: messageId,
        parse_mode: "Markdown",
      }
    );

    const users = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.telegramId, telegramId));

    if (users.length === 0) {
      await bot.sendMessage(chatId, "❌ Pehle /start karo!", { parse_mode: "Markdown" });
      return;
    }

    const user = users[0];
    let paymentUrl: string;
    let dbRecord: Record<string, any>;

    if (!plan.autopay) {
      // Test / one-time plan → Payment Link
      const { paymentLinkId, shortUrl } = await createOneTimePaymentLink(planType, telegramId);
      paymentUrl = shortUrl;
      dbRecord = {
        userId: user.id,
        planType,
        status: "pending" as const,
        razorpayPaymentId: paymentLinkId,
      };
    } else {
      // Autopay plans → Subscription
      const { subscriptionId, shortUrl } = await createSubscription(planType, telegramId);
      paymentUrl = shortUrl;
      dbRecord = {
        userId: user.id,
        planType,
        status: "pending" as const,
        razorpaySubscriptionId: subscriptionId,
      };
    }

    await db.insert(subscriptionsTable).values(dbRecord as any);

    await bot.editMessageText(
      MSG.paymentLink(paymentUrl, plan.name, plan.priceLabel),
      {
        chat_id: chatId,
        message_id: messageId,
        parse_mode: "Markdown",
        reply_markup: {
          inline_keyboard: [
            [{ text: "💳 Payment Karo", url: paymentUrl }],
            [{ text: "✅ Maine payment kar di", callback_data: `check_pay_${planType}` }],
            [{ text: "⬅️ Wapas Plans Pe", callback_data: "plan_" + planType }],
          ],
        },
      }
    );

    logger.info({ telegramId, planType }, "Payment link sent to user");
  } catch (err) {
    logger.error({ err, telegramId, planType }, "Error creating payment");
    await bot.sendMessage(chatId, MSG.error(), { parse_mode: "Markdown" });
  }
}
