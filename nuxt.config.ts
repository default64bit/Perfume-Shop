import tailwindcss from "@tailwindcss/vite";

export default defineNuxtConfig({
  compatibilityDate: "2025-07-15",
  devtools: { enabled: false },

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
    ipHashSecret: "",
    glitchtipServerDsn: "",
    telegram: {
      botToken: "",
      webhookSecret: "",
    },
    sms: {
      provider: "disabled",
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
