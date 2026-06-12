import TelegramBot from "node-telegram-bot-api";
import { logger } from "../lib/logger.js";

let botInstance: TelegramBot | null = null;

export function getBot(): TelegramBot {
  if (!botInstance) {
    if (!process.env.TELEGRAM_BOT_TOKEN) {
      throw new Error("TELEGRAM_BOT_TOKEN is required");
    }
    botInstance = new TelegramBot(process.env.TELEGRAM_BOT_TOKEN, { polling: false });
  }
  return botInstance;
}

export async function generateChannelInviteLink(): Promise<string> {
  const bot = getBot();
  const channelId = process.env.TELEGRAM_CHANNEL_ID!;

  try {
    // Create a unique invite link that expires in 1 hour and can only be used once
    const link = await bot.createChatInviteLink(channelId, {
      expire_date: Math.floor(Date.now() / 1000) + 3600, // 1 hour
      member_limit: 1,
      name: `sub_${Date.now()}`,
    });
    logger.info({ link: link.invite_link }, "Channel invite link created");
    return link.invite_link;
  } catch (err) {
    logger.error({ err }, "Failed to create invite link");
    throw err;
  }
}

export async function kickUserFromChannel(telegramId: string): Promise<void> {
  const bot = getBot();
  const channelId = process.env.TELEGRAM_CHANNEL_ID!;

  try {
    await bot.banChatMember(channelId, parseInt(telegramId));
    // Immediately unban so they can rejoin later if they buy again
    await new Promise((r) => setTimeout(r, 1000));
    await bot.unbanChatMember(channelId, parseInt(telegramId));
    logger.info({ telegramId }, "User kicked from channel");
  } catch (err) {
    logger.warn({ err, telegramId }, "Failed to kick user (may not be in channel)");
  }
}

export async function sendMessage(telegramId: string, text: string, options?: any): Promise<void> {
  const bot = getBot();
  try {
    await bot.sendMessage(telegramId, text, { parse_mode: "Markdown", ...options });
  } catch (err) {
    logger.error({ err, telegramId }, "Failed to send message");
  }
}

export async function isUserInChannel(telegramId: string): Promise<boolean> {
  const bot = getBot();
  const channelId = process.env.TELEGRAM_CHANNEL_ID!;
  try {
    const member = await bot.getChatMember(channelId, parseInt(telegramId));
    return ["member", "administrator", "creator"].includes(member.status);
  } catch {
    return false;
  }
}
