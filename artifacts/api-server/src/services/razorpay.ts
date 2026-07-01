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

// Razorpay plan period mapping (only for autopay plans)
const PERIOD_MAP: Partial<Record<PlanType, { period: string; interval: number }>> = {
  trial: { period: "weekly", interval: 1 },
  monthly: { period: "monthly", interval: 1 },
  quarterly: { period: "monthly", interval: 3 },
  yearly: { period: "yearly", interval: 1 },
};

// One-time payment link (test plan ya non-autopay plans ke liye)
export async function createOneTimePaymentLink(
  planType: PlanType,
  telegramId: string
): Promise<{ paymentLinkId: string; shortUrl: string }> {
  const plan = PLANS[planType];

  // Razorpay does not support emojis or special Unicode chars (em dash, etc.)
  const safeDescription = `${planType.toUpperCase()} Plan - ${plan.durationLabel} - ${plan.priceLabel}`;

  const link = await (razorpay as any).paymentLink.create({
    amount: plan.price * 100, // paise mein
    currency: "INR",
    description: safeDescription,
    notes: {
      telegram_id: telegramId,
      plan_type: planType,
    },
    expire_by: Math.floor(Date.now() / 1000) + 1800, // 30 min
    reminder_enable: false,
  });

  logger.info({ paymentLinkId: link.id, telegramId, planType }, "Payment link created");

  return {
    paymentLinkId: link.id,
    shortUrl: link.short_url,
  };
}

export async function createOrGetRazorpayPlan(planType: PlanType): Promise<string> {
  const plan = PLANS[planType];
  const periodInfo = PERIOD_MAP[planType];

  if (!periodInfo) {
    throw new Error(`Plan ${planType} does not support subscriptions`);
  }

  try {
    const existingPlans = await (razorpay.plans as any).all({ count: 100 });
    const existing = existingPlans.items?.find(
      (p: any) => p.item?.name === `TG_${planType.toUpperCase()}_PLAN`
    );
    if (existing) return existing.id;
  } catch (err) {
    logger.warn({ err }, "Could not fetch existing plans");
  }

  const newPlan = await razorpay.plans.create({
    period: periodInfo.period as any,
    interval: periodInfo.interval,
    item: {
      name: `TG_${planType.toUpperCase()}_PLAN`,
      amount: plan.price * 100,
      currency: "INR",
      description: `${planType} plan - ${plan.durationLabel} - ${plan.priceLabel}`,
    },
  } as any);

  logger.info({ planId: (newPlan as any).id, planType }, "Razorpay plan created");
  return (newPlan as any).id;
}

// Razorpay UPI QR Code banao (real UPI — GPay/PhonePe se direct scan)
export async function createRazorpayQrCode(
  planType: PlanType,
  telegramId: string
): Promise<{ qrCodeId: string; imageUrl: string }> {
  const plan = PLANS[planType];

  const qr = await (razorpay as any).qrCode.create({
    type: "upi_qr",
    name: `TG_${planType.toUpperCase()}_QR`,
    usage: "single_use",
    fixed_amount: 1,
    payment_amount: plan.price * 100, // paise
    description: `${planType.toUpperCase()} Plan - ${plan.durationLabel} - ${plan.priceLabel}`,
    close_by: Math.floor(Date.now() / 1000) + 1800, // 30 min validity
    notes: {
      telegram_id: telegramId,
      plan_type: planType,
    },
  });

  logger.info({ qrCodeId: qr.id, telegramId, planType }, "Razorpay UPI QR created");
  return { qrCodeId: qr.id, imageUrl: qr.image_url };
}

// QR Code ke payments check karo
export async function fetchQrCodePayments(
  qrCodeId: string
): Promise<{ paid: boolean; paymentId: string | null }> {
  try {
    const result = await (razorpay as any).qrCode.fetchAllPayments(qrCodeId);
    const payments = result?.items || [];
    if (payments.length > 0) {
      return { paid: true, paymentId: payments[0].id };
    }
    return { paid: false, paymentId: null };
  } catch (err) {
    logger.error({ err, qrCodeId }, "Failed to fetch QR code payments");
    return { paid: false, paymentId: null };
  }
}

// Payment link ka status Razorpay se check karo
export async function fetchPaymentLinkStatus(
  paymentLinkId: string
): Promise<{ paid: boolean; paymentId: string | null }> {
  try {
    const link = await (razorpay as any).paymentLink.fetch(paymentLinkId);
    const paid = link.status === "paid";
    const paymentId = link.payments?.[0]?.payment_id || null;
    return { paid, paymentId };
  } catch (err) {
    logger.error({ err, paymentLinkId }, "Failed to fetch payment link status");
    return { paid: false, paymentId: null };
  }
}

// Subscription status check karo (for autopay plans)
export async function fetchSubscriptionStatus(
  subscriptionId: string
): Promise<{ active: boolean }> {
  try {
    const sub = await razorpay.subscriptions.fetch(subscriptionId) as any;
    return { active: sub.status === "active" };
  } catch (err) {
    logger.error({ err, subscriptionId }, "Failed to fetch subscription status");
    return { active: false };
  }
}

export async function createSubscription(
  planType: PlanType,
  telegramId: string
): Promise<{ subscriptionId: string; shortUrl: string }> {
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

  return {
    subscriptionId: subData.id,
    shortUrl: subData.short_url || `https://rzp.io/l/${subData.id}`,
  };
}
