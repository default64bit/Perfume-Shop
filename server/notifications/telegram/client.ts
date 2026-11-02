import http from "node:http";
import https from "node:https";

// The Bot API transport: a small JSON-over-`node:http(s)` client, not `fetch`, because only `node:https` can scope an
// outbound proxy to one agent (Node >= 24.5). The proxy is an HTTP(S) CONNECT proxy used for these calls and nothing
// else, so Zarinpal and GlitchTip are never proxied. The standard HTTP(S)_PROXY variables are not read.
// Nothing here puts the token, the URL or Node's error text in a result.

export interface BotApiAnswer {
  status: number;
  body: unknown;
}

export type BotApiResult = { kind: "answer"; answer: BotApiAnswer } | { kind: "network_error" };

export interface BotApiClient {
  /** One Bot API method as a JSON POST. A transport failure (timeout, refused tunnel, reset) is `network_error`. */
  call(method: string, payload?: Record<string, unknown>, options?: { timeoutMs?: number; signal?: AbortSignal }): Promise<BotApiResult>;
  /** Closes idle sockets (the worker's shutdown). */
  close(): void;
}

export interface BotApiClientConfig {
  token: string;
  apiBaseUrl: string;
  proxyUrl: string | null;
  timeoutMs: number;
}

/** The per-agent proxy: `https.Agent({ proxyEnv })` with only HTTPS_PROXY set, so nothing global is touched. */
export function createProxyAgent(proxyUrl: string): https.Agent {
  return new https.Agent({ keepAlive: true, proxyEnv: { HTTPS_PROXY: proxyUrl } } as https.AgentOptions);
}

export function createBotApiClient(config: BotApiClientConfig): BotApiClient {
  const base = new URL(config.apiBaseUrl);
  const secure = base.protocol === "https:";
  // The proxy carries CONNECT tunnels to an https API; a plain http base (a test fake, a local relay) goes direct.
  const agent = secure ? (config.proxyUrl ? createProxyAgent(config.proxyUrl) : new https.Agent({ keepAlive: true })) : new http.Agent({ keepAlive: true });
  const prefix = base.pathname.replace(/\/$/, "");

  return {
    call: (method, payload, options) =>
      new Promise<BotApiResult>((resolve) => {
        const body = JSON.stringify(payload ?? {});
        const signals = [AbortSignal.timeout(options?.timeoutMs ?? config.timeoutMs), ...(options?.signal ? [options.signal] : [])];
        const request = (secure ? https : http).request(
          {
            protocol: base.protocol,
            hostname: base.hostname,
            port: base.port || undefined,
            path: `${prefix}/bot${config.token}/${method}`,
            method: "POST",
            agent,
            signal: AbortSignal.any(signals),
            headers: { "content-type": "application/json", "content-length": Buffer.byteLength(body) },
          },
          (response) => {
            const chunks: Buffer[] = [];
            response.on("data", (chunk: Buffer) => chunks.push(chunk));
            response.on("error", () => resolve({ kind: "network_error" }));
            response.on("end", () => {
              let parsed: unknown = null;
              try {
                parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
              } catch {
                // A body that is not JSON (a proxy error page) is treated as no body; the status still classifies it.
              }
              resolve({ kind: "answer", answer: { status: response.statusCode ?? 0, body: parsed } });
            });
          },
        );
        request.on("error", () => resolve({ kind: "network_error" }));
        request.end(body);
      }),
    close: () => agent.destroy(),
  };
}
