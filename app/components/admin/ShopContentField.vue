<script setup lang="ts">
import { Label } from "@/components/ui/label";

// One labelled control of the Shop content forms: label, the control (default slot, which receives the
// `aria-describedby` and invalid state to bind), an optional help line and an error announced to assistive technology.
const props = defineProps<{ id: string; label: string; help?: string; error?: string }>();
const describedBy = computed(() => [props.help ? `${props.id}-help` : null, props.error ? `${props.id}-error` : null].filter(Boolean).join(" ") || undefined);
</script>

<template>
  <div class="grid content-start gap-1.5">
    <Label :for="id">{{ label }}</Label>
    <slot :described-by="describedBy" :invalid="Boolean(error)" />
    <p v-if="help" :id="`${id}-help`" class="text-muted-foreground text-sm">{{ help }}</p>
    <p v-if="error" :id="`${id}-error`" class="text-destructive text-sm" role="alert">{{ error }}</p>
  </div>
</template>
