<script setup lang="ts">
// Storefront radio (the cancellation form's reasons): a 20 px round marker with an inner dot when selected,
// the same look and tokens as `ShopCheckbox`. The control is a native radio, so arrow-key movement inside a
// `name` group, form and screen-reader behaviour are the platform's; attributes land on the `<input>`.
defineOptions({ inheritAttrs: false });
const model = defineModel<string | null>({ default: null });
defineProps<{ value: string; name: string; disabled?: boolean }>();
const attrs = useAttrs();
</script>

<template>
  <label data-slot="shop-radio" class="flex w-full cursor-pointer items-center gap-3 has-disabled:cursor-not-allowed has-disabled:opacity-50">
    <input v-bind="attrs" v-model="model" type="radio" :value="value" :name="name" :disabled="disabled" class="peer sr-only">
    <span
      aria-hidden="true"
      class="border-shop-line bg-shop-surface peer-checked:border-shop-inverse peer-focus-visible:ring-shop-ring ring-offset-shop-bg grid size-5 shrink-0 place-items-center rounded-full border peer-focus-visible:ring-2 peer-focus-visible:ring-offset-2 peer-checked:[&>span]:scale-100"
    >
      <span class="bg-shop-inverse size-2.5 scale-0 rounded-full transition-transform motion-reduce:transition-none" />
    </span>
    <span class="text-shop-ink min-w-0 flex-1 text-sm"><slot /></span>
  </label>
</template>
