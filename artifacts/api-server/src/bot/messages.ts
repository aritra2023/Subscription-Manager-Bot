export const PLANS = {
  test: {
    name: "Test Plan",
    duration: 0,
    durationMs: 3 * 60 * 1000,
    durationLabel: "3 Minutes",
    price: 3,
    priceLabel: "₹3",
    autopay: false,
    description: "3 minutes access — for testing only",
  },
  trial: {
    name: "Trial Plan",
    duration: 7,
    durationMs: 7 * 24 * 60 * 60 * 1000,
    durationLabel: "7 Days",
    price: 99,
    priceLabel: "₹99",
    autopay: true,
    description: "7 day trial with autopay",
  },
  monthly: {
    name: "Monthly Plan",
    duration: 30,
    durationMs: 30 * 24 * 60 * 60 * 1000,
    durationLabel: "30 Days",
    price: 499,
    priceLabel: "₹499",
    autopay: true,
    description: "1 month, auto-renews every month",
  },
  quarterly: {
    name: "Quarterly Plan",
    duration: 90,
    durationMs: 90 * 24 * 60 * 60 * 1000,
    durationLabel: "90 Days",
    price: 1299,
    priceLabel: "₹1299",
    autopay: true,
    description: "3 months, auto-renews every quarter",
  },
  yearly: {
    name: "Yearly Plan",
    duration: 365,
    durationMs: 365 * 24 * 60 * 60 * 1000,
    durationLabel: "365 Days",
    price: 3999,
    priceLabel: "₹3999",
    autopay: true,
    description: "1 year — best value deal!",
  },
};

export type PlanType = keyof typeof PLANS;

export const MSG = {
  welcome: (firstName: string) =>
    `👋 *Welcome, ${firstName}!*\n\nThis is a *Premium Channel* — access is available to paid members only.\n\n💎 *Choose your plan below:*`,

  paymentOptions: (planName: string) =>
    `✅ *${planName}* selected!\n\nClick below to proceed with payment:`,

  paymentLink: (url: string, planName: string, amount: string) =>
    `💳 *Payment Link Ready!*\n\n*Plan:* ${planName}\n*Amount:* ${amount}\n\n👇 *Click below to pay:*\n${url}\n\n*After paying, tap* ✅ *I Have Paid* *button below.*\n\n⚠️ Link expires in 30 minutes.`,

  paymentSuccess: (channelLink: string, planName: string, endLabel: string) =>
    `🎉 *Payment Successful!*\n\n*Plan:* ${planName}\n*Valid Till:* ${endLabel}\n\n✅ *Join the Channel:*\n${channelLink}\n\n⚠️ This link is for you only — do not share it!\n\n_You will be notified before your subscription expires._`,

  subscriptionExpiring: (daysLeft: number, planName: string, renewUrl: string) =>
    `⚠️ *Subscription Expiring Soon!*\n\n*Plan:* ${planName}\n*Remaining:* ${daysLeft} day(s)\n\nRenew now to keep your access:\n${renewUrl}`,

  subscriptionExpired: () =>
    `❌ *Your Subscription Has Expired!*\n\nYou have been removed from the channel.\n\nTo regain access, purchase a new plan:\n/start`,

  status: (sub: { planType: string; status: string; endDate: Date | null }) =>
    `📊 *Your Subscription Status:*\n\n*Plan:* ${PLANS[sub.planType as PlanType]?.name || sub.planType}\n*Status:* ${sub.status === "active" ? "✅ Active" : "❌ " + sub.status}\n*Valid Till:* ${sub.endDate ? sub.endDate.toLocaleString("en-IN") : "N/A"}`,

  noSubscription: () =>
    `❌ *No active subscription found!*\n\nPurchase a plan to get access:\n/start`,

  error: () =>
    `⚠️ Something went wrong! Please try again or contact the admin.`,

  adminInstruction: () =>
    `*ᴀᴅᴅ ᴍᴇ ᴛᴏ ʏᴏᴜʀ ɢʀᴏᴜᴘ & ᴍᴀᴋᴇ ᴍᴇ ᴀᴅᴍɪɴ*\n\nGive me these permissions:\n• ✅ Invite Users via Link\n• ✅ Ban Users`,
};
