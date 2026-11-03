<script setup lang="ts">
// Storefront province field (profile spec "Saved addresses"): a searchable select on Reka's combobox,
// styled like `TextField` (visible label over a 48 px control with the card radius). The value is the
// province key of `shared/constants/provinces.ts`; the names shown follow the viewer's language.
// Typing filters by the Persian and English names, ignoring ي/ی, ك/ک, the half-space and spaces, so
// «خراسان» finds all three Khorasans; options sort alphabetically in the viewer's language; arrow keys
// and Enter work as in any combobox; empty shows the "Choose a province" placeholder. Opening the
// list always shows every province until the person types. A click opens the list; focus alone does not,
// so a form that moves focus here to flag an error does not pop the list open over the dialog (Escape
// would then close the list before the dialog); typing and ArrowDown open it from the keyboard.
import { IconCheck, IconChevronDown } from "@tabler/icons-vue";
import { ComboboxAnchor, ComboboxContent, ComboboxEmpty, ComboboxInput, ComboboxItem, ComboboxItemIndicator, ComboboxPortal, ComboboxRoot, ComboboxTrigger, ComboboxViewport } from "reka-ui";
import type { HTMLAttributes } from "vue";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { filterProvinces, isProvinceKey, provinceName } from "~~/shared/utils/provinces";

defineOptions({ inheritAttrs: false });

const props = withDefaults(
  defineProps<{
    label: string;
    modelValue?: string;
    placeholder: string;
    emptyLabel: string;
    id?: string;
    name?: string;
    error?: string;
    readonly?: boolean;
    class?: HTMLAttributes["class"];
  }>(),
  { modelValue: "", id: undefined, name: undefined, error: undefined, readonly: false, class: undefined },
);
const emit = defineEmits<{ "update:modelValue": [value: string]; blur: [] }>();
const attrs = useAttrs();

const { locale } = useI18n();
const lang = computed(() => (locale.value === "en" ? "en" : "fa"));
const generatedId = useId();
const inputId = computed(() => props.id ?? `field-${generatedId}`);
const messageId = computed(() => (props.error ? `${inputId.value}-error` : undefined));

const open = ref(false);
const query = ref("");
const options = computed(() => filterProvinces(query.value, lang.value));
const selected = computed<string | undefined>({
  get: () => (isProvinceKey(props.modelValue) ? props.modelValue : undefined),
  set: (key) => {
    emit("update:modelValue", key ?? "");
    query.value = "";
  },
});
watch(open, (isOpen) => {
  if (!isOpen) query.value = "";
});
const display = (key: unknown) => (typeof key === "string" && key !== "" ? provinceName(key, lang.value) : "");

const controlClass =
  "border-shop-line bg-shop-surface text-shop-ink placeholder:text-shop-muted focus-within:border-shop-ring focus-within:ring-shop-ring/30 rounded-shop-card flex h-12 w-full items-center border px-4 focus-within:ring-2 data-invalid:border-shop-destructive data-invalid:ring-shop-destructive/20 data-readonly:bg-shop-soft";
</script>

<template>
  <div data-slot="province-select" :class="cn('flex min-w-0 flex-col gap-2', props.class)">
    <Label :for="inputId" class="text-shop-muted text-[13px] leading-none font-normal">{{ label }}</Label>
    <ComboboxRoot v-model="selected" v-model:open="open" ignore-filter :disabled="readonly" :name="name" class="relative">
      <ComboboxAnchor data-slot="province-select-control" :data-invalid="error ? '' : undefined" :data-readonly="readonly ? '' : undefined" :class="controlClass">
        <ComboboxInput
          v-bind="attrs"
          :id="inputId"
          :display-value="display"
          :placeholder="placeholder"
          :aria-invalid="error ? 'true' : undefined"
          :aria-describedby="messageId"
          :readonly="readonly"
          autocomplete="off"
        :aria-activedescendant="open ? undefined : null"
          dir="auto"
          class="placeholder:text-shop-muted h-full min-w-0 flex-1 bg-transparent text-base outline-none md:text-sm"
          @input="query = ($event.target as HTMLInputElement).value"
          @click="open = true"
          @blur="emit('blur')"
        />
        <ComboboxTrigger :aria-label="label" tabindex="-1" class="text-shop-muted -me-1 flex size-8 shrink-0 items-center justify-center">
          <IconChevronDown class="size-4" aria-hidden="true" />
        </ComboboxTrigger>
      </ComboboxAnchor>
      <ComboboxPortal>
        <ComboboxContent
          data-slot="province-select-content"
          position="popper"
          :side-offset="6"
          class="bg-shop-popover text-shop-popover-foreground border-shop-line shadow-shop-lg rounded-shop-card z-[60] max-h-64 w-(--reka-combobox-trigger-width) min-w-48 overflow-y-auto border p-1 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0"
        >
          <ComboboxViewport>
            <ComboboxEmpty data-slot="province-select-empty" class="text-shop-muted px-3 py-2 text-sm">{{ emptyLabel }}</ComboboxEmpty>
            <ComboboxItem
              v-for="province in options"
              :key="province.key"
              :value="province.key"
              :text-value="province[lang]"
              data-slot="province-select-option"
              :data-key="province.key"
              class="data-highlighted:bg-shop-soft rounded-lg relative flex cursor-pointer items-center gap-2 px-3 py-2 text-sm outline-none select-none"
            >
              <span class="flex-1">{{ province[lang] }}</span>
              <ComboboxItemIndicator><IconCheck class="size-4" aria-hidden="true" /></ComboboxItemIndicator>
            </ComboboxItem>
          </ComboboxViewport>
        </ComboboxContent>
      </ComboboxPortal>
    </ComboboxRoot>
    <p v-if="error" :id="messageId" data-slot="province-select-error" class="text-shop-destructive text-[13px] leading-snug">{{ error }}</p>
  </div>
</template>
