<script setup lang="ts">
import { IconCopy } from "@tabler/icons-vue";
import { toast } from "vue-sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import type { AdminContactMessageDetail } from "~~/shared/schemas/admin-contact-messages";
import { telHref } from "~~/shared/utils/contact-page";
import { formatSenderPhone } from "~~/shared/utils/contact-message-list";
import { formatDate, formatDateTime } from "~~/shared/utils/format-date";
import { localizedPath } from "~~/shared/utils/locale-path";

// One contact message in a Sheet from the inline-end side (full width below `sm`). The tab owns the open state through
// the `message` URL parameter and passes the message once it has it. The text is rendered as text, never HTML.
const props = defineProps<{
  open: boolean;
  /** The message to show; null while it loads or when it does not exist. */
  message: AdminContactMessageDetail | null;
  loading: boolean;
  /** The id has no message (404). */
  missing: boolean;
  failed: boolean;
  /** A handle request for this message is in flight. */
  busy: boolean;
  /** The viewer may open the admin user page. */
  canOpenUser: boolean;
}>();
const emit = defineEmits<{ close: []; retry: []; handle: []; "close-auto-focus": [event: Event] }>();

const { t, locale } = useI18n();
const digits = computed(() => (locale.value === "en" ? "en" : "fa"));
const dash = computed(() => t("admin.reviews.sheet.none"));
const purged = computed(() => Boolean(props.message?.personalPurgedAt));
const name = computed(() => (props.message ? [props.message.givenName, props.message.familyName].filter(Boolean).join(" ") : ""));
// Handled messages and purged ones have no action.
const canHandle = computed(() => props.message?.status === "new" && !purged.value);

// The copied number is the plain local form in ASCII digits, which is what a phone app or a search box expects.
async function copy(phoneE164: string) {
  try {
    await navigator.clipboard.writeText(formatSenderPhone(phoneE164, "en").replace(/\s/g, ""));
    toast.success(t("admin.shopContent.messages.sheet.copied"));
  } catch {
    toast.error(t("admin.shopContent.messages.sheet.copyFailed"));
  }
}
</script>

<template>
  <Sheet :open="open" @update:open="(value: boolean) => !value && emit('close')">
    <SheetContent class="overflow-y-auto data-[side=end]:w-full data-[side=end]:sm:max-w-md" data-slot="message-sheet" @close-auto-focus="(event: Event) => emit('close-auto-focus', event)">
      <SheetHeader>
        <SheetTitle>{{ t("admin.shopContent.messages.sheet.title") }}</SheetTitle>
        <SheetDescription>{{ t("admin.shopContent.messages.sheet.description") }}</SheetDescription>
      </SheetHeader>

      <div v-if="loading" class="grid gap-3 px-4" aria-busy="true" data-slot="message-loading">
        <Skeleton class="h-6 w-2/3" />
        <Skeleton class="h-24 w-full" />
        <Skeleton class="h-6 w-1/2" />
      </div>
      <p v-else-if="missing" class="px-4 text-sm font-medium" role="status" data-slot="message-missing">{{ t("admin.shopContent.messages.sheet.missing") }}</p>
      <div v-else-if="failed" role="alert" class="mx-4 flex flex-col items-start gap-3 rounded-lg border p-4" data-slot="message-error">
        <p class="text-sm font-medium">{{ t("admin.shopContent.messages.sheet.loadError") }}</p>
        <Button type="button" variant="outline" size="sm" @click="emit('retry')">{{ t("admin.shopContent.retry") }}</Button>
      </div>
      <div v-else-if="message" class="grid gap-4 px-4 pb-4 text-sm" data-slot="message-details">
        <p v-if="purged" class="text-muted-foreground italic" data-slot="message-purged">{{ t("admin.shopContent.messages.sheet.purgedOn", { date: formatDate(message.personalPurgedAt!, digits) }) }}</p>
        <dl class="grid gap-4">
        <template v-if="!purged">
          <div class="grid gap-1">
            <dt class="text-muted-foreground text-xs">{{ t("admin.shopContent.messages.sheet.sender") }}</dt>
            <dd class="flex flex-wrap items-center gap-2">
              <span class="font-medium" data-slot="message-name">{{ name }}</span>
            </dd>
          </div>
          <div v-if="message.phoneE164" class="grid gap-1">
            <dt class="text-muted-foreground text-xs">{{ t("admin.shopContent.messages.sheet.phone") }}</dt>
            <dd class="flex flex-wrap items-center gap-2">
              <a :href="telHref(message.phoneE164)" dir="ltr" class="font-medium hover:underline" data-slot="message-phone">{{ formatSenderPhone(message.phoneE164, digits) }}</a>
              <Button type="button" variant="outline" size="sm" data-slot="message-copy" @click="copy(message.phoneE164)"><IconCopy aria-hidden="true" />{{ t("admin.shopContent.messages.sheet.copy") }}</Button>
            </dd>
          </div>
          <div class="grid gap-1">
            <dt class="text-muted-foreground text-xs">{{ t("admin.shopContent.messages.sheet.text") }}</dt>
            <dd class="break-words whitespace-pre-wrap" data-slot="message-body">{{ message.body }}</dd>
          </div>
          <div v-if="message.signedIn" class="grid gap-1" data-slot="message-signed-in">
            <dt class="text-muted-foreground text-xs">{{ t("admin.shopContent.messages.sheet.account") }}</dt>
            <dd class="flex flex-wrap items-center gap-2">
              <NuxtLink v-if="canOpenUser && message.userId" :to="localizedPath(`/admin/users/${message.userId}`, digits)" class="font-medium hover:underline" data-slot="message-user-link">{{ t("admin.shopContent.messages.signedIn") }}</NuxtLink>
              <Badge v-else variant="secondary">{{ t("admin.shopContent.messages.signedIn") }}</Badge>
            </dd>
          </div>
        </template>
        <div class="grid gap-1">
          <dt class="text-muted-foreground text-xs">{{ t("admin.shopContent.messages.sheet.received") }}</dt>
          <dd>{{ formatDateTime(message.createdAt, digits) }}</dd>
        </div>
        <div class="grid gap-1">
          <dt class="text-muted-foreground text-xs">{{ t("admin.shopContent.messages.sheet.language") }}</dt>
          <dd data-slot="message-language">{{ t(`admin.shopContent.languages.${message.locale}`) }}</dd>
        </div>
        <div v-if="message.status === 'handled'" class="grid gap-1" data-slot="message-handled">
          <dt class="text-muted-foreground text-xs">{{ t("admin.shopContent.messages.sheet.handledBy") }}</dt>
          <dd>{{ message.handler ? (message.handler.name ?? t("admin.shopContent.messages.handlerNoName")) : dash }}, {{ message.handledAt ? formatDateTime(message.handledAt, digits) : dash }}</dd>
        </div>
        </dl>
        <p class="text-muted-foreground text-xs" data-slot="message-retention-note">{{ t("admin.shopContent.messages.sheet.retention") }}</p>
      </div>

      <SheetFooter v-if="message && canHandle" data-slot="message-footer" class="sm:flex-row">
        <Button type="button" :loading="busy" data-slot="message-handle" @click="emit('handle')">{{ t("admin.shopContent.messages.sheet.handle") }}</Button>
      </SheetFooter>
    </SheetContent>
  </Sheet>
</template>
