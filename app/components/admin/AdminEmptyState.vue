<script setup lang="ts">
import type { Component } from "vue";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { ADMIN_NAV_HUES, ADMIN_TINT_CLASS, DEFAULT_ADMIN_HUE } from "~/components/admin/admin-nav-icons";
import { useAdminNav } from "~/composables/admin/useAdminNav";

// The empty state of an admin list that has no records at all: no table, no search and no header
// button, just one Card with the section's menu icon, "No <things> yet", a line of explanation, an
// optional requirements list (default slot) and the create button (`actions` slot) below it. The card
// is tinted in the hue of the section it belongs to (or the `hue` given); saturation, lightness and
// opacity are shared (see `ADMIN_TINT_CLASS`).
const props = withDefaults(defineProps<{ icon?: Component; title: string; description: string; hue?: number }>(), { hue: undefined });
const { current } = useAdminNav();
const tint = computed(() => props.hue ?? (current.value ? ADMIN_NAV_HUES[current.value.key] : undefined) ?? DEFAULT_ADMIN_HUE);
</script>

<template>
  <Card
    :class="cn(ADMIN_TINT_CLASS, 'mx-auto mt-10 w-full border-transparent shadow-[0px_60px_25px_-30px_rgb(0_0_0/10%)] sm:max-w-xl')"
    :style="{ '--admin-hue': `${tint}deg` }"
    data-slot="admin-empty-state"
  >
    <CardContent
      class="flex flex-col items-center gap-3 px-6 py-16 text-center"
    >
      <div
        class="bg-muted text-muted-foreground mb-2 flex size-16 items-center justify-center rounded-2xl mix-blend-hard-light"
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
