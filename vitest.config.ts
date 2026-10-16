import { defineVitestConfig } from "@nuxt/test-utils/config";

export default defineVitestConfig({
  test: {
    include: [
      "tests/unit/**/*.{test,spec}.ts",
      "tests/components/**/*.{test,spec}.ts",
      "tests/integration/**/*.{test,spec}.ts",
    ],
    environment: "nuxt",
    environmentOptions: {
      nuxt: { domEnvironment: "happy-dom" },
    },
    clearMocks: true,
    restoreMocks: true,
    testTimeout: 10_000,
  },
});
