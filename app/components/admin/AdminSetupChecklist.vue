<script setup lang="ts">
import { IconCircle, IconCircleCheckFilled } from "@tabler/icons-vue";
import { useQueryClient } from "@tanstack/vue-query";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import BrandFormDialog from "~/components/admin/BrandFormDialog.vue";
import OccasionFormDialog from "~/components/admin/OccasionFormDialog.vue";
import ScentNoteFormDialog from "~/components/admin/ScentNoteFormDialog.vue";
import { adminPrerequisitesKey, useAdminPrerequisites } from "~/composables/admin/useAdminPrerequisites";
import { PREREQUISITES, prerequisiteMessageKey, type Prerequisite, type PrerequisiteRecord } from "~~/shared/constants/admin-prerequisites";
import { localizedPath } from "~~/shared/utils/locale-path";

/**
 * The setup checklist of an empty admin list (admin-setup-checklist spec): what to create first, with
 * an action per item. It is guidance only, never a blocker. A dialog item opens that record's create
 * dialog in place and ticks when it is created; an item the admin may not create is plain text asking
 * another admin. If the status cannot be loaded it shows only a Retry, so the page falls back to its
 * plain empty state.
 */
const props = defineProps<{ record: PrerequisiteRecord }>();
const { t, locale } = useI18n();
const { session } = useAuthSession();
const queryClient = useQueryClient();
const status = useAdminPrerequisites(props.record);

const permissions = computed(() => (session.value?.loggedIn ? (session.value.user?.permissions ?? []) : []));
const items = computed(() => {
  const met = new Map((status.data.value?.items ?? []).map((item) => [item.key, item.met]));
  return PREREQUISITES[props.record].items.map((item) => ({ ...item, met: met.get(item.key) ?? false, canCreate: permissions.value.includes(item.createPermission) }));
});
// The first unmet item that has a button gets the primary style.
const primaryKey = computed(() => items.value.find((item) => !item.met && item.canCreate)?.key);

const open = reactive({ brand: false, "scent-note": false, occasion: false });
const messages = (item: Prerequisite, part: string) => t(`admin.setup.items.${prerequisiteMessageKey(item.key)}.${part}`);
const refresh = () => queryClient.invalidateQueries({ queryKey: adminPrerequisitesKey });
const routeFor = (path: string) => localizedPath(path, locale.value === "en" ? "en" : "fa");
</script>

<template>
  <div data-slot="setup-checklist">
    <div v-if="status.isError.value && !status.data.value" class="flex flex-col items-center gap-2 text-center" role="alert">
      <p class="text-muted-foreground text-sm">{{ t("admin.setup.loadError") }}</p>
      <Button type="button" variant="outline" size="sm" @click="status.refetch()">{{ t("admin.setup.retry") }}</Button>
    </div>
    <div v-else-if="status.isPending.value" class="grid gap-2" aria-busy="true"><Skeleton v-for="n in 4" :key="n" class="h-8 w-full" /></div>
    <section v-else :aria-label="t('admin.setup.title')" class="grid gap-2">
      <h3 class="text-sm font-medium">{{ t("admin.setup.title") }}</h3>
      <p class="text-muted-foreground text-xs">{{ t("admin.setup.description") }}</p>
      <ul class="mt-1 grid gap-2">
        <li v-for="item in items" :key="item.key" class="flex items-center gap-3 rounded-lg border p-2.5" :data-met="item.met">
          <IconCircleCheckFilled v-if="item.met" class="size-5 shrink-0 text-emerald-600" aria-hidden="true" />
          <IconCircle v-else class="text-muted-foreground size-5 shrink-0" aria-hidden="true" />
          <div class="min-w-0 flex-1 text-sm">
            <span :class="item.met ? 'text-muted-foreground line-through' : 'font-medium'">{{ messages(item, "label") }}</span>
            <span v-if="item.met" class="sr-only"> — {{ t("admin.setup.done") }}</span>
            <p v-if="!item.met && !item.canCreate" class="text-muted-foreground text-xs">{{ messages(item, "askAdmin") }}</p>
          </div>
          <template v-if="!item.met && item.canCreate">
            <Button v-if="item.action.type === 'dialog'" type="button" size="sm" :variant="primaryKey === item.key ? 'default' : 'outline'" @click="open[item.action.dialog] = true">{{ messages(item, "action") }}</Button>
            <Button v-else as-child size="sm" :variant="primaryKey === item.key ? 'default' : 'outline'"><NuxtLink :to="routeFor(item.action.path)">{{ messages(item, "action") }}</NuxtLink></Button>
          </template>
        </li>
      </ul>
    </section>
    <BrandFormDialog v-model:open="open.brand" @created="refresh" />
    <ScentNoteFormDialog v-model:open="open['scent-note']" @created="refresh" />
    <OccasionFormDialog v-model:open="open.occasion" @created="refresh" />
  </div>
</template>
