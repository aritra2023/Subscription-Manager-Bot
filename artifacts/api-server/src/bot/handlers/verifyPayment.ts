import TelegramBot from "node-telegram-bot-api";
import { db } from "@workspace/db";
import { usersTable, subscriptionsTable } from "@workspace/db";
import { eq, and } from "drizzle-orm";
import { MSG, PLANS, type PlanType } from "../messages.js";
import { fetchPaymentLinkStatus, fetchSubscriptionStatus, fetchQrCodePayments } from "../../services/razorpay.js";
import { generateChannelInviteLink } from "../../services/channel.js";
import { logger } from "../../lib/logger.js";

// Photo message pe editMessageText kaam nahi karta — yeh helper dono handle karta hai
async function editOrReply(
  bot: TelegramBot,
  query: TelegramBot.CallbackQuery,
  text: string,
  options: TelegramBot.EditMessageTextOptions = {}
): Promise<void> {
  const chatId = query.message?.chat.id!;
  const messageId = query.message?.message_id!;
  const isPhoto = !!(query.message?.photo || query.message?.document);

  if (isPhoto) {
    // Photo message — caption edit karo ya naya message bhejo
    try {
      await bot.editMessageCaption(text, {
        chat_id: chatId,
        message_id: messageId,
        parse_mode: "Markdown",
        reply_markup: options.reply_markup as any,
      });
    } catch {
      await bot.sendMessage(chatId, text, {
        parse_mode: "Markdown",
        reply_markup: options.reply_markup as any,
      });
    }
  } else {
    await bot.editMessageText(text, {
      chat_id: chatId,
      message_id: messageId,
      ...options,
    });
  }
}

export async function handleVerifyPayment(
  bot: TelegramBot,
  query: TelegramBot.CallbackQuery
): Promise<void> {
  const telegramId = query.from.id.toString();
  const chatId = query.message?.chat.id;

  if (!chatId) return;

  const planType = query.data?.replace("check_pay_", "") as PlanType;
  if (!planType || !PLANS[planType]) return;

  const plan = PLANS[planType];

  try {
    await editOrReply(bot, query, `⏳ *Checking payment status...*\n\n_Verifying with Razorpay_`);

    const users = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.telegramId, telegramId));

    if (users.length === 0) {
      await bot.sendMessage(chatId, "❌ Please start with /start first!", { parse_mode: "Markdown" });
      return;
    }

    const user = users[0];

    const pendingSubs = await db
      .select()
      .from(subscriptionsTable)
      .where(
        and(
          eq(subscriptionsTable.userId, user.id),
          eq(subscriptionsTable.status, "pending"),
          eq(subscriptionsTable.planType, planType)
        )
      )
      .orderBy(subscriptionsTable.id);

    if (pendingSubs.length === 0) {
      await bot.sendMessage(chatId, `❌ *No pending payment found!*\n\nGet a new link: /start`, { parse_mode: "Markdown" });
      return;
    }

    const pendingSub = pendingSubs[pendingSubs.length - 1];
    let paid = false;
    let paymentId: string | null = null;

    if (pendingSub.razorpayPaymentId?.startsWith("qr_")) {
      // UPI QR code payment
      const result = await fetchQrCodePayments(pendingSub.razorpayPaymentId!);
      paid = result.paid;
      paymentId = result.paymentId;
    } else if (!plan.autopay) {
      // One-time payment link
      const result = await fetchPaymentLinkStatus(pendingSub.razorpayPaymentId!);
      paid = result.paid;
      paymentId = result.paymentId;
    } else {
      // Subscription plan (autopay)
      const result = await fetchSubscriptionStatus(pendingSub.razorpaySubscriptionId!);
      paid = result.active;
    }

    if (!paid) {
      await bot.sendMessage(
        chatId,
        `⏳ *Payment not received yet!*\n\nComplete the payment and tap the button again.`,
        {
          parse_mode: "Markdown",
          reply_markup: {
            inline_keyboard: [
              [{ text: "✅ I Have Paid", callback_data: `check_pay_${planType}` }],
              [{ text: "🔗 Get New Link", callback_data: `pay_web_${planType}` }],
            ],
          },
        }
      );
      return;
    }

    // Payment confirmed — activate subscription
    const now = new Date();
    const endDate = new Date(now.getTime() + plan.durationMs);
    const inviteLink = await generateChannelInviteLink();

    const istOptions = { timeZone: "Asia/Kolkata" };
    const endLabel =
      planType === "test"
        ? `${endDate.toLocaleTimeString("en-IN", istOptions)} (${plan.durationLabel} from now)`
        : endDate.toLocaleDateString("en-IN", istOptions);

    await db
      .update(subscriptionsTable)
      .set({
        status: "active",
        startDate: now,
        endDate,
        razorpayPaymentId: paymentId || pendingSub.razorpayPaymentId,
        channelInviteLink: inviteLink,
        isAutoRenew: plan.autopay,
        updatedAt: now,
      })
      .where(eq(subscriptionsTable.id, pendingSub.id));

    await bot.sendMessage(chatId, MSG.paymentSuccess(inviteLink, plan.name, endLabel), {
      parse_mode: "Markdown",
    });

    logger.info({ telegramId, planType, endDate }, "Payment verified, subscription activated");
  } catch (err) {
    logger.error({ err, telegramId }, "Error in verify payment handler");
    await bot.sendMessage(chatId, MSG.error(), { parse_mode: "Markdown" });
  }
}
