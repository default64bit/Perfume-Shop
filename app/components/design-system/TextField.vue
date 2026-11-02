<script setup lang="ts">
// Storefront text field (Figma `Checkout field` 105:197): a visible label over a 48 px input with
// the card radius. Composes the shared `ui/input` and `ui/label` primitives and restyles them with
// storefront tokens; every other attribute (`name`, `autocomplete`, `maxlength`, `readonly`,
// `disabled`, `inputmode`, ...) falls through to the `<input>`, so native behaviour is unchanged.
// States: filled, focus, `error` (message + `aria-invalid`, shown in place of the helper), `helper`
// text, disabled, read-only, a `numeric` mode (always left-to-right digits, also inside an RTL page)
// and a trailing `action` slot (for example the phone's "Change" button). The action sits at the
// page's inline-end; a numeric input is always LTR, so on an RTL page its digits right-align and the
// action's room moves to the left, keeping the two apart.
import type { HTMLAttributes } from "vue";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

defineOptions({ inheritAttrs: false });

const props = withDefaults(
  defineProps<{
    label: string;
    modelValue?: string;
    id?: string;
    type?: string;
    error?: string;
    helper?: string;
    numeric?: boolean;
    /** A native `<textarea>` with the same look (the address text); `rows` defaults to 3. */
    multiline?: boolean;
    rows?: number;
    class?: HTMLAttributes["class"];
  }>(),
  { modelValue: "", id: undefined, type: "text", error: undefined, helper: undefined, numeric: false, multiline: false, rows: 3, class: undefined },
);
const emit = defineEmits<{ "update:modelValue": [value: string] }>();
const slots = useSlots();
const attrs = useAttrs();

const generatedId = useId();
const inputId = computed(() => props.id ?? `field-${generatedId}`);
const messageId = computed(() => (props.error ? `${inputId.value}-error` : props.helper ? `${inputId.value}-helper` : undefined));
const describedBy = computed(() => [attrs["aria-describedby"], messageId.value].filter(Boolean).join(" ") || undefined);
const hasAction = computed(() => Boolean(slots.action));
const inputMode = computed(() => (attrs.inputmode as string | undefined) ?? (props.numeric ? "numeric" : undefined));

const fieldClass =
  "border-shop-line bg-shop-surface text-shop-ink placeholder:text-shop-muted focus-visible:border-shop-ring focus-visible:ring-shop-ring/30 aria-invalid:border-shop-destructive aria-invalid:ring-shop-destructive/20 read-only:bg-shop-soft dark:bg-shop-surface dark:read-only:bg-shop-soft dark:aria-invalid:border-shop-destructive dark:aria-invalid:ring-shop-destructive/30 rounded-shop-card px-4 shadow-none focus-visible:ring-2";

const value = computed({
  get: () => props.modelValue,
  set: (next: string | number) => emit("update:modelValue", String(next)),
});
</script>

<template>
  <div data-slot="text-field" :class="cn('flex min-w-0 flex-col gap-2', props.class)">
    <Label :for="inputId" class="text-shop-muted text-[13px] leading-none font-normal">{{ label }}</Label>
    <div data-slot="text-field-control" class="relative">
      <textarea
        v-if="multiline"
        v-bind="attrs"
        :id="inputId"
        :value="modelValue"
        :rows="rows"
        dir="auto"
        :aria-invalid="error ? 'true' : undefined"
        :aria-describedby="describedBy"
        :class="[fieldClass, 'block min-h-24 w-full resize-y border py-3 text-base leading-snug outline-none transition-[color,box-shadow] disabled:cursor-not-allowed disabled:opacity-50 md:text-sm']"
        @input="emit('update:modelValue', ($event.target as HTMLTextAreaElement).value)"
      />
      <Input
        v-else
        v-bind="attrs"
        :id="inputId"
        v-model="value"
        :type="type"
        :dir="numeric ? 'ltr' : 'auto'"
        :inputmode="inputMode"
        :aria-invalid="error ? 'true' : undefined"
        :aria-describedby="describedBy"
        :data-has-action="hasAction || undefined"
        :data-numeric="numeric || undefined"
        :class="[fieldClass, 'h-12 data-has-action:pe-24 data-numeric:rtl:data-has-action:text-right data-numeric:rtl:data-has-action:ps-24 data-numeric:rtl:data-has-action:pe-4']"
      />
      <div v-if="hasAction" data-slot="text-field-action" class="absolute inset-y-0 end-3 flex items-center">
        <slot name="action" />
      </div>
    </div>
    <p v-if="error" :id="messageId" data-slot="text-field-error" class="text-shop-destructive text-[13px] leading-snug">{{ error }}</p>
    <p v-else-if="helper" :id="messageId" data-slot="text-field-helper" class="text-shop-muted text-[13px] leading-snug">{{ helper }}</p>
  </div>
</template>
