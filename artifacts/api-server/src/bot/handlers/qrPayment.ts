import TelegramBot from "node-telegram-bot-api";
import { db } from "@workspace/db";
import { usersTable, subscriptionsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { MSG, PLANS, type PlanType } from "../messages.js";
import { createRazorpayQrCode } from "../../services/razorpay.js";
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
      `⏳ *Generating UPI QR Code...*\n\n_Creating QR for ${plan.name}_`,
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

    // Razorpay UPI QR create karo (real UPI — browser nahi khulega)
    const { qrCodeId, imageUrl } = await createRazorpayQrCode(planType, telegramId);

    // DB mein pending record daalo, qrCodeId = razorpayPaymentId field mein
    await db.insert(subscriptionsTable).values({
      userId: user.id,
      planType,
      status: "pending",
      razorpayPaymentId: qrCodeId, // qr_ se start hoga, alag se identify hoga
    } as any);

    // Loading message delete karo
    await bot.deleteMessage(chatId, messageId!).catch(() => {});

    // Razorpay ka actual QR image URL se photo send karo
    await bot.sendPhoto(
      chatId,
      imageUrl,
      {
        caption:
          `📷 *UPI QR Code — ${plan.name}*\n\n` +
          `💰 Amount: *${plan.priceLabel}*\n` +
          `⏱ Duration: *${plan.durationLabel}*\n\n` +
          `📱 *GPay, PhonePe, Paytm* ya kisi bhi UPI app se scan karo.\n` +
          `Payment hone ke baad *✅ I Have Paid* tap karo.\n\n` +
          `⚠️ QR 30 minutes mein expire ho jaayega.`,
        parse_mode: "Markdown",
        reply_markup: {
          inline_keyboard: [
            [{ text: "✅ I Have Paid", callback_data: `check_pay_${planType}` }],
            [{ text: "⬅️ Back to Plans", callback_data: "back_plans" }],
          ],
        },
      }
    );

    logger.info({ telegramId, planType, qrCodeId }, "UPI QR code sent to user");
  } catch (err) {
    logger.error({ err, telegramId, planType }, "Error generating UPI QR code");
    await bot.sendMessage(chatId, MSG.error(), { parse_mode: "Markdown" });
  }
}
