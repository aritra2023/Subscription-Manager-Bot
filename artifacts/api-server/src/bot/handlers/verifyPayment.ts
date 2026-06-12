import TelegramBot from "node-telegram-bot-api";
import { db } from "@workspace/db";
import { usersTable, subscriptionsTable } from "@workspace/db";
import { eq, and } from "drizzle-orm";
import { MSG, PLANS, type PlanType } from "../messages.js";
import { fetchPaymentLinkStatus } from "../../services/razorpay.js";
import { generateChannelInviteLink, sendMessage } from "../../services/channel.js";
import { logger } from "../../lib/logger.js";

export async function handleVerifyPayment(
  bot: TelegramBot,
  query: TelegramBot.CallbackQuery
): Promise<void> {
  const telegramId = query.from.id.toString();
  const chatId = query.message?.chat.id;
  const messageId = query.message?.message_id;

  if (!chatId) return;

  // check_pay_test format
  const planType = query.data?.replace("check_pay_", "") as PlanType;
  if (!planType || !PLANS[planType]) return;

  try {
    await bot.editMessageText(
      `⏳ *Payment check ho raha hai...*\n\n_Razorpay se status le raha hoon_`,
      { chat_id: chatId, message_id: messageId, parse_mode: "Markdown" }
    );

    // User dhundho
    const users = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.telegramId, telegramId));

    if (users.length === 0) {
      await bot.editMessageText("❌ Pehle /start karo!", {
        chat_id: chatId, message_id: messageId, parse_mode: "Markdown"
      });
      return;
    }

    const user = users[0];

    // Pending subscription dhundho
    const pendingSubs = await db
      .select()
      .from(subscriptionsTable)
      .where(
        and(
          eq(subscriptionsTable.userId, user.id),
          eq(subscriptionsTable.status, "pending"),
          eq(subscriptionsTable.planType, planType)
        )
      );

    if (pendingSubs.length === 0) {
      await bot.editMessageText(
        `❌ *Koi pending payment nahi mili!*\n\nNaya link lene ke liye:\n/start`,
        { chat_id: chatId, message_id: messageId, parse_mode: "Markdown" }
      );
      return;
    }

    const pendingSub = pendingSubs[0];
    const paymentLinkId = pendingSub.razorpayPaymentId;

    if (!paymentLinkId) {
      await bot.editMessageText(MSG.error(), {
        chat_id: chatId, message_id: messageId, parse_mode: "Markdown"
      });
      return;
    }

    // Razorpay se status check karo
    const { paid, paymentId } = await fetchPaymentLinkStatus(paymentLinkId);

    if (!paid) {
      await bot.editMessageText(
        `⏳ *Payment abhi tak nahi aayi!*\n\nRazorpay pe complete karo phir dobara check karo 👇`,
        {
          chat_id: chatId,
          message_id: messageId,
          parse_mode: "Markdown",
          reply_markup: {
            inline_keyboard: [
              [{ text: "✅ Maine payment kar di", callback_data: `check_pay_${planType}` }],
              [{ text: "🔗 Naya link lo", callback_data: `pay_web_${planType}` }],
            ],
          },
        }
      );
      return;
    }

    // Payment ho gayi! Activate karo
    const plan = PLANS[planType];
    const now = new Date();
    const endDate = new Date(now.getTime() + plan.durationMs);
    const inviteLink = await generateChannelInviteLink();

    const endLabel =
      planType === "test"
        ? `${endDate.toLocaleTimeString("hi-IN")} (${plan.durationLabel} baad)`
        : endDate.toLocaleDateString("hi-IN");

    await db
      .update(subscriptionsTable)
      .set({
        status: "active",
        startDate: now,
        endDate,
        razorpayPaymentId: paymentId || paymentLinkId,
        channelInviteLink: inviteLink,
        isAutoRenew: plan.autopay,
        updatedAt: now,
      })
      .where(eq(subscriptionsTable.id, pendingSub.id));

    await bot.editMessageText(
      MSG.paymentSuccess(inviteLink, plan.name, endLabel),
      {
        chat_id: chatId,
        message_id: messageId,
        parse_mode: "Markdown",
      }
    );

    logger.info({ telegramId, planType, endDate }, "Payment verified manually, subscription activated");
  } catch (err) {
    logger.error({ err, telegramId }, "Error in verify payment handler");
    await bot.sendMessage(chatId, MSG.error(), { parse_mode: "Markdown" });
  }
}
