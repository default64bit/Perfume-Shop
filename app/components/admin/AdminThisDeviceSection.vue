<script setup lang="ts">
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import AdminPushHereCard from "~/components/admin/AdminPushHereCard.vue";
import { useAdminInstall } from "~/composables/admin/useAdminInstall";
import { useAdminSoundPreference } from "~/composables/admin/useAdminSoundPreference";

// "This device" on the Notification settings page (admin-notifications spec "Notification settings page"): choices
// about this browser on this computer only. Every control applies at once and is stored in the browser, never in
// the Save form. Rows are independent cards in the order the spec lists them (Push here, Sound, Install); Push here
// and Install are cards of their own and never touch the Sound card.
const { t } = useI18n();
const sound = useAdminSoundPreference();
const install = useAdminInstall();
</script>

<template>
  <section class="grid gap-4" data-slot="this-device" aria-labelledby="this-device-title">
    <div class="grid gap-1">
      <h2 id="this-device-title" class="text-lg font-semibold">{{ t("admin.account.notifications.device.title") }}</h2>
      <p class="text-muted-foreground text-sm">{{ t("admin.account.notifications.device.help") }}</p>
    </div>

    <!-- Push here: this browser's push (hidden when push is not configured in this shop). -->
    <AdminPushHereCard />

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

    <!-- Install: the button after `beforeinstallprompt`, else the address-bar hint, "Installed app" when standalone, nothing on iOS or where unsupported. -->
    <Card v-if="install.state.value !== 'hidden'" data-slot="device-install" :data-state="install.state.value" role="group" aria-labelledby="device-install-title">
      <CardHeader>
        <CardTitle id="device-install-title" class="text-base">{{ t("admin.account.notifications.device.install.title") }}</CardTitle>
        <CardDescription>{{ t("admin.account.notifications.device.install.help") }}</CardDescription>
      </CardHeader>
      <CardContent class="flex items-center gap-4">
        <Button v-if="install.state.value === 'prompt'" data-slot="device-install-button" type="button" @click="install.install()">{{ t("admin.account.notifications.device.install.button") }}</Button>
        <p v-else-if="install.state.value === 'installed'" data-slot="device-install-installed" class="text-sm font-medium">{{ t("admin.account.notifications.device.install.installed") }}</p>
        <p v-else data-slot="device-install-hint" class="text-muted-foreground text-sm">{{ t("admin.account.notifications.device.install.hint") }}</p>
      </CardContent>
    </Card>
  </section>
</template>
