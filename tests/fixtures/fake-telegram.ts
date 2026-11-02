import http from "node:http";
import type { AddressInfo } from "node:net";

// An in-process fake Telegram Bot API (.specs/telegram-bot/spec.md "Verification"): getUpdates with a real long poll,
// sendMessage, getMe, setMyCommands and deleteWebhook, with scripted errors. No live bot is ever used.

export interface FakeCall {
  method: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- payloads are free-form JSON the tests read deeply
  payload: Record<string, any>;
  at: number;
}

interface Scripted {
  status: number;
  body: unknown;
  /** How many calls to answer this way; default 1. */
  times?: number;
}

export interface FakeTelegram {
  /** Point `NUXT_TELEGRAM_API_BASE_URL` here. */
  url: string;
  token: string;
  calls: FakeCall[];
  callsOf(method: string): FakeCall[];
  /** Queues an update for the next `getUpdates`; returns its update_id. */
  push(update: Record<string, unknown>): number;
  /** Answers the next call(s) of a method with this status and body, instead of the normal answer. */
  script(method: string, answer: Scripted): void;
  /** The messages delivered through `sendMessage`. */
  sent(): FakeCall[];
  clear(): void;
  close(): Promise<void>;
}

export async function startFakeTelegram(token = "123456:fake-token"): Promise<FakeTelegram> {
  const calls: FakeCall[] = [];
  const queue: { update_id: number; [key: string]: unknown }[] = [];
  const scripts = new Map<string, Scripted[]>();
  let nextUpdateId = 1;
  const waiting: (() => void)[] = [];

  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", async () => {
      const send = (status: number, body: unknown) => {
        if (res.writableEnded) return;
        res.writeHead(status, { "content-type": "application/json" });
        res.end(JSON.stringify(body));
      };
      const match = /^\/bot([^/]+)\/(\w+)$/.exec(req.url ?? "");
      if (!match || match[1] !== token) return send(401, { ok: false, error_code: 401, description: "Unauthorized" });
      const method = match[2]!;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- payloads are free-form JSON the tests read deeply
      let payload: Record<string, any> = {};
      try {
        payload = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
      } catch {
        return send(400, { ok: false });
      }
      calls.push({ method, payload, at: Date.now() });
      const scripted = scripts.get(method)?.[0];
      if (scripted) {
        scripted.times = (scripted.times ?? 1) - 1;
        if (scripted.times <= 0) scripts.get(method)!.shift();
        return send(scripted.status, scripted.body);
      }
      if (method === "getUpdates") {
        // Acknowledge what the caller's offset covers, then hold the request until something arrives or the poll times out.
        const offset = Number(payload.offset ?? 0);
        while (queue.length && queue[0]!.update_id < offset) queue.shift();
        if (!queue.length && Number(payload.timeout ?? 0) > 0) {
          await new Promise<void>((resolve) => {
            const timer = setTimeout(resolve, Math.min(Number(payload.timeout) * 1_000, 400));
            waiting.push(() => (clearTimeout(timer), resolve()));
            req.on("close", resolve);
          });
        }
        return send(200, { ok: true, result: queue.slice() });
      }
      if (method === "getMe") return send(200, { ok: true, result: { id: 1, is_bot: true, username: "shop_bot" } });
      return send(200, { ok: true, result: method === "sendMessage" ? { message_id: calls.length } : true });
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;

  return {
    url: `http://127.0.0.1:${port}`,
    token,
    calls,
    callsOf: (method) => calls.filter((call) => call.method === method),
    push(update) {
      const update_id = nextUpdateId++;
      queue.push({ update_id, ...update });
      for (const wake of waiting.splice(0)) wake();
      return update_id;
    },
    script(method, answer) {
      scripts.set(method, [...(scripts.get(method) ?? []), { ...answer }]);
    },
    sent: () => calls.filter((call) => call.method === "sendMessage"),
    clear() {
      calls.length = 0;
      queue.length = 0;
      scripts.clear();
    },
    close: () =>
      new Promise((resolve) => {
        for (const wake of waiting.splice(0)) wake();
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

/** A Telegram message update from a private chat; `from.id` doubles as the chat id, as in a real private chat. */
export const privateMessage = (from: number, extra: Record<string, unknown> = {}, languageCode = "en") => ({
  message: { message_id: 1, date: 0, chat: { id: from, type: "private" }, from: { id: from, is_bot: false, first_name: "x", language_code: languageCode }, ...extra },
});
/** `userId` is the contact's own `user_id`: the sender by default, another id for a foreign contact, `null` for none. */
export const contactMessage = (from: number, phone: string, userId: number | null = from, languageCode = "en") =>
  privateMessage(from, { contact: { phone_number: phone, first_name: "x", ...(userId === null ? {} : { user_id: userId }) } }, languageCode);
