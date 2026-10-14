---
status: accepted
---

# Storefront Figma theme; admin keeps default shadcn

`app/components/ui` stays stock shadcn-vue. The storefront layout wraps content in `.theme-shop`, which overrides CSS variables (and a few control shapes) to match Figma. The admin layout does not use `.theme-shop`, so it inherits default shadcn light/dark tokens and fonts from VC-style base CSS. Shop composites live under `app/components/shop`; admin chrome under `app/components/admin`.
