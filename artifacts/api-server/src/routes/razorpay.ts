import { Router } from "express";
import type { Request, Response } from "express";
import crypto from "crypto";
import { db } from "@workspace/db";
import { subscriptionsTable, usersTable } from "@workspace/db";
import { eq, and } from "drizzle-orm";
import { generateChannelInviteLink, sendMessage } from "../services/channel.js";
import { MSG, PLANS, type PlanType } from "../bot/messages.js";
import { logger } from "../lib/logger.js";

const router = Router();

router.post("/razorpay/webhook", async (req: Request, res: Response) => {
  const signature = req.headers["x-razorpay-signature"] as string;
  const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET!;

  const rawBody = JSON.stringify(req.body);
  const expectedSig = crypto
    .createHmac("sha256", webhookSecret)
    .update(rawBody)
    .digest("hex");

  if (expectedSig !== signature) {
    logger.warn("Invalid Razorpay webhook signature");
    res.status(400).json({ ok: false, error: "Invalid signature" });
    return;
  }

  const event = req.body.event as string;
  const payload = req.body.payload;

  logger.info({ event }, "Razorpay webhook received");

  try {
    if (event === "subscription.activated" || event === "payment.captured") {
      await handleSubscriptionPayment(payload);
    } else if (event === "payment_link.paid") {
      await handlePaymentLinkPaid(payload);
    } else if (event === "qr_code.credited") {
      // UPI QR code payment completed
      await handleQrCodeCredited(payload);
    } else if (event === "subscription.cancelled" || event === "subscription.expired") {
      await handleSubscriptionEnd(payload);
    } else if (event === "subscription.halted") {
      await handlePaymentFailed(payload);
    }

    res.status(200).json({ ok: true });
  } catch (err) {
    logger.error({ err, event }, "Razorpay webhook processing error");
    res.status(500).json({ ok: false });
  }
});

// Subscription-based payment (trial/monthly/quarterly/yearly)
async function handleSubscriptionPayment(payload: any): Promise<void> {
  const subscriptionData =
    payload?.subscription?.entity || payload?.payment?.entity;

  if (!subscriptionData) return;

  const razorpaySubId =
    payload?.subscription?.entity?.id ||
    subscriptionData.subscription_id ||
    subscriptionData.id;

  const razorpayPaymentId = payload?.payment?.entity?.id || subscriptionData.id;

  const subs = await db
    .select({ sub: subscriptionsTable, user: usersTable })
    .from(subscriptionsTable)
    .innerJoin(usersTable, eq(subscriptionsTable.userId, usersTable.id))
    .where(eq(subscriptionsTable.razorpaySubscriptionId, razorpaySubId));

  if (subs.length === 0) {
    const notes = subscriptionData.notes || {};
    const telegramId = notes.telegram_id;
    const planType = notes.plan_type as PlanType;
    if (!telegramId || !planType) {
      logger.warn({ razorpaySubId }, "No matching subscription found in DB");
      return;
    }
    await activateByTelegramId(telegramId, planType, razorpaySubId, razorpayPaymentId, "subscription");
    return;
  }

  const { sub, user } = subs[0];
  await activateSubscription(sub.id, sub.planType as PlanType, razorpayPaymentId, user.telegramId);
}

// Payment link paid (test / one-time plans)
async function handlePaymentLinkPaid(payload: any): Promise<void> {
  const paymentLink = payload?.payment_link?.entity;
  const payment = payload?.payment?.entity;

  if (!paymentLink) return;

  const notes = paymentLink.notes || {};
  const telegramId = notes.telegram_id as string;
  const planType = notes.plan_type as PlanType;
  const paymentLinkId = paymentLink.id as string;
  const razorpayPaymentId = payment?.id || paymentLinkId;

  if (!telegramId || !planType) {
    logger.warn({ paymentLinkId }, "payment_link.paid: missing telegram_id or plan_type in notes");
    return;
  }

  logger.info({ telegramId, planType, paymentLinkId }, "Payment link paid");

  // DB mein pending record dhundho (payment link ID se match karo)
  const users = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.telegramId, telegramId));

  if (users.length === 0) return;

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
    );

  if (pendingSubs.length > 0) {
    await activateSubscription(pendingSubs[0].id, planType, razorpayPaymentId, telegramId);
  } else {
    await activateByTelegramId(telegramId, planType, paymentLinkId, razorpayPaymentId, "payment_link");
  }
}

async function activateSubscription(
  subId: number,
  planType: PlanType,
  razorpayPaymentId: string,
  telegramId: string
): Promise<void> {
  const plan = PLANS[planType];
  const now = new Date();
  const endDate = new Date(now.getTime() + plan.durationMs);
  const inviteLink = await generateChannelInviteLink();

  const endLabel =
    planType === "test"
      ? `${endDate.toLocaleTimeString("hi-IN")} (3 minute baad)`
      : endDate.toLocaleDateString("hi-IN");

  await db
    .update(subscriptionsTable)
    .set({
      status: "active",
      startDate: now,
      endDate,
      razorpayPaymentId,
      channelInviteLink: inviteLink,
      isAutoRenew: plan.autopay,
      updatedAt: now,
    })
    .where(eq(subscriptionsTable.id, subId));

  await sendMessage(telegramId, MSG.paymentSuccess(inviteLink, plan.name, endLabel));
  logger.info({ telegramId, planType, endDate }, "Subscription activated");
}

async function activateByTelegramId(
  telegramId: string,
  planType: PlanType,
  razorpaySubId: string,
  razorpayPaymentId: string,
  source: string
): Promise<void> {
  const users = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.telegramId, telegramId));

  if (users.length === 0) return;

  const user = users[0];
  const plan = PLANS[planType];
  const now = new Date();
  const endDate = new Date(now.getTime() + plan.durationMs);
  const inviteLink = await generateChannelInviteLink();

  const endLabel =
    planType === "test"
      ? `${endDate.toLocaleTimeString("hi-IN")} (3 minute baad)`
      : endDate.toLocaleDateString("hi-IN");

  const pendingSubs = await db
    .select()
    .from(subscriptionsTable)
    .where(
      and(
        eq(subscriptionsTable.userId, user.id),
        eq(subscriptionsTable.status, "pending")
      )
    );

  if (pendingSubs.length > 0) {
    await db
      .update(subscriptionsTable)
      .set({
        status: "active",
        startDate: now,
        endDate,
        razorpaySubscriptionId: source === "subscription" ? razorpaySubId : null,
        razorpayPaymentId,
        channelInviteLink: inviteLink,
        isAutoRenew: plan.autopay,
        updatedAt: now,
      })
      .where(eq(subscriptionsTable.id, pendingSubs[0].id));
  } else {
    await db.insert(subscriptionsTable).values({
      userId: user.id,
      planType,
      status: "active",
      razorpaySubscriptionId: source === "subscription" ? razorpaySubId : null,
      razorpayPaymentId,
      startDate: now,
      endDate,
      channelInviteLink: inviteLink,
      isAutoRenew: plan.autopay,
    });
  }

  await sendMessage(telegramId, MSG.paymentSuccess(inviteLink, plan.name, endLabel));
}

// UPI QR Code payment credited (webhook automatic activation)
async function handleQrCodeCredited(payload: any): Promise<void> {
  const qrEntity = payload?.qr_code?.entity;
  const paymentEntity = payload?.payment?.entity;

  if (!qrEntity) return;

  const qrCodeId = qrEntity.id as string;
  const razorpayPaymentId = paymentEntity?.id || null;
  const notes = qrEntity.notes || {};
  const telegramId = notes.telegram_id as string;
  const planType = notes.plan_type as PlanType;

  if (!telegramId || !planType) {
    logger.warn({ qrCodeId }, "qr_code.credited: missing notes");
    return;
  }

  logger.info({ telegramId, planType, qrCodeId }, "QR code payment received via webhook");

  const users = await db.select().from(usersTable).where(eq(usersTable.telegramId, telegramId));
  if (users.length === 0) return;

  const user = users[0];
  const pendingSubs = await db
    .select()
    .from(subscriptionsTable)
    .where(and(eq(subscriptionsTable.userId, user.id), eq(subscriptionsTable.status, "pending")));

  if (pendingSubs.length > 0) {
    await activateSubscription(pendingSubs[0].id, planType, razorpayPaymentId, telegramId);
  } else {
    await activateByTelegramId(telegramId, planType, qrCodeId, razorpayPaymentId, "qr_code");
  }
}

async function handleSubscriptionEnd(payload: any): Promise<void> {
  const subEntity = payload?.subscription?.entity;
  if (!subEntity) return;

  const subs = await db
    .select({ sub: subscriptionsTable, user: usersTable })
    .from(subscriptionsTable)
    .innerJoin(usersTable, eq(subscriptionsTable.userId, usersTable.id))
    .where(eq(subscriptionsTable.razorpaySubscriptionId, subEntity.id));

  if (subs.length === 0) return;

  const { sub, user } = subs[0];

  await db
    .update(subscriptionsTable)
    .set({ status: "cancelled", updatedAt: new Date() })
    .where(eq(subscriptionsTable.id, sub.id));

  await sendMessage(user.telegramId, MSG.subscriptionExpired());
  logger.info({ telegramId: user.telegramId }, "Subscription cancelled/expired via webhook");
}

async function handlePaymentFailed(payload: any): Promise<void> {
  const subEntity = payload?.subscription?.entity;
  if (!subEntity) return;

  const subs = await db
    .select({ sub: subscriptionsTable, user: usersTable })
    .from(subscriptionsTable)
    .innerJoin(usersTable, eq(subscriptionsTable.userId, usersTable.id))
    .where(eq(subscriptionsTable.razorpaySubscriptionId, subEntity.id));

  if (subs.length === 0) return;

  const { user } = subs[0];
  await sendMessage(
    user.telegramId,
    `⚠️ *Payment Failed!*\n\nTera autopay fail ho gaya.\n\nManually renew karne ke liye:\n/start`
  );
}

export default router;
