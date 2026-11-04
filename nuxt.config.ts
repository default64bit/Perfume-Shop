import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import { SMS_TEMPLATE_CONFIG_KEYS } from "./shared/constants/notification-catalog";
import { buildRouteRules } from "./shared/utils/route-rules";

export default defineNuxtConfig({
  compatibilityDate: "2025-07-15",
  // A second server on the same checkout (the profile walkthrough's throwaway database) must not
  // share the first one's build directory, build output or persisted page cache, so it names its own.
  ...(process.env.E2E_BUILD_DIR ? { buildDir: process.env.E2E_BUILD_DIR, nitro: { output: { dir: `${process.env.E2E_BUILD_DIR}/output` } } } : {}),
  devtools: { enabled: false },

  // Storefront compositions and design-system wrappers are used by their bare file name (no
  // directory prefix); everything else keeps Nuxt's default naming.
  components: [
    { path: "~/components/shop", pathPrefix: false },
    { path: "~/components/design-system", pathPrefix: false },
    "~/components",
  ],

  css: ["~/assets/css/tailwind.css"],

  vite: {
    plugins: [tailwindcss()],
  },

  modules: [
    "@nuxt/a11y",
    "@nuxt/eslint",
    "@nuxt/image",
    "@nuxtjs/color-mode",
    "@nuxtjs/i18n",
    "@nuxtjs/seo",
    "@pinia/nuxt",
    "nuxt-auth-utils",
    "nuxt-security",
    "shadcn-nuxt",
  ],

  // Light/dark is owned by @nuxtjs/color-mode alone (ADR-0024): a static pre-paint script reads
  // localStorage and sets `dark` on <html>. No cookie, so cached HTML never varies per visitor.
  colorMode: {
    classSuffix: "",
    preference: "system",
    fallback: "light",
    storage: "localStorage",
    storageKey: "color-mode",
  },

  // Rendering and cache policy per page class, mirrored for `/en/` (ADR-0023).
  routeRules: {
    ...buildRouteRules(),
    // The coarse per-IP route limiter applies to the OTP endpoints only (authentication spec); the
    // per-phone and per-IP rolling send limits live in the auth service. It is off everywhere else
    // so ordinary page loads, assets and the session read are never throttled.
    "/**": { security: { rateLimiter: false } },
    // The admin image upload sends one raw body of up to 10 MiB. The module's default 2 MB body cap
    // would answer first, so it is raised here; the handler's own streaming cap (10 MiB, refused
    // before reading when declared) stays the effective limit and answers with `too_large`.
    // The module's XSS validator is off here: it reads the body as text and rejects image bytes that
    // happen to look like HTML with a bare 400, and it drains the stream before the handler reads it.
    // The bytes are never rendered; the handler sniffs and re-encodes the image.
    "/api/v1/admin/media": {
      security: { xssValidator: false, requestSizeLimiter: { maxRequestSizeInBytes: 64 * 1024 * 1024, maxUploadFileRequestInBytes: 64 * 1024 * 1024 } },
    },
    // The catalog import sends one multipart body of up to 96 MiB (its own streaming cap answers `too_large`). The
    // XSS validator would drain the stream before the handler reads it and the module's 2 MB default would answer
    // first. File text is never rendered as markup: the page shows it as plain text.
    "/api/v1/admin/catalog-import/**": {
      security: { xssValidator: false, requestSizeLimiter: { maxRequestSizeInBytes: 100 * 1024 * 1024, maxUploadFileRequestInBytes: 100 * 1024 * 1024 } },
    },
    "/api/v1/auth/otp/**": { security: { rateLimiter: { tokensPerInterval: 20, interval: 60_000 } } },
    // Suggestions are read as the shopper types (one request per debounced pause), so the per-IP
    // limit is generous but bounded.
    // The cart check runs when the cart opens (cached 30 s on the client): a modest per-IP limit.
    "/api/v1/catalog/cart-check": { security: { rateLimiter: { tokensPerInterval: 60, interval: 60_000 } } },
    // The live quote is re-requested (debounced) as the shopper edits checkout: generous, but bounded.
    // Placing an order is also limited per shopper (ten an hour) in the service.
    "/api/v1/me/orders": { security: { rateLimiter: { tokensPerInterval: 30, interval: 60_000 } } },
    "/api/v1/me/checkout/quote": { security: { rateLimiter: { tokensPerInterval: 120, interval: 60_000 } } },
    "/api/v1/catalog/search-suggestions": { security: { rateLimiter: { tokensPerInterval: 120, interval: 60_000 } } },
  },

  hooks: {
    // Put the standard `/api/v1` error body (ADR-0015) in front of Nuxt's own error renderer, which
    // keeps answering every non-API request. Setting `nitro.errorHandler` directly would replace it.
    "nitro:config"(nitroConfig) {
      // Drop nuxt-auth-utils' own session routes; `server/api/_auth/session.*` answers 404 instead.
      nitroConfig.handlers = (nitroConfig.handlers ?? []).filter((handler) => handler?.route !== "/api/_auth/session");
      const apiHandler = fileURLToPath(new URL("./server/error-handler.ts", import.meta.url));
      const existing = nitroConfig.errorHandler;
      nitroConfig.errorHandler = [apiHandler, ...(Array.isArray(existing) ? existing : existing ? [existing] : [])];
    },
  },

  // Token CSRF is off: it cannot work on shared-cached pages. `server/middleware/10.csrf.ts`
  // guards state-changing `/api/v1` requests by origin instead (ADR-0026).
  // The CSP is built from content hashes by `server/plugins/csp.ts` (ADR-0025), so the module's
  // per-request nonce and its own CSP header are off.
  security: {
    csrf: false,
    nonce: false,
    headers: {
      contentSecurityPolicy: false,
    },
  },

  // nuxt-auth-utils only seals the cookie; the own session read replaces its client plugins.
  auth: {
    loadStrategy: "none",
  },

  runtimeConfig: {
    // Private runtime values are supplied by NUXT_* variables at container runtime.
    // Explicit environment flag (local | test | staging | production); not derived from NODE_ENV.
    appEnv: "local",
    databaseUrl: "",
    session: {
      password: "",
    },
    s3: {
      endpoint: "",
      region: "us-east-1",
      accessKey: "",
      secretKey: "",
      privateBucket: "",
      publicBucket: "",
    },
    refundDestinationEncryptionKey: "",
    // Key rotation (refunds spec "Encryption and reveal"): this key's version, and earlier `version:base64` keys that only decrypt.
    refundDestinationEncryptionKeyVersion: "1",
    refundDestinationPreviousKeys: "",
    ipHashSecret: "",
    glitchtipServerDsn: "",
    // The bot is optional (telegram-bot spec "Configuration"); the channel and the worker read these same
    // NUXT_TELEGRAM_* variables from the environment, and bad values never block startup. No webhook secret: updates are polled.
    telegram: {
      botToken: "",
      botUsername: "",
      proxyUrl: "",
      apiBaseUrl: "",
      timeoutMs: "",
      pollTimeoutSeconds: "",
    },
    sms: {
      // Blank = the dev adapter (mock) in local/test, disabled elsewhere; see effectiveSmsProvider.
      provider: "",
      // Owner opt-in (NUXT_SMS_ALLOW_MOCK_IN_PRODUCTION=true) to run an explicit `mock` in production; see allowMockSmsInProduction.
      allowMockInProduction: false,
      // Provider-managed template ids per event and locale (NUXT_SMS_TEMPLATE_<EVENT>_<FA|EN>), required in
      // production by validateRuntimeConfig. The keys are SMS_TEMPLATE_CONFIG_KEYS; message copy lives with the provider.
      template: Object.fromEntries(SMS_TEMPLATE_CONFIG_KEYS.map((key) => [key, { fa: "", en: "" }])),
    },
    kavenegar: {
      // Server-only secret, required in production when NUXT_SMS_PROVIDER=kavenegar (NUXT_KAVENEGAR_API_KEY); never logged.
      apiKey: "",
      // Per-call HTTP timeout (NUXT_KAVENEGAR_TIMEOUT_MS, 1000-60000 ms); calls are never retried inside the adapter.
      timeoutMs: 10000,
    },
    payment: {
      // Blank = the dev adapter (mock) in local/test, zarinpal elsewhere; see effectivePaymentProvider.
      provider: "",
      // Owner opt-in (NUXT_PAYMENT_ALLOW_MOCK_IN_PRODUCTION=true) for an explicit `mock` in production; the adapter is then inert.
      allowMockInProduction: false,
    },
    zarinpal: {
      // Server-only secret, required in production only (NUXT_ZARINPAL_MERCHANT_ID); never logged.
      merchantId: "",
      // Explicit sandbox host switch (NUXT_ZARINPAL_SANDBOX); production configuration refuses it.
      sandbox: false,
      // Per-call HTTP timeout (NUXT_ZARINPAL_TIMEOUT_MS); calls are never retried automatically.
      timeoutMs: 10000,
    },
    public: {
      siteUrl: "",
      mediaBaseUrl: "",
      glitchtipDsn: "",
    },
  },

  shadcn: {
    prefix: "",
    componentDir: "@/components/ui",
  },

  // Open Graph tags are the only social metadata. unhead flags `twitter:*` as deprecated, and the inferred
  // `twitter:card` made every dev page log that warning, which the hydration/console e2e checks reject.
  seo: {
    automaticTwitterTags: false,
  },

  // Perfume pages are dynamic: the source lists every published perfume's current slug (both locales).
  sitemap: {
    sources: ["/api/__sitemap__/urls"],
  },

  i18n: {
    defaultLocale: "fa",
    strategy: "prefix_except_default",
    locales: [
      {
        code: "fa",
        language: "fa-IR",
        name: "فارسی",
        dir: "rtl",
        file: "fa.json",
      },
      {
        code: "en",
        language: "en",
        name: "English",
        dir: "ltr",
        file: "en.json",
      },
    ],
    langDir: "locales",
    detectBrowserLanguage: false,
  },
});
