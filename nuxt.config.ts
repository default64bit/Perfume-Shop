// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: "2025-07-15",
  devtools: { enabled: true },

  css: [
    "~/assets/css/tokens-shadcn.css",
    "~/assets/css/theme-shop.css",
    "~/assets/css/main.css",
  ],

  modules: [
    "@nuxt/a11y",
    "@nuxt/image",
    "@nuxtjs/color-mode",
    "@nuxtjs/i18n",
    "@nuxtjs/seo",
    "@nuxtjs/tailwindcss",
    "@pinia/nuxt",
    "shadcn-nuxt",
    "nuxt-auth-utils",
  ],

  shadcn: {
    prefix: "",
    componentDir: "./app/components/ui",
  },

  i18n: {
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
        language: "en-US",
        name: "English",
        dir: "ltr",
        file: "en.json",
      },
    ],
    defaultLocale: "fa",
    lazy: true,
    langDir: "locales",
    strategy: "prefix_except_default",
    detectBrowserLanguage: false,
    vueI18n: "./i18n.config.ts",
  },

  image: {
    quality: 80,
    format: ["webp", "jpg"],
  },

  site: {
    name: "Atrr",
  },

  colorMode: {
    classSuffix: "",
    preference: "system",
    fallback: "light",
  },

  typescript: {
    strict: true,
  },

  runtimeConfig: {
    sessionPassword:
      process.env.NUXT_SESSION_PASSWORD ||
      "dev-session-password-change-me-32chars",
    adminPhone: process.env.ADMIN_PHONE || "",
    adminName: process.env.ADMIN_NAME || "",
    zarinpalMerchantId: process.env.ZARINPAL_MERCHANT_ID || "",
    public: {
      currencyUnit: "TOMAN",
    },
  },
});
