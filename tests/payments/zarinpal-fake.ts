import type { ContractScenario } from "./provider-contract";

/**
 * A faithful stand-in for Zarinpal's v4 HTTP API, from the research notes (`docs/research/
 * zarinpal-v4-facts.md`): request answers `100` with an `S...` authority (36 characters), verify
 * answers `100` once and `101` afterwards, a wrong amount answers `-50` with HTTP 401, an unknown
 * authority `-54` with HTTP 422, failures carry the `{ data: [], errors: { code } }` shape, and the
 * verify body carries `card_pan` and `card_hash`, which the adapter must never keep. Amounts are
 * Rial. It records every call so tests can read exactly what was sent.
 */
export interface FakeCall {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
}

interface Issued {
  amountRial: number;
  verified: boolean;
  refId: number;
}

export type VerifyScript = "ok" | "fail_51" | "unexpected_52" | "mismatch_50" | "already_101" | "timeout" | "server_error" | "html" | "no_ref" | "terminal_10" | "rate_12" | "other_merchant_53" | "invalid_54";

export function createZarinpalFake() {
  const calls: FakeCall[] = [];
  const issued = new Map<string, Issued>();
  const scripts = new Map<string, VerifyScript>();
  let counter = 0;
  let requestMode: "ok" | "timeout" | "server_error" | "html" | "validation_9" | "no_authority" = "ok";
  let refIds = 900_000_000;

  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const failure = (status: number, code: number, message = "x") => json(status, { data: [], errors: { message, code, validations: [] } });

  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = String(input);
    const headers = Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v]));
    const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
    calls.push({ url, method: init?.method ?? "GET", headers, body });
    const hang = () =>
      new Promise<Response>((_, reject) => {
        const abort = () => reject(Object.assign(new Error("aborted"), { name: "AbortError" }));
        if (init?.signal?.aborted) abort();
        init?.signal?.addEventListener("abort", abort);
      });

    if (url.endsWith("/pg/v4/payment/request.json")) {
      if (requestMode === "timeout") return hang();
      if (requestMode === "server_error") return new Response("Bad gateway", { status: 502 });
      if (requestMode === "html") return new Response("<html>maintenance</html>", { status: 200, headers: { "content-type": "text/html" } });
      if (requestMode === "validation_9") return failure(422, -9, "The amount must be at least 1000");
      if (requestMode === "no_authority") return json(200, { data: { code: 100, message: "Success" }, errors: [] });
      counter += 1;
      const authority = `S${String(counter).padStart(35, "0")}`;
      issued.set(authority, { amountRial: Number(body.amount), verified: false, refId: (refIds += 1) });
      return json(200, { data: { code: 100, message: "Success", authority, fee_type: "Merchant", fee: 100 }, errors: [] });
    }

    if (url.endsWith("/pg/v4/payment/verify.json")) {
      const authority = String(body.authority);
      const entry = issued.get(authority);
      const script = scripts.get(authority) ?? "ok";
      if (script === "timeout") return hang();
      if (script === "server_error") return new Response("upstream error", { status: 503 });
      if (script === "html") return new Response("<html>oops</html>", { status: 200, headers: { "content-type": "text/html" } });
      if (script === "unexpected_52") return failure(422, -52);
      if (script === "terminal_10") return failure(401, -10);
      if (script === "rate_12") return failure(429, -12);
      if (script === "other_merchant_53") return failure(422, -53);
      if (script === "invalid_54") return failure(422, -54);
      if (script === "fail_51") return failure(401, -51);
      if (!entry) return failure(422, -54, "Invalid authority.");
      if (script === "mismatch_50" || Number(body.amount) !== entry.amountRial) return failure(401, -50, "amounts values is not the same");
      if (script === "already_101" || entry.verified) {
        return json(200, { data: { code: 101, message: "Verified", ref_id: entry.refId, card_pan: "502229******5995", card_hash: "HASH", fee_type: "Merchant", fee: 100 }, errors: [] });
      }
      entry.verified = true;
      return json(200, {
        data: { code: 100, message: "Verified", ...(script === "no_ref" ? {} : { ref_id: entry.refId }), card_pan: "502229******5995", card_hash: "5C6E3F0A_SECRET_HASH", fee_type: "Merchant", fee: 100, wages: 0, shaparak_fee: 0, order_id: String(body.metadata ?? "") },
        errors: [],
      });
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
    script(authority: string, script: VerifyScript) {
      scripts.set(authority, script);
    },
    /** Arranges how the next verification of an authority ends, in the contract's vocabulary. */
    arrange(scenario: ContractScenario, authority: string) {
      const map: Record<ContractScenario, VerifyScript> = {
        success: "ok",
        failed: "fail_51",
        unknown: "unexpected_52",
        amount_mismatch: "mismatch_50",
        already_verified: "already_101",
        timeout: "timeout",
      };
      scripts.set(authority, map[scenario]);
    },
  };
}
