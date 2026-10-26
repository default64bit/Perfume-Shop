<script setup lang="ts">
import { cleanPriceInput, formatPriceInput } from "~/utils/product-form";

// A whole-Toman field inside an `InputGroup`: shows `2,400,000` while the model stays the plain digits
// (`2400000`). Anything that is not a digit is dropped, Persian digits included, and the caret stays
// after the same digit it was after before the separators were re-inserted.
const props = defineProps<{ modelValue?: string }>();
const emit = defineEmits<{ "update:modelValue": [value: string] }>();

function onInput(event: Event) {
  const input = event.target as HTMLInputElement;
  const caret = input.selectionStart ?? input.value.length;
  const digitsBeforeCaret = cleanPriceInput(input.value.slice(0, caret)).length;
  const digits = cleanPriceInput(input.value);
  const shown = formatPriceInput(digits);
  input.value = shown;
  let position = 0;
  for (let seen = 0; position < shown.length && seen < digitsBeforeCaret; position++) if (shown[position] !== ",") seen++;
  input.setSelectionRange(position, position);
  emit("update:modelValue", digits);
}
</script>

<template>
  <input
    data-slot="input-group-control"
    type="text"
    dir="ltr"
    inputmode="numeric"
    autocomplete="off"
    :value="formatPriceInput(props.modelValue ?? '')"
    class="dark:bg-transparent border-0 bg-transparent h-9 flex-1 w-full min-w-0 rounded-none px-2.5 py-1 text-base shadow-xs outline-none ring-0 placeholder:text-muted-foreground/70 disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 md:text-sm"
    @input="onInput"
  >
</template>
