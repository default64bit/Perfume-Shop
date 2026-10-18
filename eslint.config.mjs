import withNuxt from "./.nuxt/eslint.config.mjs";

// Admin code is built from stock `ui/` primitives and must never reach the storefront design
// system or its `--shop-*` tokens (ADR-0012, ADR-0024). Component usage and token classes are
// checked by tests/unit/architecture/surface-boundary.test.ts, which also covers auto-imports.
const adminFiles = [
  "app/components/admin/**/*.{ts,vue}",
  "app/pages/admin.vue",
  "app/pages/admin/**/*.{ts,vue}",
  "app/layouts/admin.vue",
  "app/composables/admin/**/*.ts",
];

export default withNuxt(
  {
    // shadcn-vue generated primitives: keep them close to upstream, so generic-parameter and prop-typing
    // idioms that trip the strict rules are tolerated here only.
    files: ["app/components/ui/**/*.{ts,vue}"],
    rules: {
      "@typescript-eslint/no-unused-vars": "off",
      "@typescript-eslint/no-explicit-any": "off",
    },
  },
  {
    files: adminFiles,
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: [
                "**/components/design-system",
                "**/components/design-system/**",
                "**/components/shop",
                "**/components/shop/**",
              ],
              message:
                "Admin code must not import storefront design-system or shop components (ADR-0012).",
            },
          ],
        },
      ],
    },
  },
);
