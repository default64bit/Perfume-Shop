<script setup lang="ts">
import { IconBell } from "@tabler/icons-vue";
import { toast } from "vue-sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import AdminThisDeviceSection from "~/components/admin/AdminThisDeviceSection.vue";
import { useAdminBreadcrumbs } from "~/composables/admin/useAdminBreadcrumbs";
import { useAdminPush, useAdminPushDevices, useRemovePushDevice } from "~/composables/admin/useAdminPush";
import { useAdminNotificationSettings, useSaveNotificationSettings } from "~/composables/admin/useAdminNotificationSettings";
import { LOCALES, type Locale } from "~~/shared/constants/database-enums";
import type { ChannelSettings } from "~~/shared/schemas/admin-notification-settings";
import { parseApiError } from "~~/shared/utils/api-error-client";
import { formatDateTime } from "~~/shared/utils/format-date";

// The admin's own notification settings (admin-notifications spec "Notification settings page"), in two sections:
// "Your account" (one card per registered external channel and the message language they all use; saved together) and
// "This device" (choices about this browser only, each applied at once, so they sit outside the Save form). The inbox itself cannot be turned off, so it has
// no card. Any admin may open it; it shows and changes only their own choices.
definePageMeta({});

const { t, locale } = useI18n();
const localePath = useLocalePath();
const digits = computed(() => (locale.value === "en" ? "en" : "fa"));
useHead({ title: () => t("admin.account.notifications.title") });
useAdminBreadcrumbs([{ labelKey: "admin.nav.items.dashboard", to: localePath("/admin") }, { labelKey: "admin.account.notifications.title" }]);

const query = useAdminNotificationSettings();
const save = useSaveNotificationSettings();
const settings = computed(() => query.data.value);

// The edits in progress; the saved values come from the server and replace them after a save.
const enabled = ref<Record<string, boolean>>({});
const messageLocale = ref<Locale>("fa");
watch(
  settings,
  (value) => {
    if (!value) return;
    enabled.value = Object.fromEntries(value.channels.map((channel) => [channel.key, channel.enabled]));
    messageLocale.value = value.locale;
  },
  { immediate: true },
);
const visibleChannels = computed(() => settings.value?.channels ?? []);

// Browser push also lists the admin's devices; each other device can be removed at once (not part of Save).
const push = useAdminPush();
const pushChannel = computed(() => settings.value?.channels.find((channel) => channel.key === "push"));
const devicesWanted = computed(() => Boolean(pushChannel.value) && !["not_configured", "disabled"].includes(pushChannel.value!.availability));
const devices = useAdminPushDevices(devicesWanted);
const removeDevice = useRemovePushDevice();
const removing = ref<string | null>(null);
const lastNotified = (value: string | null) => (value ? t("admin.account.notifications.push.devices.lastNotified", { time: formatDateTime(value, digits.value) }) : t("admin.account.notifications.push.devices.never"));
async function onRemove(id: string) {
  if (removing.value) return;
  removing.value = id;
  try {
    await removeDevice.mutateAsync(id);
    toast.success(t("admin.account.notifications.push.devices.removed"));
  } catch (failed) {
    if (![401, 403].includes(parseApiError(failed).status ?? 0)) toast.error(t("admin.account.notifications.push.devices.removeFailed"));
  } finally {
    removing.value = null;
  }
}
const dirty = computed(() => Boolean(settings.value) && (messageLocale.value !== settings.value!.locale || settings.value!.channels.some((channel) => enabled.value[channel.key] !== channel.enabled)));

/** Which of the card's four states a channel is in. */
function stateOf(channel: ChannelSettings): "connected" | "notConnected" | "unavailable" | "degraded" {
  if (channel.availability === "not_configured" || channel.availability === "disabled") return "unavailable";
  if (channel.availability === "degraded") return "degraded";
  return channel.connected ? "connected" : "notConnected";
}
const badgeOf = (channel: ChannelSettings) => ({ connected: t("admin.account.notifications.badge.connected"), notConnected: t("admin.account.notifications.badge.notConnected"), unavailable: t("admin.account.notifications.badge.unavailable"), degraded: t("admin.account.notifications.badge.degraded") })[stateOf(channel)];

async function submit() {
  if (!settings.value || !dirty.value || save.isPending.value) return;
  try {
    await save.mutateAsync({ channels: Object.fromEntries(settings.value.channels.map((channel) => [channel.key, enabled.value[channel.key]])) as never, locale: messageLocale.value });
    toast.success(t("admin.account.notifications.saved"));
  } catch (failed) {
    if (![401, 403].includes(parseApiError(failed).status ?? 0)) toast.error(t("admin.account.notifications.saveFailed"));
  }
}
</script>

<template>
  <AdminPageHeader :title="t('admin.account.notifications.title')" :icon="IconBell">
    <div class="mx-auto grid w-full max-w-3xl gap-4">
      <p class="text-muted-foreground text-sm" data-slot="inbox-note">{{ t("admin.account.notifications.inboxNote") }}</p>

      <section class="grid gap-4" data-slot="your-account" aria-labelledby="your-account-title">
        <div class="grid gap-1">
          <h2 id="your-account-title" class="text-lg font-semibold">{{ t("admin.account.notifications.account.title") }}</h2>
          <p class="text-muted-foreground text-sm">{{ t("admin.account.notifications.account.help") }}</p>
        </div>
        <div v-if="query.isError.value && !settings" class="grid justify-items-start gap-2 rounded-lg border p-4 text-sm" role="alert">
          <p>{{ t("admin.account.notifications.loadError") }}</p>
          <Button type="button" variant="outline" size="sm" @click="query.refetch()">{{ t("admin.shell.retry") }}</Button>
        </div>
        <div v-else-if="!settings" class="grid gap-4" aria-busy="true" data-slot="loading">
          <Skeleton class="h-40 w-full rounded-xl" />
          <Skeleton class="h-28 w-full rounded-xl" />
        </div>
        <form v-else class="grid gap-4" data-slot="your-account-form" novalidate @submit.prevent="submit">
          <Card v-for="channel in visibleChannels" :key="channel.key" :data-slot="`channel-${channel.key}`" role="group" :aria-labelledby="`channel-${channel.key}-title`">
            <CardHeader>
              <div class="flex flex-wrap items-center justify-between gap-2">
                <CardTitle :id="`channel-${channel.key}-title`" class="text-base">{{ t(`admin.account.notifications.channels.${channel.key}`) }}</CardTitle>
                <Badge :variant="stateOf(channel) === 'connected' ? 'secondary' : 'outline'" data-slot="channel-state">{{ badgeOf(channel) }}</Badge>
              </div>
              <CardDescription v-if="stateOf(channel) === 'unavailable'">{{ t("admin.account.notifications.unavailable") }}</CardDescription>
              <CardDescription v-else-if="stateOf(channel) === 'degraded'">{{ t("admin.account.notifications.degraded", { time: channel.since ? formatDateTime(channel.since, digits) : "" }) }}</CardDescription>
              <CardDescription v-else-if="stateOf(channel) === 'notConnected' && channel.key !== 'push'">{{ t("admin.account.notifications.notConnected") }}</CardDescription>
            </CardHeader>
            <CardContent v-if="channel.key === 'push' || channel.connected || stateOf(channel) !== 'notConnected'" class="flex items-center justify-between gap-4">
              <Label :for="`channel-${channel.key}-switch`" class="text-sm">{{ t(`admin.account.notifications.send.${channel.key}`) }}</Label>
              <Switch :id="`channel-${channel.key}-switch`" v-model="enabled[channel.key]" :disabled="stateOf(channel) === 'unavailable' || save.isPending.value" />
            </CardContent>
            <CardContent v-else-if="channel.connectUrl">
              <Button as-child variant="outline">
                <a :href="channel.connectUrl" target="_blank" rel="noopener noreferrer">{{ t("admin.account.notifications.connect") }}</a>
              </Button>
            </CardContent>
            <CardContent v-if="channel.key === 'push' && stateOf(channel) !== 'unavailable'" class="grid gap-2" data-slot="push-devices">
              <h3 id="push-devices-title" class="text-sm font-medium">{{ t("admin.account.notifications.push.devices.title") }}</h3>
              <p v-if="devices.isError.value" class="text-muted-foreground text-sm" role="alert">{{ t("admin.account.notifications.push.devices.loadError") }}</p>
              <Skeleton v-else-if="devices.isPending.value" class="h-10 w-full" aria-busy="true" />
              <p v-else-if="!devices.data.value?.length" class="text-muted-foreground text-sm" data-slot="push-devices-empty">{{ t("admin.account.notifications.push.devices.empty") }}</p>
              <ul v-else class="grid gap-2" aria-labelledby="push-devices-title">
                <li v-for="device in devices.data.value" :key="device.id" class="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3" data-slot="push-device" :data-this-browser="device.id === push.thisDeviceId.value ? 'true' : undefined">
                  <div class="grid gap-0.5 text-sm">
                    <span class="font-medium">{{ device.deviceLabel }}<span v-if="device.id === push.thisDeviceId.value" class="text-muted-foreground ms-1 font-normal" data-slot="push-device-this">{{ t("admin.account.notifications.push.devices.thisBrowser") }}</span></span>
                    <span class="text-muted-foreground">{{ lastNotified(device.lastSuccessAt) }}</span>
                  </div>
                  <Button v-if="device.id !== push.thisDeviceId.value" type="button" variant="outline" size="sm" data-slot="push-device-remove" :aria-label="t('admin.account.notifications.push.devices.removeLabel', { device: device.deviceLabel })" :disabled="removing !== null" @click="onRemove(device.id)">
                    {{ t("admin.account.notifications.push.devices.remove") }}
                  </Button>
                  <span v-else class="text-muted-foreground text-xs">{{ t("admin.account.notifications.push.devices.thisBrowserHelp") }}</span>
                </li>
              </ul>
            </CardContent>
          </Card>

          <Card data-slot="message-language" role="group" aria-labelledby="message-language-title">
            <CardHeader>
              <CardTitle id="message-language-title" class="text-base">{{ t("admin.account.notifications.language.title") }}</CardTitle>
              <CardDescription>{{ t("admin.account.notifications.language.help") }}</CardDescription>
            </CardHeader>
            <CardContent>
              <Select v-model="messageLocale" :disabled="save.isPending.value">
                <SelectTrigger class="w-48" :aria-label="t('admin.account.notifications.language.title')"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem v-for="option in LOCALES" :key="option" :value="option">{{ t(`language.options.${option}.name`) }}</SelectItem>
                </SelectContent>
              </Select>
            </CardContent>
          </Card>

          <div class="flex justify-end">
            <Button type="submit" :disabled="!dirty || save.isPending.value">{{ save.isPending.value ? t("admin.account.notifications.saving") : t("admin.account.notifications.save") }}</Button>
          </div>
        </form>
      </section>

      <AdminThisDeviceSection />
    </div>
  </AdminPageHeader>
</template>
