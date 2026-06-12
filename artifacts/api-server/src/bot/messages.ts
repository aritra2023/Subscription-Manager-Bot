export const PLANS = {
  trial: {
    name: "🆓 Trial Plan",
    duration: 7,
    durationLabel: "7 din",
    price: 99,
    priceLabel: "₹99",
    autopay: true,
    description: "7 din trial, autopay ke saath",
  },
  monthly: {
    name: "📅 Monthly Plan",
    duration: 30,
    durationLabel: "30 din",
    price: 499,
    priceLabel: "₹499",
    autopay: true,
    description: "1 mahina, har mahine auto-renew",
  },
  quarterly: {
    name: "📦 Quarterly Plan",
    duration: 90,
    durationLabel: "90 din",
    price: 1299,
    priceLabel: "₹1299",
    autopay: true,
    description: "3 mahine, har 3 mahine auto-renew",
  },
  yearly: {
    name: "👑 Yearly Plan",
    duration: 365,
    durationLabel: "365 din",
    price: 3999,
    priceLabel: "₹3999",
    autopay: true,
    description: "1 saal, sabse sasta deal!",
  },
};

export type PlanType = keyof typeof PLANS;

export const MSG = {
  welcome: (firstName: string) =>
    `🙏 *Swagat hai ${firstName}!*\n\nYe ek *Premium Channel* hai jahan sirf paid members ko access milta hai.\n\n📋 *Available Plans:*\n\nNeeche se apna plan choose karo 👇`,

  planDetails: () => {
    let msg = "💎 *Hamare Plans:*\n\n";
    for (const [key, plan] of Object.entries(PLANS)) {
      msg += `*${plan.name}*\n`;
      msg += `⏱ Duration: ${plan.durationLabel}\n`;
      msg += `💰 Price: ${plan.priceLabel}\n`;
      msg += `🔄 Autopay: ${plan.autopay ? "Yes (cancel anytime)" : "No"}\n`;
      msg += `📝 ${plan.description}\n\n`;
    }
    return msg;
  },

  paymentOptions: (planName: string) =>
    `✅ *${planName}* select kiya!\n\nPayment kaise karna chahte ho?`,

  paymentLink: (url: string, planName: string, amount: string) =>
    `💳 *Payment Link Ready!*\n\n*Plan:* ${planName}\n*Amount:* ${amount}\n\n👇 *Neeche click karo payment karne ke liye:*\n${url}\n\n⚠️ Link 30 minutes mein expire ho jayega.`,

  paymentSuccess: (channelLink: string, planName: string, endDate: string) =>
    `🎉 *Payment Successful!*\n\n*Plan:* ${planName}\n*Valid Till:* ${endDate}\n\n✅ *Channel Join Karo:*\n${channelLink}\n\n⚠️ Ye link sirf aapke liye hai - kisi se share mat karna!\n\n_Subscription expire hone se pehle message milega._`,

  subscriptionExpiring: (daysLeft: number, planName: string, renewUrl: string) =>
    `⚠️ *Subscription Khatam Hone Wala Hai!*\n\n*Plan:* ${planName}\n*Bacha hai:* ${daysLeft} din\n\nRenew karo nahi to channel se remove ho jaoge 👇\n${renewUrl}`,

  subscriptionExpired: () =>
    `😢 *Tera Subscription Khatam Ho Gaya!*\n\nTujhe channel se remove kar diya gaya hai.\n\nDobara access ke liye naya plan kharid:\n/start`,

  status: (sub: { planType: string; status: string; endDate: Date | null }) =>
    `📊 *Tera Subscription Status:*\n\n*Plan:* ${PLANS[sub.planType as PlanType]?.name || sub.planType}\n*Status:* ${sub.status === "active" ? "✅ Active" : "❌ " + sub.status}\n*Valid Till:* ${sub.endDate ? sub.endDate.toLocaleDateString("hi-IN") : "N/A"}`,

  noSubscription: () =>
    `❌ *Koi active subscription nahi hai!*\n\nPlan kharidne ke liye:\n/start`,

  error: () =>
    `⚠️ Kuch gadbad ho gayi! Thodi der baad try karo ya admin se contact karo.`,
};
