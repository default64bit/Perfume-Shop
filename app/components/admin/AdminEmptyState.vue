<script setup lang="ts">
import type { Component } from "vue";
import { Card, CardContent } from "@/components/ui/card";

// The empty state of an admin list that has no records at all: no table, no search and no header
// button, just one Card with the section's menu icon, "No <things> yet", a line of explanation, an
// optional requirements list (default slot) and the create button (`actions` slot) below it. Each
// entity passes its own `hue` (degrees) so its card is tinted differently; saturation, lightness and
// opacity are shared.
withDefaults(defineProps<{ icon?: Component; title: string; description: string; hue?: number }>(), { hue: 238 });
</script>

<template>
  <Card
    class="mx-auto mt-10 w-full border-transparent bg-[hsl(var(--empty-hue)_16%_42%/33%)] shadow-[0px_60px_25px_-30px_rgb(0_0_0/10%)] sm:max-w-xl"
    :style="{ '--empty-hue': `${hue}deg` }"
    data-slot="admin-empty-state"
  >
    <CardContent
      class="flex flex-col items-center gap-3 px-6 py-16 text-center"
    >
      <div
        class="bg-muted text-muted-foreground mb-2 flex size-16 items-center justify-center rounded-2xl"
      >
        <component :is="icon" v-if="icon" class="size-8" aria-hidden="true" />
      </div>
      <h2 class="text-base font-semibold">{{ title }}</h2>
      <p class="text-muted-foreground max-w-sm text-sm text-balance">
        {{ description }}
      </p>
      <div v-if="$slots.default" class="mt-2 w-full max-w-sm text-start">
        <slot />
      </div>
      <div v-if="$slots.actions" class="mt-3"><slot name="actions" /></div>
    </CardContent>
  </Card>
</template>
