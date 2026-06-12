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
    const autopayNote = plan.autopay
      ? "\n🔄 _Autopay enabled — cancel anytime_"
      : "\n1️⃣ _One-time payment, no autopay_";

    await bot.editMessageText(
      `✅ *${plan.name}* selected!\n\n💰 Amount: *${plan.priceLabel}*\n⏱ Duration: *${plan.durationLabel}*${autopayNote}\n\nClick below to proceed with payment:`,
      {
        chat_id: chatId,
        message_id: messageId,
        parse_mode: "Markdown",
        reply_markup: {
          inline_keyboard: [
            [{ text: "💳 Pay via Link", callback_data: `pay_web_${planType}` }],
            [{ text: "📷 Pay via QR Code", callback_data: `qr_pay_${planType}` }],
            [{ text: "⬅️ Back to Plans", callback_data: "back_plans" }],
          ],
        },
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

  const parts = query.data?.split("_") || [];
  const planType = parts.slice(2).join("_") as PlanType;

  if (!planType || !PLANS[planType]) return;

  const plan = PLANS[planType];

  try {
    await bot.editMessageText(
      `⏳ *Generating payment link...*\n\n_Creating link for ${plan.name}_`,
      { chat_id: chatId, message_id: messageId, parse_mode: "Markdown" }
    );

    const users = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.telegramId, telegramId));

    if (users.length === 0) {
      await bot.sendMessage(chatId, "❌ Please start with /start first!", { parse_mode: "Markdown" });
      return;
    }

    const user = users[0];
    let paymentUrl: string;
    let dbRecord: Record<string, any>;

    if (!plan.autopay) {
      const { paymentLinkId, shortUrl } = await createOneTimePaymentLink(planType, telegramId);
      paymentUrl = shortUrl;
      dbRecord = { userId: user.id, planType, status: "pending" as const, razorpayPaymentId: paymentLinkId };
    } else {
      const { subscriptionId, shortUrl } = await createSubscription(planType, telegramId);
      paymentUrl = shortUrl;
      dbRecord = { userId: user.id, planType, status: "pending" as const, razorpaySubscriptionId: subscriptionId };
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
            [{ text: "💳 Pay Now", url: paymentUrl }],
            [{ text: "✅ I Have Paid", callback_data: `check_pay_${planType}` }],
            [{ text: "⬅️ Back to Plans", callback_data: "plan_" + planType }],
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
