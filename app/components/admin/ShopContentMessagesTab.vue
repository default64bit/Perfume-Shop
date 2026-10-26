<script setup lang="ts">
import { useDebounceFn } from "@vueuse/core";
import { h } from "vue";
import type { ColumnDef } from "@tanstack/vue-table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DataTable, DataTableEmpty, type DataTableFeatures } from "@/components/ui/data-table";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import AdminSearchInput from "~/components/admin/AdminSearchInput.vue";
import { useAdminContactMessagesList } from "~/composables/admin/useAdminContactMessages";
import { CONTACT_MESSAGE_STATUSES } from "~~/shared/constants/database-enums";
import { ADMIN_PAGE_SIZE } from "~~/shared/schemas/admin-list";
import type { AdminContactMessageItem } from "~~/shared/schemas/admin-contact-messages";
import { buildMessageListUrlQuery, formatSenderPhone, parseMessageListUrl, type MessageListState } from "~~/shared/utils/contact-message-list";
import { formatDateTime } from "~~/shared/utils/format-date";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";

// The Messages tab (admin-shop-content spec "Messages tab"): the contact messages in a New and a Handled tab, one
// search box, Previous/Next pages, all in the URL (replace). Opening a message comes in its own slice.
const props = defineProps<{ active: boolean }>();
const { t, locale } = useI18n();
const route = useRoute();
const router = useRouter();
const digits = computed(() => (locale.value === "en" ? "en" : "fa"));

// The URL is the single source of the state; every change replaces the history entry and keeps `tab`.
const state = computed(() => parseMessageListUrl(route.query));
const replaceState = (next: MessageListState) => router.replace({ query: { tab: "messages", ...buildMessageListUrlQuery(next) } });
/** A change of status or search starts from page 1. */
const setState = (next: Partial<MessageListState>) => replaceState({ ...state.value, page: 1, ...next });
const clear = () => replaceState({ status: state.value.status, page: 1, message: state.value.message });

const searchText = ref(state.value.q ?? "");
watch(() => state.value.q, (value) => (searchText.value = value ?? ""));
const applySearch = useDebounceFn((value: string) => setState({ q: value.trim() || undefined }), 300);
watch(searchText, (value) => {
  if (props.active && value.trim() !== (state.value.q ?? "")) applySearch(value);
});

const list = useAdminContactMessagesList(state, toRef(props, "active"));
const data = computed(() => list.data.value);
// The table needs a row count for its Previous/Next: the rows up to this page, plus one more while a next page exists.
const rowCount = computed(() => (data.value ? (data.value.page - 1) * ADMIN_PAGE_SIZE + data.value.items.length + (data.value.hasNext ? 1 : 0) : 0));
// A page past the end comes back as the last page: put it in the address.
watch(data, (next) => {
  if (props.active && next && next.page !== state.value.page) replaceState({ ...state.value, page: next.page });
});

const tabLabel = (status: (typeof CONTACT_MESSAGE_STATUSES)[number]) =>
  status === "new" && data.value ? t("admin.shopContent.messages.newCount", { count: toLocaleDigits(String(data.value.counts.new), digits.value) }) : t(`admin.shopContent.messages.tabs.${status}`);

const fullName = (item: AdminContactMessageItem) => [item.givenName, item.familyName].filter(Boolean).join(" ");
const handled = computed(() => state.value.status === "handled");

const columns = computed<ColumnDef<DataTableFeatures, AdminContactMessageItem>[]>(() => {
  const cols: ColumnDef<DataTableFeatures, AdminContactMessageItem>[] = [
    {
      id: "sender",
      header: t("admin.shopContent.messages.columns.sender"),
      cell: ({ row }) => {
        const item = row.original;
        if (item.personalPurgedAt) return h("span", { class: "text-muted-foreground italic", "data-slot": "message-purged" }, t("admin.shopContent.messages.purged"));
        return h("div", { class: "grid gap-0.5", "data-slot": "message-sender" }, [
          h("span", { class: "flex flex-wrap items-center gap-2" }, [
            h("span", { class: "font-medium" }, fullName(item)),
            item.signedIn ? h(Badge, { variant: "secondary" }, () => t("admin.shopContent.messages.signedIn")) : null,
          ]),
          item.phoneE164 ? h("span", { class: "text-muted-foreground text-xs", dir: "ltr" }, formatSenderPhone(item.phoneE164, digits.value)) : null,
        ]);
      },
    },
    {
      id: "message",
      header: t("admin.shopContent.messages.columns.message"),
      cell: ({ row }) => (row.original.excerpt ? h("p", { class: "line-clamp-2 max-w-72 min-w-48 break-words whitespace-pre-line" }, row.original.excerpt) : h("span", { class: "text-muted-foreground" }, "—")),
    },
    { id: "received", header: t("admin.shopContent.messages.columns.received"), cell: ({ row }) => formatDateTime(row.original.createdAt, digits.value) },
  ];
  if (handled.value) {
    cols.push({
      id: "handled",
      header: t("admin.shopContent.messages.columns.handled"),
      cell: ({ row }) => {
        const item = row.original;
        return h("div", { class: "grid gap-0.5" }, [
          h("span", item.handledAt ? formatDateTime(item.handledAt, digits.value) : "—"),
          item.handler ? h("span", { class: "text-muted-foreground text-xs" }, item.handler.name ?? t("admin.shopContent.messages.handlerNoName")) : null,
        ]);
      },
    });
  }
  return cols;
});
</script>

<template>
  <div class="flex flex-col gap-4" data-slot="messages-tab">
    <Tabs :model-value="state.status" class="gap-4" @update:model-value="(value) => setState({ status: String(value) as MessageListState['status'] })">
      <div class="overflow-x-auto">
        <TabsList :aria-label="t('admin.shopContent.messages.tabsLabel')">
          <TabsTrigger v-for="status in CONTACT_MESSAGE_STATUSES" :key="status" :value="status" :data-slot="`messages-tab-${status}`">{{ tabLabel(status) }}</TabsTrigger>
        </TabsList>
      </div>

      <div class="flex w-full flex-wrap items-center gap-2" role="search">
        <AdminSearchInput v-model="searchText" class="max-w-xs min-w-48 flex-1" :aria-label="t('admin.shopContent.messages.searchLabel')" :placeholder="t('admin.shopContent.messages.searchPlaceholder')" />
        <Button v-if="state.q" type="button" variant="ghost" data-slot="messages-clear" @click="clear">{{ t("admin.shopContent.messages.clear") }}</Button>
      </div>

      <TabsContent :value="state.status" class="flex flex-col gap-4">
        <div v-if="list.isError.value && !data" role="alert" data-slot="messages-error" class="flex flex-col items-start gap-3 rounded-lg border p-4">
          <p class="text-sm font-medium">{{ t("admin.shopContent.messages.loadError") }}</p>
          <Button type="button" variant="outline" size="sm" @click="list.refetch()">{{ t("admin.shopContent.retry") }}</Button>
        </div>
        <div v-else-if="!data" class="grid gap-2" data-slot="messages-loading" aria-busy="true">
          <Skeleton v-for="n in 5" :key="n" class="h-14 w-full" />
        </div>
        <div v-else class="overflow-x-auto" :class="list.isPlaceholderData.value ? 'opacity-60' : undefined" data-slot="messages-table">
          <DataTable
            :columns="columns"
            :data="data.items"
            :row-count="rowCount"
            :page-size="ADMIN_PAGE_SIZE"
            :page="state.page"
            :scroll-label="t('admin.shopContent.messages.tableLabel')"
            @update:page="(next: number) => replaceState({ ...state, page: next })"
          >
            <template #empty>
              <DataTableEmpty v-if="state.q" :title="t('admin.shopContent.messages.noResults.title')" :description="t('admin.shopContent.messages.noResults.description')">
                <Button type="button" variant="outline" @click="clear">{{ t("admin.shopContent.messages.clear") }}</Button>
              </DataTableEmpty>
              <DataTableEmpty v-else :title="t(`admin.shopContent.messages.empty.${state.status}`)" description="" />
            </template>
          </DataTable>
        </div>
      </TabsContent>
    </Tabs>
  </div>
</template>
