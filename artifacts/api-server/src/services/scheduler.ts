import cron from "node-cron";
import { db } from "@workspace/db";
import { subscriptionsTable, usersTable } from "@workspace/db";
import { eq, and, lte, gt } from "drizzle-orm";
import { kickUserFromChannel, sendMessage } from "./channel.js";
import { MSG, PLANS, type PlanType } from "../bot/messages.js";
import { logger } from "../lib/logger.js";

export function startScheduler(): void {
  // Har minute check karo (test plan 3 min ka hai, isliye minute-level check zaruri hai)
  cron.schedule("* * * * *", async () => {
    await checkExpiredSubscriptions();
  });

  // Roz subah 10 baje - 3 din pehle warning bhejo (sirf din-wale plans ke liye)
  cron.schedule("0 10 * * *", async () => {
    logger.info("Running expiry warning check");
    await sendExpiryWarnings();
  });

  logger.info("Subscription scheduler started (every-minute expiry check)");
}

export async function checkExpiredSubscriptions(): Promise<void> {
  try {
    const now = new Date();

    const expiredSubs = await db
      .select({
        sub: subscriptionsTable,
        user: usersTable,
      })
      .from(subscriptionsTable)
      .innerJoin(usersTable, eq(subscriptionsTable.userId, usersTable.id))
      .where(
        and(
          eq(subscriptionsTable.status, "active"),
          lte(subscriptionsTable.endDate, now)
        )
      );

    for (const { sub, user } of expiredSubs) {
      try {
        await db
          .update(subscriptionsTable)
          .set({ status: "expired", updatedAt: now })
          .where(eq(subscriptionsTable.id, sub.id));

        await kickUserFromChannel(user.telegramId);
        await sendMessage(user.telegramId, MSG.subscriptionExpired());

        logger.info({ userId: user.telegramId, subId: sub.id, planType: sub.planType }, "Subscription expired, user kicked");
      } catch (err) {
        logger.error({ err, userId: user.telegramId }, "Error processing expired subscription");
      }
    }

    if (expiredSubs.length > 0) {
      logger.info({ count: expiredSubs.length }, "Expiry check complete");
    }
  } catch (err) {
    logger.error({ err }, "Scheduler error in checkExpiredSubscriptions");
  }
}

async function sendExpiryWarnings(): Promise<void> {
  try {
    const now = new Date();
    const threeDaysLater = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000);

    const expiringSubs = await db
      .select({
        sub: subscriptionsTable,
        user: usersTable,
      })
      .from(subscriptionsTable)
      .innerJoin(usersTable, eq(subscriptionsTable.userId, usersTable.id))
      .where(
        and(
          eq(subscriptionsTable.status, "active"),
          lte(subscriptionsTable.endDate, threeDaysLater),
          gt(subscriptionsTable.endDate, now)
        )
      );

    for (const { sub, user } of expiringSubs) {
      // Test plan ko skip karo (3 min ka hai, warning ka koi sense nahi)
      if (sub.planType === "test") continue;

      const daysLeft = Math.ceil(
        ((sub.endDate?.getTime() || 0) - now.getTime()) / (1000 * 60 * 60 * 24)
      );
      const plan = PLANS[sub.planType as PlanType];
      const renewUrl = `https://t.me/start`;

      await sendMessage(
        user.telegramId,
        MSG.subscriptionExpiring(daysLeft, plan?.name || sub.planType, renewUrl)
      );

      logger.info({ userId: user.telegramId, daysLeft }, "Expiry warning sent");
    }
  } catch (err) {
    logger.error({ err }, "Scheduler error in sendExpiryWarnings");
  }
}
