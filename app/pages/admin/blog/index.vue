<script setup lang="ts">
import { IconPlus } from "@tabler/icons-vue";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ADMIN_NAV_ICONS } from "~/components/admin/admin-nav-icons";
import AdminPageHeader from "~/components/admin/AdminPageHeader.vue";
import AdminBlogArticlesTab from "~/components/admin/blog/AdminBlogArticlesTab.vue";
import AdminBlogCategoriesTab from "~/components/admin/blog/AdminBlogCategoriesTab.vue";
import { ADMIN_BLOG_TABS, parseAdminBlogTab, type AdminBlogTab } from "~~/shared/utils/admin-blog-list-url";
import { localizedPath } from "~~/shared/utils/locale-path";

definePageMeta({ permission: "manage-blog" });

const { t, locale } = useI18n();
useHead({ title: () => t("admin.nav.items.blog") });

const route = useRoute();
const router = useRouter();
const digitLocale = computed(() => (locale.value === "en" ? "en" : "fa"));
const newArticlePath = computed(() => localizedPath("/admin/blog/new", digitLocale.value));

const active = computed<AdminBlogTab>({
  get: () => parseAdminBlogTab(route.query),
  set: (key) => {
    router.replace({ query: key === "categories" ? { tab: "categories" } : {} });
  },
});

const categoriesTab = ref<InstanceType<typeof AdminBlogCategoriesTab> | null>(null);
</script>

<template>
  <AdminPageHeader :title="t('admin.nav.items.blog')" :icon="ADMIN_NAV_ICONS.blog">
    <template #actions>
      <Button v-if="active === 'articles'" as-child>
        <NuxtLink :to="newArticlePath">
          <IconPlus aria-hidden="true" />{{ t("admin.blog.articles.newButton") }}
        </NuxtLink>
      </Button>
      <Button v-else type="button" @click="categoriesTab?.openCreate()">
        <IconPlus aria-hidden="true" />{{ t("admin.blog.categories.newButton") }}
      </Button>
    </template>

    <Tabs v-model="active" class="gap-4">
      <TabsList class="h-auto max-w-full justify-start overflow-x-auto" :aria-label="t('admin.blog.tabs.label')">
        <TabsTrigger
          v-for="key in ADMIN_BLOG_TABS"
          :key="key"
          :value="key"
          :data-slot="`tab-${key}`"
          class="min-h-8 flex-none px-3"
        >
          {{ t(`admin.blog.tabs.${key}`) }}
        </TabsTrigger>
      </TabsList>

      <TabsContent value="articles" class="mt-0">
        <AdminBlogArticlesTab :active="active === 'articles'" />
      </TabsContent>
      <TabsContent value="categories" class="mt-0">
        <AdminBlogCategoriesTab ref="categoriesTab" :active="active === 'categories'" />
      </TabsContent>
    </Tabs>
  </AdminPageHeader>
</template>
