<script setup lang="ts">
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useAdminSoundPreference } from "~/composables/admin/useAdminSoundPreference";

// "This device" on the Notification settings page (admin-notifications spec "Notification settings page"): choices
// about this browser on this computer only. Every control applies at once and is stored in the browser, never in
// the Save form. Rows are independent cards in the order the spec lists them (Push here, Sound, Install); the Push
// here (#440) and Install (#437) slices add their own card at the marked place and never touch the Sound card.
const { t } = useI18n();
const sound = useAdminSoundPreference();
</script>

<template>
  <section class="grid gap-4" data-slot="this-device" aria-labelledby="this-device-title">
    <div class="grid gap-1">
      <h2 id="this-device-title" class="text-lg font-semibold">{{ t("admin.account.notifications.device.title") }}</h2>
      <p class="text-muted-foreground text-sm">{{ t("admin.account.notifications.device.help") }}</p>
    </div>

    <!-- Extension point: Push here (#440) goes above the Sound card. -->

    <Card data-slot="device-sound" role="group" aria-labelledby="device-sound-title">
      <CardHeader>
        <CardTitle id="device-sound-title" class="text-base">{{ t("admin.account.notifications.device.sound.title") }}</CardTitle>
        <CardDescription>{{ t("admin.account.notifications.device.sound.help") }}</CardDescription>
      </CardHeader>
      <CardContent class="flex items-center justify-between gap-4">
        <Label for="device-sound-switch" class="text-sm">{{ t("admin.account.notifications.device.sound.label") }}</Label>
        <Switch id="device-sound-switch" v-model="sound" />
      </CardContent>
    </Card>

    <!-- Extension point: Install (#437) goes below the Sound card. -->
  </section>
</template>
