import TelegramBot from "node-telegram-bot-api";
import QRCode from "qrcode";
import { db } from "@workspace/db";
import { usersTable, subscriptionsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { MSG, PLANS, type PlanType } from "../messages.js";
import { createSubscription, createOneTimePaymentLink } from "../../services/razorpay.js";
import { logger } from "../../lib/logger.js";

export async function handleQrPayment(
  bot: TelegramBot,
  query: TelegramBot.CallbackQuery
): Promise<void> {
  const telegramId = query.from.id.toString();
  const chatId = query.message?.chat.id;
  const messageId = query.message?.message_id;

  if (!chatId) return;

  const planType = query.data?.replace("qr_pay_", "") as PlanType;
  if (!planType || !PLANS[planType]) return;

  const plan = PLANS[planType];

  try {
    // Show loading
    await bot.editMessageText(
      `⏳ *Generating QR Code...*\n\n_Creating payment QR for ${plan.name}_`,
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

    // Generate QR code as PNG buffer
    const qrBuffer = await QRCode.toBuffer(paymentUrl, {
      type: "png",
      width: 512,
      margin: 2,
      color: { dark: "#000000", light: "#FFFFFF" },
    });

    // Delete loading message
    await bot.deleteMessage(chatId, messageId!).catch(() => {});

    // Send QR as photo
    await bot.sendPhoto(
      chatId,
      qrBuffer,
      {
        caption:
          `📷 *Scan to Pay — ${plan.name}*\n\n` +
          `💰 Amount: *${plan.priceLabel}*\n` +
          `⏱ Duration: *${plan.durationLabel}*\n\n` +
          `Scan this QR with any UPI or payment app.\n` +
          `After paying, tap *✅ I Have Paid* below.`,
        parse_mode: "Markdown",
        reply_markup: {
          inline_keyboard: [
            [{ text: "✅ I Have Paid", callback_data: `check_pay_${planType}` }],
            [{ text: "💳 Pay via Link Instead", url: paymentUrl }],
            [{ text: "⬅️ Back to Plans", callback_data: "back_plans" }],
          ],
        },
      },
      { filename: "payment_qr.png", contentType: "image/png" }
    );

    logger.info({ telegramId, planType }, "QR code sent to user");
  } catch (err) {
    logger.error({ err, telegramId, planType }, "Error generating QR code");
    await bot.sendMessage(chatId, MSG.error(), { parse_mode: "Markdown" });
  }
}
