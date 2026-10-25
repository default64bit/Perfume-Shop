import type { Locale } from "./database-enums";

// Everything the bot says, per locale. All copy here is a draft awaiting owner approval (i18n/unapproved.md); the
// sentences in quotes in .specs/telegram-bot/spec.md are used as written.

export const BOT_COPY = {
  en: {
    greeting: "Welcome. To get admin notifications in this chat, share your own phone number with the button below.",
    sharePhone: "Share my phone number",
    subscribed: "You'll get admin notifications here. Choose what you get in Notification settings.",
    neutralRefusal: "This number can't receive admin notifications here.",
    notOwnContact: "Please share your own contact with the button.",
    stopped: "Notifications stopped. Send /start to connect again.",
    connected: "Connected",
    notConnected: "Not connected",
    help: "/start - connect this chat\n/stop - stop notifications\n/status - see if this chat is connected\n/help - this list",
    tooMany: "Too many attempts. Try again later.",
    hint: "Send /help to see what I can do.",
    rebound: "This chat was disconnected because notifications were connected to another Telegram account.",
    invalidated: "Admin notifications stopped for this chat.",
    openInAdmin: "Open in admin",
    settingsLink: "Notification settings",
  },
  fa: {
    greeting: "خوش آمدید. برای دریافت اعلان‌های مدیریت در این گفتگو، شمارهٔ خودتان را با دکمهٔ زیر به اشتراک بگذارید.",
    sharePhone: "اشتراک‌گذاری شمارهٔ من",
    subscribed: "اعلان‌های مدیریت از این پس اینجا می‌رسد. در تنظیمات اعلان‌ها انتخاب کنید چه چیزی دریافت کنید.",
    neutralRefusal: "این شماره نمی‌تواند در اینجا اعلان‌های مدیریت دریافت کند.",
    notOwnContact: "لطفاً مخاطب خودتان را با دکمه ارسال کنید.",
    stopped: "اعلان‌ها متوقف شد. برای اتصال دوباره /start را بفرستید.",
    connected: "متصل",
    notConnected: "متصل نیست",
    help: "/start - اتصال این گفتگو\n/stop - توقف اعلان‌ها\n/status - وضعیت اتصال این گفتگو\n/help - همین فهرست",
    tooMany: "تلاش‌های بیش از حد. بعداً دوباره امتحان کنید.",
    hint: "برای دیدن امکانات /help را بفرستید.",
    rebound: "این گفتگو قطع شد، چون اعلان‌ها به حساب تلگرام دیگری متصل شد.",
    invalidated: "اعلان‌های مدیریت برای این گفتگو متوقف شد.",
    openInAdmin: "باز کردن در پنل",
    settingsLink: "تنظیمات اعلان‌ها",
  },
} as const satisfies Record<Locale, Record<string, string>>;

export type BotCopyKey = keyof (typeof BOT_COPY)["en"];

/** The commands registered with `setMyCommands`, per locale (names are lowercase English by Telegram's rule). */
export const BOT_COMMANDS: Record<Locale, readonly { command: string; description: string }[]> = {
  en: [
    { command: "start", description: "Connect this chat" },
    { command: "stop", description: "Stop notifications" },
    { command: "status", description: "Connection status" },
    { command: "help", description: "List the commands" },
  ],
  fa: [
    { command: "start", description: "اتصال این گفتگو" },
    { command: "stop", description: "توقف اعلان‌ها" },
    { command: "status", description: "وضعیت اتصال" },
    { command: "help", description: "فهرست دستورها" },
  ],
};

/** `fa` when Telegram says the user's language starts with `fa`, else `en`. */
export const botLocaleFor = (languageCode: string | undefined): Locale => (languageCode?.toLowerCase().startsWith("fa") ? "fa" : "en");
