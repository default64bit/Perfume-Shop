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
    "@nuxtjs/color-mode",
    "@nuxtjs/i18n",
    "@nuxtjs/seo",
    "@pinia/nuxt",
    "shadcn-nuxt",
  ],

  runtimeConfig: {
    databaseUrl: process.env.DATABASE_URL,
  },

  shadcn: {
    prefix: "",
    componentDir: "@/components/ui",
  },

  i18n: {
    defaultLocale: "fa",
    strategy: "no_prefix",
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
