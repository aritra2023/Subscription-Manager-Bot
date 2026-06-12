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

// Razorpay webhook - payment events yahan aayenge
router.post("/razorpay/webhook", async (req: Request, res: Response) => {
  const signature = req.headers["x-razorpay-signature"] as string;
  const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET!;

  // Signature verify karo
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
      await handlePaymentSuccess(payload, event);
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

async function handlePaymentSuccess(payload: any, event: string): Promise<void> {
  const subscriptionData =
    payload?.subscription?.entity || payload?.payment?.entity;

  if (!subscriptionData) return;

  const razorpaySubId =
    subscriptionData.id ||
    subscriptionData.subscription_id ||
    payload?.subscription?.entity?.id;

  const razorpayPaymentId =
    payload?.payment?.entity?.id || subscriptionData.id;

  // DB mein subscription dhundho
  const subs = await db
    .select({ sub: subscriptionsTable, user: usersTable })
    .from(subscriptionsTable)
    .innerJoin(usersTable, eq(subscriptionsTable.userId, usersTable.id))
    .where(eq(subscriptionsTable.razorpaySubscriptionId, razorpaySubId));

  if (subs.length === 0) {
    // Notes se telegram_id nikalo
    const notes = subscriptionData.notes || {};
    const telegramId = notes.telegram_id;
    const planType = notes.plan_type as PlanType;

    if (!telegramId || !planType) {
      logger.warn({ razorpaySubId }, "No matching subscription found in DB");
      return;
    }

    logger.info({ telegramId, planType, razorpaySubId }, "Processing new payment from notes");
    await activateSubscriptionByTelegramId(telegramId, planType, razorpaySubId, razorpayPaymentId);
    return;
  }

  const { sub, user } = subs[0];
  const planType = sub.planType as PlanType;
  const plan = PLANS[planType];
  const now = new Date();
  const endDate = new Date(now.getTime() + plan.duration * 24 * 60 * 60 * 1000);

  // Channel invite link banao
  const inviteLink = await generateChannelInviteLink();

  // Subscription active karo
  await db
    .update(subscriptionsTable)
    .set({
      status: "active",
      startDate: now,
      endDate,
      razorpayPaymentId,
      channelInviteLink: inviteLink,
      isAutoRenew: true,
      updatedAt: now,
    })
    .where(eq(subscriptionsTable.id, sub.id));

  // User ko message bhejo
  await sendMessage(
    user.telegramId,
    MSG.paymentSuccess(inviteLink, plan.name, endDate.toLocaleDateString("hi-IN"))
  );

  logger.info({ telegramId: user.telegramId, planType, endDate }, "Subscription activated");
}

async function activateSubscriptionByTelegramId(
  telegramId: string,
  planType: PlanType,
  razorpaySubId: string,
  razorpayPaymentId: string
): Promise<void> {
  const users = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.telegramId, telegramId));

  if (users.length === 0) return;

  const user = users[0];
  const plan = PLANS[planType];
  const now = new Date();
  const endDate = new Date(now.getTime() + plan.duration * 24 * 60 * 60 * 1000);
  const inviteLink = await generateChannelInviteLink();

  // Check if pending sub exists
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
        razorpaySubscriptionId: razorpaySubId,
        razorpayPaymentId,
        channelInviteLink: inviteLink,
        isAutoRenew: true,
        updatedAt: now,
      })
      .where(eq(subscriptionsTable.id, pendingSubs[0].id));
  } else {
    await db.insert(subscriptionsTable).values({
      userId: user.id,
      planType,
      status: "active",
      razorpaySubscriptionId: razorpaySubId,
      razorpayPaymentId,
      startDate: now,
      endDate,
      channelInviteLink: inviteLink,
      isAutoRenew: true,
    });
  }

  await sendMessage(
    telegramId,
    MSG.paymentSuccess(inviteLink, plan.name, endDate.toLocaleDateString("hi-IN"))
  );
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
