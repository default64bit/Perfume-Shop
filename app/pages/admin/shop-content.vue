<script setup lang="ts">
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ADMIN_NAV_ICONS } from "~/components/admin/admin-nav-icons";
import ShopContentAboutTab from "~/components/admin/ShopContentAboutTab.vue";
import ShopContentContactTab from "~/components/admin/ShopContentContactTab.vue";
import ShopContentFaqTab from "~/components/admin/ShopContentFaqTab.vue";
import ShopContentMessagesTab from "~/components/admin/ShopContentMessagesTab.vue";
import { useUnsavedGuard } from "~/composables/admin/useUnsavedGuard";

// Shop content (admin-shop-content spec): the public pages' content, the contact details and the FAQ, one tab per
// feature that exists, never as placeholders (About first, the default). The active
// tab is in the URL (`tab`, replace); panels stay mounted so unsaved edits survive a tab switch, and a tab
// with unsaved edits shows a dot. Leaving the page with unsaved edits asks first.
definePageMeta({ permission: "manage-shop-content" });

const { t } = useI18n();
useHead({ title: () => t("admin.nav.items.shopContent") });
const route = useRoute();
const router = useRouter();

const TABS = ["about", "contact", "faq", "messages"] as const;
type TabKey = (typeof TABS)[number];
const active = computed<TabKey>({
  get: () => TABS.find((key) => key === route.query.tab) ?? TABS[0],
  set: (key) => {
    // The Messages list state belongs to its tab and is not carried to another one.
    router.replace({ query: { tab: key } });
  },
});

const dirtyTabs = reactive<Record<TabKey, boolean>>({ about: false, contact: false, faq: false, messages: false });
const dirty = computed(() => Object.values(dirtyTabs).some(Boolean));
const guard = useUnsavedGuard(dirty);
</script>

<template>
  <AdminPageHeader :title="t('admin.nav.items.shopContent')" :icon="ADMIN_NAV_ICONS['shop-content']">
    <Tabs v-model="active" class="gap-4">
      <TabsList class="h-auto max-w-full justify-start overflow-x-auto" :aria-label="t('admin.shopContent.tabs.label')">
        <TabsTrigger v-for="key in TABS" :key="key" :value="key" :data-slot="`tab-${key}`" class="min-h-8 flex-none px-3">
          {{ t(`admin.shopContent.tabs.${key}`) }}
          <span v-if="dirtyTabs[key]" class="bg-primary size-2 rounded-full" data-slot="dirty-dot" aria-hidden="true" />
          <span v-if="dirtyTabs[key]" class="sr-only">{{ t("admin.shopContent.unsaved") }}</span>
        </TabsTrigger>
      </TabsList>
      <TabsContent value="about" force-mount class="data-[state=inactive]:hidden">
        <ShopContentAboutTab @dirty="dirtyTabs.about = $event" />
      </TabsContent>
      <TabsContent value="contact" force-mount class="data-[state=inactive]:hidden">
        <ShopContentContactTab @dirty="dirtyTabs.contact = $event" />
      </TabsContent>
      <TabsContent value="faq" force-mount class="data-[state=inactive]:hidden">
        <ShopContentFaqTab @dirty="dirtyTabs.faq = $event" />
      </TabsContent>
      <TabsContent value="messages" force-mount class="data-[state=inactive]:hidden">
        <ShopContentMessagesTab :active="active === 'messages'" />
      </TabsContent>
    </Tabs>

    <AlertDialog v-model:open="guard.open.value">
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{{ t("admin.shopContent.discard.title") }}</AlertDialogTitle>
          <AlertDialogDescription>{{ t("admin.shopContent.discard.description") }}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel @click="guard.answer(false)">{{ t("admin.shopContent.discard.stay") }}</AlertDialogCancel>
          <AlertDialogAction variant="destructive" @click="guard.answer(true)">{{ t("admin.shopContent.discard.leave") }}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </AdminPageHeader>
</template>
