import type { ContractScenario } from "./provider-contract";

/**
 * Simulated standard Zibal IPG HTTP API (`/v1/request` and `/v1/verify`), patterned on
 * `zarinpal-fake.ts`. Emits lossless large numeric `trackId` and `refNumber` values (including
 * >53-bit integers when requested) and realistic card fields that the adapter must discard.
 */
export interface ZibalFakeCall {
  url: string;
  method: string;
  headers: Record<string, string>;
  rawBody: string;
  body: Record<string, unknown>;
}

interface Issued {
  amountRial: number;
  orderId: string;
  verified: boolean;
  refNumber: string;
}

export type ZibalVerifyScript =
  | "ok"
  | "early_202"
  | "already_201"
  | "invalid_203"
  | "mismatch_amount"
  | "mismatch_order"
  | "bad_status"
  | "no_ref"
  | "timeout"
  | "server_error"
  | "html";

export function createZibalFake(options: { largeIds?: boolean } = {}) {
  const calls: ZibalFakeCall[] = [];
  const issued = new Map<string, Issued>();
  const scripts = new Map<string, ZibalVerifyScript>();
  let counter = 0;
  let requestMode: "ok" | "timeout" | "server_error" | "html" | "merchant_102" | "no_track_id" = "ok";

  const rawJson = (status: number, bodyText: string) => new Response(bodyText, { status, headers: { "content-type": "application/json" } });

  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = String(input);
    const headers = Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v]));
    const rawBody = String(init?.body ?? "{}");
    const preserved = rawBody.replace(/("trackId"\s*:\s*)(-?\d+)(?=\s*[,}\]])/g, '$1"$2"');
    const body = JSON.parse(preserved) as Record<string, unknown>;
    calls.push({ url, method: init?.method ?? "GET", headers, rawBody, body });

    const hang = () =>
      new Promise<Response>((_, reject) => {
        const abort = () => reject(Object.assign(new Error("aborted"), { name: "AbortError" }));
        if (init?.signal?.aborted) abort();
        init?.signal?.addEventListener("abort", abort);
      });

    if (url.endsWith("/v1/request")) {
      if (requestMode === "timeout") return hang();
      if (requestMode === "server_error") return new Response("Bad gateway", { status: 502 });
      if (requestMode === "html") return new Response("<html>maintenance</html>", { status: 200, headers: { "content-type": "text/html" } });
      if (requestMode === "merchant_102") return rawJson(200, JSON.stringify({ result: 102, message: "merchant not found" }));
      if (requestMode === "no_track_id") return rawJson(200, JSON.stringify({ result: 100, message: "success" }));
      counter += 1;
      // When `largeIds` is set, emit a >53-bit integer (> 9007199254740991) as a raw JSON number.
      const trackId = options.largeIds ? `9007199254740993${String(counter).padStart(3, "0")}` : String(4_100_000_000 + counter);
      const refNumber = options.largeIds ? `9007199254740998${String(counter).padStart(3, "0")}` : String(7_200_000_000 + counter);
      issued.set(trackId, { amountRial: Number(body.amount), orderId: String(body.orderId ?? ""), verified: false, refNumber });
      return rawJson(200, `{"trackId":${trackId},"result":100,"message":"success"}`);
    }

    if (url.endsWith("/v1/verify")) {
      const trackId = String(body.trackId ?? "");
      const entry = issued.get(trackId);
      const script = scripts.get(trackId) ?? "ok";
      if (script === "timeout") return hang();
      if (script === "server_error") return new Response("upstream error", { status: 503 });
      if (script === "html") return new Response("<html>oops</html>", { status: 200, headers: { "content-type": "text/html" } });
      if (script === "invalid_203" || !entry) return rawJson(200, JSON.stringify({ result: 203, message: "trackId invalid" }));
      if (script === "early_202") return rawJson(200, JSON.stringify({ result: 202, message: "order not paid" }));
      if (script === "already_201" || entry.verified) return rawJson(200, JSON.stringify({ result: 201, message: "already verified" }));
      entry.verified = true;
      const amount = script === "mismatch_amount" ? entry.amountRial + 10 : entry.amountRial;
      const orderId = script === "mismatch_order" ? "other-attempt-id" : entry.orderId;
      const status = script === "bad_status" ? 2 : 1;
      const refPart = script === "no_ref" ? `"refNumber":null` : `"refNumber":${entry.refNumber}`;
      return rawJson(
        200,
        `{"result":100,"status":${status},"amount":${amount},${refPart},"orderId":${JSON.stringify(orderId)},"cardNumber":"6037-99**-****-1234","paidAt":"2026-10-25T10:00:00Z","message":"success"}`,
      );
    }

    return new Response("not found", { status: 404 });
  }) as typeof fetch;

  return {
    fetch: fetchImpl,
    calls,
    issued,
    setRequestMode(mode: typeof requestMode) {
      requestMode = mode;
    },
    script(trackId: string, script: ZibalVerifyScript) {
      scripts.set(trackId, script);
    },
    arrange(scenario: ContractScenario, trackId: string) {
      const map: Record<ContractScenario, ZibalVerifyScript> = {
        success: "ok",
        failed: "early_202",
        unknown: "early_202",
        amount_mismatch: "mismatch_amount",
        already_verified: "already_201",
        timeout: "timeout",
      };
      scripts.set(trackId, map[scenario]);
    },
  };
}
