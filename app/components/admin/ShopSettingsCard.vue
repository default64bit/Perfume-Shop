<script setup lang="ts">
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";

// The frame of one Shop settings card (admin-shop-settings spec "Page and cards"): title, status badge,
// the fields, the last editor, and its own Save. A card the admin may not edit has no Save and says so.
// `stale` is the "someone else changed these settings" notice, shown until the next edit.
defineProps<{
  id: string;
  title: string;
  description: string;
  badge: string;
  badgeVariant: "secondary" | "outline" | "destructive";
  canEdit: boolean;
  dirty: boolean;
  saving: boolean;
  stale: boolean;
  lastChanged: string | null;
}>();
defineEmits<{ save: [] }>();
const { t } = useI18n();
</script>

<template>
  <Card :data-slot="`shop-settings-${id}`" :aria-labelledby="`shop-settings-${id}-title`" role="group">
    <CardHeader>
      <div class="flex flex-wrap items-center justify-between gap-2">
        <CardTitle :id="`shop-settings-${id}-title`" class="text-base">{{ title }}</CardTitle>
        <Badge :variant="badgeVariant" data-slot="status-badge">{{ badge }}</Badge>
      </div>
      <CardDescription>{{ description }}</CardDescription>
    </CardHeader>
    <form novalidate @submit.prevent="$emit('save')">
      <CardContent class="grid gap-4">
        <p v-if="stale" role="alert" class="text-sm font-medium" data-slot="stale-notice">{{ t("admin.shopSettings.stale") }}</p>
        <slot />
      </CardContent>
      <CardFooter class="mt-4 flex flex-wrap items-center justify-between gap-2">
        <p class="text-muted-foreground text-xs" data-slot="last-changed">{{ lastChanged ?? "" }}</p>
        <Button v-if="canEdit" type="submit" :disabled="!dirty || saving">{{ saving ? t("admin.shopSettings.saving") : t("admin.shopSettings.save") }}</Button>
        <p v-else class="text-muted-foreground text-sm" data-slot="read-only">{{ t("admin.shopSettings.readOnly") }}</p>
      </CardFooter>
    </form>
  </Card>
</template>
