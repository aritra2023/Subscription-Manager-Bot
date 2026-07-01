import TelegramBot from "node-telegram-bot-api";
import QRCode from "qrcode";
import { db } from "@workspace/db";
import { usersTable, subscriptionsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { MSG, PLANS, type PlanType } from "../messages.js";
import { createOneTimePaymentLink } from "../../services/razorpay.js";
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
    await bot.editMessageText(
      `⏳ *Generating QR Code...*\n\n_Creating for ${plan.name}_`,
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

    // Payment link create karo — QR isi ka banega
    const { paymentLinkId, shortUrl } = await createOneTimePaymentLink(planType, telegramId);

    await db.insert(subscriptionsTable).values({
      userId: user.id,
      planType,
      status: "pending",
      razorpayPaymentId: paymentLinkId,
    } as any);

    // Clean black & white QR — sirf QR code, koi branding nahi
    const qrBuffer = await QRCode.toBuffer(shortUrl, {
      type: "png",
      width: 400,
      margin: 2,
      color: { dark: "#000000", light: "#FFFFFF" },
      errorCorrectionLevel: "M",
    });

    await bot.deleteMessage(chatId, messageId!).catch(() => {});

    await bot.sendPhoto(
      chatId,
      qrBuffer,
      {
        caption:
          `📷 *QR Code — ${plan.name}*\n\n` +
          `💰 *${plan.priceLabel}* · ⏱ ${plan.durationLabel}\n\n` +
          `Scan karo aur pay karo. Phir tap karo 👇`,
        parse_mode: "Markdown",
        reply_markup: {
          inline_keyboard: [
            [{ text: "✅ I Have Paid", callback_data: `check_pay_${planType}` }],
            [{ text: "⬅️ Back to Plans", callback_data: "back_plans" }],
          ],
        },
      },
      { filename: "qr.png", contentType: "image/png" }
    );

    logger.info({ telegramId, planType, paymentLinkId }, "QR code sent");
  } catch (err) {
    logger.error({ err, telegramId, planType }, "Error generating QR");
    await bot.sendMessage(chatId, MSG.error(), { parse_mode: "Markdown" });
  }
}
