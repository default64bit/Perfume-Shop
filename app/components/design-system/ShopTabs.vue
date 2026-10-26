<script setup lang="ts">
// Storefront tablist (WAI-ARIA tabs pattern) with fixed, caller-supplied ids. Reka's Tabs generate
// their ids per render, and in this server-rendered app the client's ids differ from the server's, so
// aria-controls / aria-labelledby end up pointing at nothing (found with axe in a real browser).
// This keeps the same keyboard model: roving tabindex, arrow keys that follow the reading direction,
// Home/End, automatic activation. Only the selected panel is rendered.
const props = defineProps<{
  tabs: { value: string; label: string }[];
  modelValue: string;
  /** Prefix of the generated ids: `<prefix>-tab-<value>` and `<prefix>-panel-<value>`. */
  idPrefix: string;
  label: string;
  dir: "ltr" | "rtl";
}>();
const emit = defineEmits<{ "update:modelValue": [value: string]; intent: [value: string] }>();

const buttons = ref<HTMLElement[]>([]);
const tabId = (value: string) => `${props.idPrefix}-tab-${value}`;
const panelId = (value: string) => `${props.idPrefix}-panel-${value}`;

function select(index: number, focus = false) {
  const tab = props.tabs[index];
  if (!tab) return;
  emit("update:modelValue", tab.value);
  if (focus) nextTick(() => buttons.value[index]?.focus());
}

function onKeydown(event: KeyboardEvent, index: number) {
  const last = props.tabs.length - 1;
  const next = props.dir === "rtl" ? "ArrowLeft" : "ArrowRight";
  const previous = props.dir === "rtl" ? "ArrowRight" : "ArrowLeft";
  const target =
    event.key === next ? (index + 1) % props.tabs.length
    : event.key === previous ? (index - 1 + props.tabs.length) % props.tabs.length
    : event.key === "Home" ? 0
    : event.key === "End" ? last
    : -1;
  if (target < 0) return;
  event.preventDefault();
  select(target, true);
}
</script>

<template>
  <div>
    <div role="tablist" :aria-label="label" :aria-orientation="'horizontal'" class="flex flex-wrap items-center justify-center gap-2">
      <button
        v-for="(tab, index) in tabs"
        :id="tabId(tab.value)"
        :key="tab.value"
        :ref="(el) => (buttons[index] = el as HTMLElement)"
        type="button"
        role="tab"
        :aria-selected="tab.value === modelValue ? 'true' : 'false'"
        :aria-controls="panelId(tab.value)"
        :tabindex="tab.value === modelValue ? 0 : -1"
        :data-state="tab.value === modelValue ? 'active' : 'inactive'"
        class="rounded-shop-pill text-shop-ink data-[state=active]:bg-shop-inverse data-[state=active]:text-shop-inverse-ink focus-visible:ring-shop-ring h-9 px-4 text-sm font-medium whitespace-nowrap outline-none focus-visible:ring-2"
        @click="select(index)"
        @keydown="onKeydown($event, index)"
        @pointerenter="emit('intent', tab.value)"
        @focus="emit('intent', tab.value)"
      >
        {{ tab.label }}
      </button>
    </div>
    <div :id="panelId(modelValue)" role="tabpanel" :aria-labelledby="tabId(modelValue)" tabindex="0" class="mt-6 outline-none">
      <slot :value="modelValue" />
    </div>
  </div>
</template>
