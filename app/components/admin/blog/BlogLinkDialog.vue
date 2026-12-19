<script setup lang="ts">
import { IconLinkOff } from "@tabler/icons-vue";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import BlogPerfumePicker from "~/components/admin/blog/BlogPerfumePicker.vue";
import { POLICY_PAGE_KEYS } from "~~/shared/constants/database-enums";
import type { AdminBlogPerfumePickerItem } from "~~/shared/schemas/admin-blog";
import { isAllowedInternalShopPath } from "~~/shared/utils/blog-link";
import { isAllowedLinkUrl } from "~~/shared/utils/rich-text-link";

// The typed Link dialog (admin-blog spec): three modes, each producing one of the three stored link kinds.
// Perfume links store the perfume's id (rendered to its current canonical slug), Shop-page links an allowlisted
// locale-neutral public path (only /shop may carry filter parameters), External links an https/http/mailto/tel URL.
export interface BlogLinkValue {
  kind: "external" | "perfume" | "shop";
  href?: string;
  perfumeId?: string;
  path?: string;
  /** The text to insert when nothing was selected. */
  label: string;
}
export interface BlogLinkInitial {
  kind: "external" | "perfume" | "shop" | null;
  href: string | null;
  perfumeId: string | null;
  path: string | null;
}

const props = defineProps<{ id: string; initial: BlogLinkInitial; hasLink: boolean; perfumes: Record<string, AdminBlogPerfumePickerItem> }>();
const open = defineModel<boolean>("open", { required: true });
const emit = defineEmits<{ apply: [value: BlogLinkValue, perfume?: AdminBlogPerfumePickerItem]; remove: [] }>();
const { t, locale } = useI18n();

type Mode = "perfume" | "shop" | "external";
const MODES: Mode[] = ["perfume", "shop", "external"];
const SHOP_PAGES = ["/", "/shop", "/about", "/contact", "/blog", ...POLICY_PAGE_KEYS.map((key) => `/policies/${key}`)];
const policyKey = (key: string) => key.replace(/_(\w)/g, (_, c: string) => c.toUpperCase());
const pageLabel = (path: string) => (path.startsWith("/policies/") ? t(`admin.blog.editor.link.pages.policies.${policyKey(path.slice(10))}`) : t(`admin.blog.editor.link.pages.${path === "/" ? "home" : path.slice(1)}`));

const mode = ref<Mode>("perfume");
const chosen = ref<AdminBlogPerfumePickerItem | null>(null);
const chosenId = ref<string | null>(null);
const shopPage = ref("/shop");
const shopQuery = ref("");
const external = ref("");
const error = ref("");

watch(
  open,
  (isOpen) => {
    if (!isOpen) return;
    const initial = props.initial;
    error.value = "";
    mode.value = initial.kind ?? "perfume";
    chosenId.value = initial.perfumeId;
    chosen.value = initial.perfumeId ? (props.perfumes[initial.perfumeId] ?? null) : null;
    external.value = initial.kind === "external" || initial.kind === null ? (initial.href ?? "") : "";
    shopPage.value = "/shop";
    shopQuery.value = "";
    if (initial.kind === "shop" && initial.path) {
      const [pathname, query = ""] = initial.path.split("?");
      shopPage.value = pathname!;
      shopQuery.value = query;
    }
  },
  { immediate: true },
);
watch([mode, chosenId, shopPage, shopQuery, external], () => (error.value = ""));

const nameOf = (item: AdminBlogPerfumePickerItem) => ((locale.value === "en" ? (item.nameEn ?? item.nameFa) : (item.nameFa ?? item.nameEn)) ?? "");
const pick = (item: AdminBlogPerfumePickerItem) => {
  chosen.value = item;
  chosenId.value = item.id;
};

function apply() {
  if (mode.value === "perfume") {
    if (!chosenId.value) {
      error.value = t("admin.blog.editor.link.errors.perfume");
      return;
    }
    const item = chosen.value ?? props.perfumes[chosenId.value];
    emit("apply", { kind: "perfume", perfumeId: chosenId.value, label: item ? nameOf(item) : "" }, item ?? undefined);
  } else if (mode.value === "shop") {
    const query = shopPage.value === "/shop" ? shopQuery.value.trim().replace(/^\?/, "") : "";
    const path = query ? `${shopPage.value}?${query}` : shopPage.value;
    if (!isAllowedInternalShopPath(path)) {
      error.value = t("admin.blog.editor.link.errors.shop");
      return;
    }
    emit("apply", { kind: "shop", path, label: pageLabel(shopPage.value) });
  } else {
    const href = external.value.trim();
    if (!isAllowedLinkUrl(href)) {
      error.value = t("admin.blog.editor.link.errors.external");
      return;
    }
    emit("apply", { kind: "external", href, label: href });
  }
  open.value = false;
}
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent class="sm:max-w-lg" data-slot="link-dialog">
      <DialogHeader>
        <DialogTitle>{{ t("admin.blog.editor.link.title") }}</DialogTitle>
        <DialogDescription>{{ t("admin.blog.editor.link.description") }}</DialogDescription>
      </DialogHeader>
      <form class="grid gap-4" novalidate @submit.prevent="apply">
        <Tabs v-model="mode" class="gap-3">
          <TabsList class="w-full" :aria-label="t('admin.blog.editor.link.modes')">
            <TabsTrigger v-for="key in MODES" :key="key" :value="key" :data-slot="`link-mode-${key}`">{{ t(`admin.blog.editor.link.mode.${key}`) }}</TabsTrigger>
          </TabsList>
          <TabsContent value="perfume" class="grid gap-3">
            <p v-if="chosen || chosenId" class="bg-muted rounded-md p-2 text-sm" role="status" data-slot="link-perfume-chosen">
              {{ t("admin.blog.editor.link.chosen", { name: chosen ? nameOf(chosen) : t("admin.blog.editor.perfumeCard.unknown") }) }}
            </p>
            <BlogPerfumePicker :id="`${id}-link-perfume`" :active="open && mode === 'perfume'" @select="pick" />
          </TabsContent>
          <TabsContent value="shop" class="grid gap-3">
            <div class="grid gap-1.5">
              <Label :for="`${id}-link-page`">{{ t("admin.blog.editor.link.page") }}</Label>
              <Select v-model="shopPage">
                <SelectTrigger :id="`${id}-link-page`" class="w-full" data-slot="link-internal-page"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem v-for="path in SHOP_PAGES" :key="path" :value="path">{{ pageLabel(path) }}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div v-if="shopPage === '/shop'" class="grid gap-1.5">
              <Label :for="`${id}-link-query`">{{ t("admin.blog.editor.link.query") }}</Label>
              <Input :id="`${id}-link-query`" v-model="shopQuery" dir="ltr" autocomplete="off" placeholder="gender=women&available=1" data-slot="link-internal-query" />
              <p class="text-muted-foreground text-xs">{{ t("admin.blog.editor.link.queryHint") }}</p>
            </div>
          </TabsContent>
          <TabsContent value="external" class="grid gap-1.5">
            <Label :for="`${id}-link-url`">{{ t("admin.blog.editor.link.address") }}</Label>
            <Input :id="`${id}-link-url`" v-model="external" dir="ltr" inputmode="url" autocomplete="off" placeholder="https://" data-slot="link-input" />
            <p class="text-muted-foreground text-xs">{{ t("admin.blog.editor.link.addressHint") }}</p>
          </TabsContent>
        </Tabs>
        <p v-if="error" class="text-destructive text-sm" role="alert" data-slot="link-error">{{ error }}</p>
        <DialogFooter>
          <Button v-if="hasLink" type="button" variant="outline" data-slot="link-remove" @click="emit('remove'); open = false"><IconLinkOff aria-hidden="true" />{{ t("admin.blog.editor.link.remove") }}</Button>
          <Button type="submit" data-slot="link-apply">{{ t("admin.blog.editor.link.apply") }}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>
