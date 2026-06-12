import Razorpay from "razorpay";
import { PLANS, type PlanType } from "../bot/messages.js";
import { logger } from "../lib/logger.js";

if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) {
  throw new Error("RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET are required");
}

export const razorpay = new Razorpay({
  key_id: process.env.RAZORPAY_KEY_ID,
  key_secret: process.env.RAZORPAY_KEY_SECRET,
});

// Razorpay plan period mapping
const PERIOD_MAP: Record<PlanType, { period: string; interval: number }> = {
  trial: { period: "weekly", interval: 1 },
  monthly: { period: "monthly", interval: 1 },
  quarterly: { period: "monthly", interval: 3 },
  yearly: { period: "yearly", interval: 1 },
};

export async function createOrGetRazorpayPlan(planType: PlanType): Promise<string> {
  const plan = PLANS[planType];
  const periodInfo = PERIOD_MAP[planType];

  try {
    // Try to fetch existing plans
    const existingPlans = await razorpay.plans.all({ count: 100 }) as any;
    const existing = existingPlans.items?.find(
      (p: any) => p.item?.name === `TG_${planType.toUpperCase()}_PLAN`
    );
    if (existing) return existing.id;
  } catch (err) {
    logger.warn({ err }, "Could not fetch existing plans");
  }

  // Create new plan
  const newPlan = await razorpay.plans.create({
    period: periodInfo.period as any,
    interval: periodInfo.interval,
    item: {
      name: `TG_${planType.toUpperCase()}_PLAN`,
      amount: plan.price * 100, // paise mein
      currency: "INR",
      description: plan.description,
    },
  } as any);

  logger.info({ planId: (newPlan as any).id, planType }, "Razorpay plan created");
  return (newPlan as any).id;
}

export async function createSubscription(
  planType: PlanType,
  telegramId: string
): Promise<{ subscriptionId: string; shortUrl: string }> {
  const plan = PLANS[planType];
  const razorpayPlanId = await createOrGetRazorpayPlan(planType);

  const sub = await razorpay.subscriptions.create({
    plan_id: razorpayPlanId,
    total_count: planType === "trial" ? 1 : 12,
    quantity: 1,
    customer_notify: 1,
    notes: {
      telegram_id: telegramId,
      plan_type: planType,
    },
    addons: [],
  } as any);

  const subData = sub as any;
  logger.info({ subscriptionId: subData.id, telegramId, planType }, "Razorpay subscription created");

  // Payment link URL
  const shortUrl = `https://rzp.io/l/${subData.id}`;

  return {
    subscriptionId: subData.id,
    shortUrl: subData.short_url || shortUrl,
  };
}

export async function verifyWebhookSignature(
  body: string,
  signature: string,
  secret: string
): Promise<boolean> {
  const crypto = await import("crypto");
  const expectedSig = crypto
    .createHmac("sha256", secret)
    .update(body)
    .digest("hex");
  return expectedSig === signature;
}
