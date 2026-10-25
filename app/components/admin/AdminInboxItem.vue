<script setup lang="ts">
import { IconDots } from "@tabler/icons-vue";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { INBOX_TYPE_ICONS } from "~/components/admin/inbox-icons";
import { useInboxMutations } from "~/composables/admin/useAdminInbox";
import type { InboxItem } from "~~/shared/schemas/admin-notifications";
import { renderAttentionText } from "~~/shared/utils/attention-message";
import { formatDateTime } from "~~/shared/utils/format-date";
import { localizedPath } from "~~/shared/utils/locale-path";
import { formatRelativeTime } from "~~/shared/utils/relative-time";

// One inbox item, shared by the bell's Popover and the Notifications page (admin-notifications spec "What an
// item shows"): type icon, the title in the admin's locale, a relative time with the exact time in a tooltip, an
// Open or Done badge, an unread dot; a done item is dimmed by a muted title and icon, never by opacity, which would fail contrast. Clicking marks it read and opens its link; the menu toggles read state.
const props = defineProps<{ item: InboxItem }>();
const emit = defineEmits<{ navigate: [] }>();

const { t, locale } = useI18n();
const digits = computed(() => (locale.value === "en" ? "en" : "fa"));
const { markRead, markUnread } = useInboxMutations();

const title = computed(() => renderAttentionText(props.item.type, props.item.tokens, digits.value));
const done = computed(() => props.item.resolvedAt !== null);
const href = computed(() => localizedPath(props.item.link, digits.value));
const relative = computed(() => formatRelativeTime(props.item.createdAt, new Date(), digits.value));
const exact = computed(() => formatDateTime(props.item.createdAt, digits.value));

// The link opens right away; the read mark is a best-effort side effect that never blocks navigation.
function open() {
  if (!props.item.read) markRead.mutate(props.item.id);
  emit("navigate");
}
const toggleRead = () => (props.item.read ? markUnread.mutate(props.item.id) : markRead.mutate(props.item.id));
</script>

<template>
  <li data-slot="inbox-item" :data-read="item.read" :data-done="done" :class="cn('flex items-start gap-2 px-3 py-2.5', done && 'bg-muted/30')">
    <NuxtLink :to="href" class="focus-visible:ring-ring flex min-w-0 flex-1 items-start gap-3 rounded-md outline-none focus-visible:ring-2" @click="open">
      <span :class="cn('bg-muted text-muted-foreground mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg', done && 'opacity-60')">
        <component :is="INBOX_TYPE_ICONS[item.type]" class="size-4" aria-hidden="true" />
      </span>
      <span class="grid min-w-0 gap-1">
        <span :class="cn('text-sm', !item.read && 'font-semibold', done && 'text-muted-foreground')" data-slot="inbox-title">{{ title }}</span>
        <span class="flex flex-wrap items-center gap-2">
          <Tooltip>
            <TooltipTrigger as-child>
              <time :datetime="item.createdAt" class="text-muted-foreground text-xs" data-slot="inbox-time">{{ relative }}</time>
            </TooltipTrigger>
            <TooltipContent>{{ exact }}</TooltipContent>
          </Tooltip>
          <Badge :variant="done ? 'secondary' : 'outline'" data-slot="inbox-state">{{ done ? t("admin.notifications.done") : t("admin.notifications.open") }}</Badge>
        </span>
      </span>
      <span v-if="!item.read" class="bg-primary mt-2 size-2 shrink-0 rounded-full" data-slot="inbox-unread-dot" role="img" :aria-label="t('admin.notifications.unreadDot')" />
    </NuxtLink>
    <DropdownMenu>
      <DropdownMenuTrigger as-child>
        <Button type="button" variant="ghost" size="icon-sm" :aria-label="t('admin.notifications.actions', { title })">
          <IconDots aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem data-slot="inbox-toggle-read" @select="toggleRead">{{ item.read ? t("admin.notifications.markUnread") : t("admin.notifications.markRead") }}</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  </li>
</template>
