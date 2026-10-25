<script setup lang="ts">
// Storefront checkbox (Figma checkout "Send to another person" and "Gift wrap" rows): a 20 px rounded
// box that fills with the inverse colour and a tick when checked. The control is a native checkbox,
// so keyboard, form and screen-reader behaviour are the platform's; attributes (`id`, `aria-*`,
// `data-*`) land on the `<input>`. The label is the default slot; an `end` slot sits at the far edge.
import { IconCheck } from "@tabler/icons-vue";

defineOptions({ inheritAttrs: false });
const model = defineModel<boolean>({ default: false });
defineProps<{ disabled?: boolean }>();
const attrs = useAttrs();
</script>

<template>
  <label data-slot="shop-checkbox" class="flex w-full cursor-pointer items-center gap-3 has-disabled:cursor-not-allowed has-disabled:opacity-50">
    <input v-bind="attrs" v-model="model" type="checkbox" :disabled="disabled" class="peer sr-only" >
    <span
      aria-hidden="true"
      class="border-shop-line bg-shop-surface text-shop-inverse-ink peer-checked:bg-shop-inverse peer-checked:border-shop-inverse peer-focus-visible:ring-shop-ring ring-offset-shop-bg grid size-5 shrink-0 place-items-center rounded-md border peer-focus-visible:ring-2 peer-focus-visible:ring-offset-2"
    >
      <IconCheck v-if="model" :size="14" stroke="3" />
    </span>
    <span class="text-shop-ink min-w-0 flex-1 text-sm"><slot /></span>
    <slot name="end" />
  </label>
</template>
