<script setup lang="ts">
// Admin province field (admin-orders spec "Correct delivery details"): the same searchable select as the
// storefront's, on shadcn tokens. The value is the province key; the names follow the admin's language.
// Typing filters by the Persian and English names (ي/ی, ك/ک, half-space and spaces ignored); options sort
// alphabetically in the admin's language; arrow keys and Enter work; empty shows "Choose a province".
import { CheckIcon, ChevronDownIcon } from "@lucide/vue";
import { ComboboxAnchor, ComboboxContent, ComboboxEmpty, ComboboxInput, ComboboxItem, ComboboxItemIndicator, ComboboxPortal, ComboboxRoot, ComboboxTrigger, ComboboxViewport } from "reka-ui";
import { cn } from "@/lib/utils";
import { filterProvinces, isProvinceKey, provinceName } from "~~/shared/utils/provinces";

defineOptions({ inheritAttrs: false });

const props = withDefaults(defineProps<{ modelValue?: string; placeholder: string; emptyLabel: string; id: string; invalid?: boolean }>(), { modelValue: "", invalid: false });
const emit = defineEmits<{ "update:modelValue": [value: string] }>();
const attrs = useAttrs();

const { locale } = useI18n();
const lang = computed(() => (locale.value === "en" ? "en" : "fa"));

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
</script>

<template>
  <ComboboxRoot v-model="selected" v-model:open="open" ignore-filter class="relative">
    <ComboboxAnchor
      data-slot="province-select-control"
      :class="cn('dark:bg-input/30 border-input focus-within:border-ring focus-within:ring-ring/50 flex h-9 w-full items-center rounded-md border bg-transparent ps-2.5 pe-1 shadow-xs focus-within:ring-3', invalid && 'border-destructive ring-destructive/20 ring-3')"
    >
      <ComboboxInput
        v-bind="attrs"
        :id="id"
        :display-value="display"
        :placeholder="placeholder"
        :aria-invalid="invalid ? 'true' : undefined"
        autocomplete="off"
        :aria-activedescendant="open ? undefined : null"
        dir="auto"
        class="placeholder:text-muted-foreground/70 h-full min-w-0 flex-1 bg-transparent text-base outline-none md:text-sm"
        @input="query = ($event.target as HTMLInputElement).value"
        @focus="open = true"
      />
      <ComboboxTrigger tabindex="-1" :aria-label="placeholder" class="text-muted-foreground flex size-7 shrink-0 items-center justify-center">
        <ChevronDownIcon class="size-4" aria-hidden="true" />
      </ComboboxTrigger>
    </ComboboxAnchor>
    <ComboboxPortal>
      <ComboboxContent
        data-slot="province-select-content"
        position="popper"
        :side-offset="4"
        class="bg-popover text-popover-foreground ring-foreground/10 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0 z-[60] max-h-64 w-(--reka-combobox-trigger-width) min-w-36 overflow-y-auto rounded-md p-1 shadow-md ring-1"
      >
        <ComboboxViewport>
          <ComboboxEmpty data-slot="province-select-empty" class="text-muted-foreground px-2 py-1.5 text-sm">{{ emptyLabel }}</ComboboxEmpty>
          <ComboboxItem
            v-for="province in options"
            :key="province.key"
            :value="province.key"
            :text-value="province[lang]"
            data-slot="province-select-option"
            :data-key="province.key"
            class="data-highlighted:bg-accent data-highlighted:text-accent-foreground relative flex cursor-default items-center gap-2 rounded-sm py-1.5 ps-2 pe-8 text-sm outline-hidden select-none"
          >
            <span class="flex-1">{{ province[lang] }}</span>
            <ComboboxItemIndicator class="absolute end-2 flex size-4 items-center justify-center"><CheckIcon class="size-4" aria-hidden="true" /></ComboboxItemIndicator>
          </ComboboxItem>
        </ComboboxViewport>
      </ComboboxContent>
    </ComboboxPortal>
  </ComboboxRoot>
</template>
