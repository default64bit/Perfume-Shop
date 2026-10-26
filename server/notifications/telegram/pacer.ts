import { MESSAGES_PER_CHAT_INTERVAL_MS, MESSAGES_PER_SECOND_OVERALL } from "../../../shared/constants/telegram";

// The sender's own pacing (spec "Messages and delivery errors"): at most one message per second to a chat and twenty
// per second overall. `acquire` resolves when the caller may send; callers are served in order.

export interface Pacer {
  acquire(chatId: string): Promise<void>;
}

export interface PacerClock {
  now(): number;
  sleep(ms: number): Promise<void>;
}

const realClock: PacerClock = { now: () => Date.now(), sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)) };

export function createPacer(clock: PacerClock = realClock, options: { perChatMs?: number; perSecond?: number } = {}): Pacer {
  const perChatMs = options.perChatMs ?? MESSAGES_PER_CHAT_INTERVAL_MS;
  const perSecond = options.perSecond ?? MESSAGES_PER_SECOND_OVERALL;
  const lastToChat = new Map<string, number>();
  let recent: number[] = [];
  let queue: Promise<void> = Promise.resolve();

  async function waitTurn(chatId: string) {
    for (;;) {
      const now = clock.now();
      recent = recent.filter((at) => now - at < 1_000);
      const chatWait = Math.max(0, (lastToChat.get(chatId) ?? -Infinity) + perChatMs - now);
      const overallWait = recent.length >= perSecond ? recent[0]! + 1_000 - now : 0;
      const wait = Math.max(chatWait, overallWait);
      if (wait <= 0) {
        lastToChat.set(chatId, now);
        recent.push(now);
        return;
      }
      await clock.sleep(wait);
    }
  }

  return {
    acquire(chatId) {
      const turn = queue.then(() => waitTurn(chatId));
      queue = turn.catch(() => undefined);
      return turn;
    },
  };
}
