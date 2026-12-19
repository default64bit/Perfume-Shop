<script setup lang="ts">
import { IconAlertTriangle, IconCircleCheck } from "@tabler/icons-vue";
import { toast } from "vue-sonner";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import AdminImageField, { type ImageFieldValue } from "~/components/admin/AdminImageField.vue";
import AdminPageHeader from "~/components/admin/AdminPageHeader.vue";
import { ADMIN_NAV_ICONS } from "~/components/admin/admin-nav-icons";
import { useAdminBlogArticle, useAdminBlogArticleMutations } from "~/composables/admin/blog/useAdminBlogArticle";
import { useAdminBlogCategoryOptions } from "~/composables/admin/blog/useAdminBlogCategories";
import { useAdminBreadcrumbs } from "~/composables/admin/useAdminBreadcrumbs";
import { useUnsavedGuard } from "~/composables/admin/useUnsavedGuard";
import {
  BLOG_ARTICLE_COVER_ALT_MAX_LENGTH, BLOG_ARTICLE_META_DESC_MAX_LENGTH, BLOG_ARTICLE_SEO_TITLE_MAX_LENGTH, BLOG_ARTICLE_SHORT_DESC_MAX_LENGTH, BLOG_ARTICLE_SHORT_DESC_MIN_LENGTH,
  BLOG_ARTICLE_SLUG_MAX_LENGTH, BLOG_ARTICLE_TITLE_MAX_LENGTH, type AdminBlogArticleDetail, type AdminBlogPerfumePickerItem,
} from "~~/shared/schemas/admin-blog";
import type { BlogBodyDoc } from "~~/shared/schemas/blog-body";
import { LOCALES, type Locale } from "~~/shared/constants/database-enums";
import { parseApiError, parseFieldErrors } from "~~/shared/utils/api-error-client";
import { blogFormFromDetail, blogMissingFields, blogPayloadFromForm, blogSeoSnippet, emptyBlogArticleForm, type BlogArticleForm } from "~~/shared/utils/blog-article-form";
import { stableStringify } from "~~/shared/utils/blog-editor-json";
import { formatDate } from "~~/shared/utils/format-date";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";
import { localizedPath } from "~~/shared/utils/locale-path";
import { isValidSlug, slugFromName } from "~~/shared/utils/slug";

// The full-page Article editor (admin-blog spec "Full-page two-zone Article editor"): fa | en tabs of Title, Short
// description, the Tiptap body and SEO settings in the main column; a sticky sidebar with the Publishing card, URL
// slug, Blog category and cover image. Used by /admin/blog/new and /admin/blog/[id]. The page owns its form state:
// a save sends the loaded `updatedAt` (409 stale_content when another admin saved first), and leaving with unsaved
// edits asks first.
const props = defineProps<{ articleId?: string }>();
const AdminBlogRichEditor = defineAsyncComponent(() => import("~/components/admin/blog/AdminBlogRichEditor.vue"));

const { t, locale } = useI18n();
const digitLocale = computed(() => (locale.value === "en" ? "en" : "fa"));
const localePath = (path: string) => localizedPath(path, digitLocale.value);
const requestUrl = useRequestURL();

const articleId = computed(() => props.articleId ?? null);
const isNew = computed(() => !articleId.value);
const loaded = useAdminBlogArticle(articleId);
const categories = useAdminBlogCategoryOptions();
const { create, save, publish, unpublish } = useAdminBlogArticleMutations();

// ---- Form state ------------------------------------------------------------------------------------------------
const detail = ref<AdminBlogArticleDetail | null>(null);
const form = ref<BlogArticleForm>(emptyBlogArticleForm());
const baseline = ref(emptyBlogArticleForm());
const mediaUrls = ref<Record<string, string>>({});
const perfumes = ref<Record<string, AdminBlogPerfumePickerItem>>({});
const errors = ref<Record<string, string[]>>({});
const imageBusy = ref(false);
const activeLocale = ref<Locale>(locale.value === "en" ? "en" : "fa");

function adopt(next: AdminBlogArticleDetail) {
  detail.value = next;
  const nextForm = blogFormFromDetail(next);
  form.value = nextForm;
  baseline.value = structuredClone(nextForm);
  for (const media of Object.values(next.media)) mediaUrls.value[media.id] = media.url;
  for (const perfume of Object.values(next.perfumes)) perfumes.value[perfume.id] = perfume;
  errors.value = {};
}
watch(
  () => loaded.data.value,
  (value) => {
    if (value && !detail.value) adopt(value);
  },
  { immediate: true },
);

const dirtyOf = (a: unknown, b: unknown) => stableStringify(a) !== stableStringify(b);
const sharedOf = (value: BlogArticleForm) => ({ slug: value.slug, categoryId: value.categoryId, cover: value.cover?.mediaObjectId ?? null });
const dirtyShared = computed(() => dirtyOf(sharedOf(form.value), sharedOf(baseline.value)));
const dirtyLocale = (key: Locale) => dirtyOf(form.value[key], baseline.value[key]);
const dirty = computed(() => dirtyShared.value || dirtyLocale("fa") || dirtyLocale("en"));
const guard = useUnsavedGuard(dirty);

// ---- Derived display state --------------------------------------------------------------------------------------
const loading = computed(() => !isNew.value && !detail.value && !loaded.isError.value);
const loadFailed = computed(() => !isNew.value && !detail.value && loaded.isError.value);
const notFound = computed(() => loadFailed.value && parseApiError(loaded.error.value).status === 404);
const pending = computed(() => create.isPending.value || save.isPending.value || publish.isPending.value || unpublish.isPending.value || imageBusy.value);

const titleOf = (value: BlogArticleForm) => {
  const preferred = locale.value === "en" ? value.en.title : value.fa.title;
  return (preferred || value.fa.title || value.en.title).trim();
};
const pageTitle = computed(() => (isNew.value ? t("admin.blog.editor.newTitle") : titleOf(baseline.value) || t("admin.blog.articles.titleFallback.untitled")));
const crumbs = useAdminBreadcrumbs();
watchEffect(() => {
  crumbs.set([
    { labelKey: "admin.nav.items.blog", to: localePath("/admin/blog") },
    { label: isNew.value ? t("admin.blog.editor.newCrumb") : pageTitle.value },
  ]);
});
onBeforeUnmount(() => crumbs.set(null));
useHead({ title: () => pageTitle.value });

const statusOf = (key: Locale) => (key === "fa" ? detail.value?.statusFa : detail.value?.statusEn) ?? "draft";
const publishedAtOf = (key: Locale) => (key === "fa" ? detail.value?.publishedAtFa : detail.value?.publishedAtEn) ?? null;
const missing = computed(() => ({ fa: blogMissingFields(form.value, "fa"), en: blogMissingFields(form.value, "en") }));
const fieldId = (key: Locale, name: string) => `blog-${key}-${name}`;
const dirFor = (key: Locale) => (key === "fa" ? "rtl" : "ltr");

// ---- Field errors -----------------------------------------------------------------------------------------------
const ERROR_KEYS: Record<string, string> = { duplicate_slug: "duplicateSlug", invalid_slug: "invalidSlug", at_least_one_title_required: "atLeastOneTitle", unsupported_content: "unsupportedContent", not_found: "notFound" };
const errorText = (field: string) => {
  const code = errors.value[field]?.[0];
  return code ? t(`admin.blog.editor.errors.${ERROR_KEYS[code] ?? "invalid"}`) : "";
};
const bodyError = (key: Locale) => errorText(key === "fa" ? "bodyFa" : "bodyEn");
const titleError = (key: Locale) => errorText(key === "fa" ? "titleFa" : "titleEn");

// ---- Counters and SEO preview ------------------------------------------------------------------------------------
const SEO_TITLE_SOFT = 60;
const META_SOFT = 160;
const count = (value: string) => Array.from(value).length;
const counterClass = (value: string, soft: number, hard: number) => (count(value) > hard ? "text-destructive" : count(value) > soft ? "text-amber-600 dark:text-amber-400" : "text-muted-foreground");
const digits = (value: number) => toLocaleDigits(String(value), digitLocale.value);
const snippet = (key: Locale) => blogSeoSnippet(form.value, key);

// ---- Slug, category, cover --------------------------------------------------------------------------------------
const slugChanged = computed(() => dirtyOf(form.value.slug.trim(), baseline.value.slug.trim()));
const showSlugRedirect = computed(() => Boolean(detail.value?.everPublished) && slugChanged.value && baseline.value.slug.trim() !== "");
const slugInvalid = computed(() => form.value.slug.trim() !== "" && !isValidSlug(form.value.slug.trim()));
function generateSlug() {
  const slug = slugFromName(form.value.en.title);
  if (!slug) {
    toast.error(t("admin.blog.editor.slug.generateEmpty"));
    return;
  }
  form.value.slug = slug.slice(0, BLOG_ARTICLE_SLUG_MAX_LENGTH).replace(/-+$/, "");
}
const categoryLabel = (c: { nameFa: string; nameEn: string }) => (locale.value === "en" ? c.nameEn : c.nameFa);
const NO_CATEGORY = "none";

const coverField = computed<ImageFieldValue | null>({
  get: () => (form.value.cover ? { ...form.value.cover, altFa: form.value.fa.coverAlt, altEn: form.value.en.coverAlt } : null),
  set: (value) => {
    if (!value) {
      form.value.cover = null;
      return;
    }
    const replaced = form.value.cover?.mediaObjectId !== value.mediaObjectId;
    const { altFa, altEn, ...cover } = value;
    form.value.cover = cover;
    mediaUrls.value[cover.mediaObjectId] = cover.previewUrl;
    // A replaced image arrives with blank alts: the earlier alts stay until the admin edits them.
    if (!replaced || altFa) form.value.fa.coverAlt = altFa;
    if (!replaced || altEn) form.value.en.coverAlt = altEn;
  },
});

// ---- Save and publish -------------------------------------------------------------------------------------------
const staleOpen = ref(false);

function handleFailure(error: unknown, action: "save" | "publish" | "unpublish", key?: Locale): void {
  const parsed = parseApiError(error);
  const fieldErrors = parseFieldErrors(error);
  if (parsed.code === "stale_content") {
    staleOpen.value = true;
  } else if (parsed.code === "unsupported_content") {
    errors.value = fieldErrors;
    toast.error(t("admin.blog.editor.toast.unsupportedContent"));
  } else if (parsed.code === "incomplete_article") {
    toast.error(t("admin.blog.editor.toast.incomplete"));
  } else if (parsed.code === "duplicate_slug") {
    errors.value = { slug: ["duplicate_slug"] };
    toast.error(t("admin.blog.editor.errors.duplicateSlug"));
  } else if (parsed.code === "media_invalid") {
    toast.error(t("admin.media.errors.mediaInvalid"));
  } else if (Object.keys(fieldErrors).length > 0) {
    errors.value = fieldErrors;
    toast.error(t("admin.blog.editor.toast.fixFields"));
  } else if (parsed.status !== 401 && parsed.status !== 403) {
    toast.error(t(`admin.blog.editor.toast.${action}Failed`, { locale: key ? t(`admin.blog.editor.locale.${key}`) : "" }));
  }
}

async function persist(): Promise<AdminBlogArticleDetail | null> {
  errors.value = {};
  if (!form.value.fa.title.trim() && !form.value.en.title.trim()) {
    errors.value = { titleFa: ["at_least_one_title_required"], titleEn: ["at_least_one_title_required"] };
    toast.error(t("admin.blog.editor.errors.atLeastOneTitle"));
    return null;
  }
  if (slugInvalid.value) {
    errors.value = { slug: ["invalid_slug"] };
    return null;
  }
  try {
    const body = blogPayloadFromForm(form.value);
    if (isNew.value) return await create.mutateAsync(body);
    return await save.mutateAsync({ id: articleId.value!, body: { ...body, updatedAt: detail.value!.updatedAt } });
  } catch (error) {
    handleFailure(error, "save");
    return null;
  }
}

async function onSave() {
  const saved = await persist();
  if (!saved) return;
  toast.success(t("admin.blog.editor.toast.saved"));
  adopt(saved);
  // A created Article moves to its own address; the baseline is already the saved form, so no discard prompt appears.
  if (isNew.value) await navigateTo(localePath(`/admin/blog/${saved.id}`), { replace: true });
}

async function onPublish(key: Locale) {
  if (isNew.value || missing.value[key].length > 0) return;
  let current = detail.value!;
  if (dirty.value) {
    const saved = await persist();
    if (!saved) return;
    adopt(saved);
    current = saved;
  }
  try {
    const published = await publish.mutateAsync({ id: current.id, locale: key, updatedAt: current.updatedAt });
    adopt(published);
    toast.success(t("admin.blog.editor.toast.published", { locale: t(`admin.blog.editor.locale.${key}`) }));
  } catch (error) {
    handleFailure(error, "publish", key);
  }
}

async function onUnpublish(key: Locale) {
  if (isNew.value) return;
  let current = detail.value!;
  if (dirty.value) {
    const saved = await persist();
    if (!saved) return;
    adopt(saved);
    current = saved;
  }
  try {
    const next = await unpublish.mutateAsync({ id: current.id, locale: key, updatedAt: current.updatedAt });
    adopt(next);
    toast.success(t("admin.blog.editor.toast.unpublished", { locale: t(`admin.blog.editor.locale.${key}`) }));
  } catch (error) {
    handleFailure(error, "unpublish", key);
  }
}

async function reloadLatest() {
  staleOpen.value = false;
  const result = await loaded.refetch();
  if (result.data) adopt(result.data);
}

const onBody = (key: Locale, doc: BlogBodyDoc | null) => (form.value[key].body = doc);
const onMedia = (id: string, url: string) => (mediaUrls.value[id] = url);
const onPerfume = (item: AdminBlogPerfumePickerItem) => (perfumes.value[item.id] = item);
</script>

<template>
  <div class="flex flex-col gap-4" data-slot="blog-article-editor">
    <div v-if="loading" class="grid gap-3" aria-busy="true" data-slot="editor-loading">
      <Skeleton class="h-10 w-64" /><Skeleton class="h-64 w-full" />
    </div>

    <div v-else-if="loadFailed" role="alert" class="flex flex-col items-start gap-3 rounded-lg border p-4" data-slot="editor-load-error">
      <p class="text-sm font-medium">{{ notFound ? t("admin.blog.editor.notFound") : t("admin.blog.editor.loadError") }}</p>
      <div class="flex gap-2">
        <Button v-if="!notFound" type="button" variant="outline" size="sm" @click="loaded.refetch()">{{ t("admin.shell.retry") }}</Button>
        <Button as-child variant="outline" size="sm"><NuxtLink :to="localePath('/admin/blog')">{{ t("admin.blog.editor.backToList") }}</NuxtLink></Button>
      </div>
    </div>

    <template v-else>
      <AdminPageHeader :title="pageTitle" :icon="ADMIN_NAV_ICONS.blog">
        <template #actions>
          <Button as-child variant="outline"><NuxtLink :to="localePath('/admin/blog')">{{ t("admin.blog.editor.backToList") }}</NuxtLink></Button>
          <Button type="button" :disabled="pending || (!isNew && !dirty)" data-slot="save-top" @click="onSave">{{ t("admin.blog.editor.save") }}</Button>
        </template>
      </AdminPageHeader>

      <div class="grid items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <!-- Main column: Persian | English -->
        <Tabs v-model="activeLocale" class="gap-4" data-slot="locale-tabs">
          <TabsList class="h-auto max-w-full justify-start overflow-x-auto" :aria-label="t('admin.blog.editor.locales')">
            <TabsTrigger v-for="key in LOCALES" :key="key" :value="key" :data-slot="`locale-tab-${key}`" class="min-h-8 flex-none gap-2 px-3">
              {{ t(`admin.blog.editor.locale.${key}`) }}
              <Badge :variant="statusOf(key) === 'published' ? 'default' : 'secondary'" data-slot="locale-status">{{ t(`admin.blog.status.${statusOf(key)}`) }}</Badge>
              <span v-if="dirtyLocale(key)" class="bg-primary size-2 rounded-full" data-slot="dirty-dot" aria-hidden="true" />
              <span v-if="dirtyLocale(key)" class="sr-only">{{ t("admin.blog.editor.unsaved") }}</span>
            </TabsTrigger>
          </TabsList>

          <TabsContent v-for="key in LOCALES" :key="key" :value="key" force-mount class="grid gap-5 data-[state=inactive]:hidden" :data-slot="`locale-panel-${key}`">
            <div class="grid gap-1.5">
              <Label :for="fieldId(key, 'title')">{{ t("admin.blog.editor.fields.title") }}</Label>
              <Input
                :id="fieldId(key, 'title')"
                v-model="form[key].title"
                :dir="dirFor(key)"
                :maxlength="BLOG_ARTICLE_TITLE_MAX_LENGTH"
                autocomplete="off"
                :aria-invalid="Boolean(titleError(key))"
                :aria-describedby="titleError(key) ? `${fieldId(key, 'title')}-error` : undefined"
              />
              <p v-if="titleError(key)" :id="`${fieldId(key, 'title')}-error`" class="text-destructive text-sm" role="alert">{{ titleError(key) }}</p>
            </div>

            <div class="grid gap-1.5">
              <Label :for="fieldId(key, 'short')">{{ t("admin.blog.editor.fields.shortDescription") }}</Label>
              <Textarea :id="fieldId(key, 'short')" v-model="form[key].shortDescription" :dir="dirFor(key)" rows="3" :maxlength="BLOG_ARTICLE_SHORT_DESC_MAX_LENGTH" />
              <p class="text-xs" :class="count(form[key].shortDescription) > 0 && count(form[key].shortDescription) < BLOG_ARTICLE_SHORT_DESC_MIN_LENGTH ? 'text-amber-600 dark:text-amber-400' : 'text-muted-foreground'" data-slot="short-counter">
                {{ t("admin.blog.editor.fields.shortCounter", { count: digits(count(form[key].shortDescription)), min: digits(BLOG_ARTICLE_SHORT_DESC_MIN_LENGTH), max: digits(BLOG_ARTICLE_SHORT_DESC_MAX_LENGTH) }) }}
              </p>
            </div>

            <ClientOnly>
              <AdminBlogRichEditor
                :id="fieldId(key, 'body')"
                :label="t('admin.blog.editor.fields.body', { language: t(`admin.blog.editor.locale.${key}`) })"
                :dir="dirFor(key)"
                :model-value="form[key].body"
                :media-urls="mediaUrls"
                :perfumes="perfumes"
                :error="bodyError(key)"
                @update:model-value="onBody(key, $event)"
                @media="onMedia"
                @perfume="onPerfume"
              />
              <template #fallback><Skeleton class="h-64 w-full" aria-busy="true" /></template>
            </ClientOnly>

            <section class="grid gap-4 rounded-lg border p-4" :aria-labelledby="`${fieldId(key, 'seo')}-heading`" data-slot="seo-section">
              <h3 :id="`${fieldId(key, 'seo')}-heading`" class="text-sm font-medium">{{ t("admin.blog.editor.seo.title") }}</h3>
              <div class="grid gap-1.5">
                <Label :for="fieldId(key, 'seo-title')">{{ t("admin.blog.editor.seo.seoTitle") }}</Label>
                <Input :id="fieldId(key, 'seo-title')" v-model="form[key].seoTitle" :dir="dirFor(key)" :maxlength="BLOG_ARTICLE_SEO_TITLE_MAX_LENGTH" autocomplete="off" :placeholder="form[key].title || t('admin.blog.editor.seo.seoTitlePlaceholder')" />
                <p class="text-xs" :class="counterClass(form[key].seoTitle, SEO_TITLE_SOFT, BLOG_ARTICLE_SEO_TITLE_MAX_LENGTH)" data-slot="seo-title-counter">
                  {{ t("admin.blog.editor.seo.seoTitleCounter", { count: digits(count(form[key].seoTitle)), soft: digits(SEO_TITLE_SOFT) }) }}
                </p>
              </div>
              <div class="grid gap-1.5">
                <Label :for="fieldId(key, 'meta')">{{ t("admin.blog.editor.seo.metaDescription") }}</Label>
                <Textarea :id="fieldId(key, 'meta')" v-model="form[key].metaDescription" :dir="dirFor(key)" rows="3" :maxlength="BLOG_ARTICLE_META_DESC_MAX_LENGTH" :placeholder="form[key].shortDescription || t('admin.blog.editor.seo.metaPlaceholder')" />
                <p class="text-xs" :class="counterClass(form[key].metaDescription, META_SOFT, BLOG_ARTICLE_META_DESC_MAX_LENGTH)" data-slot="meta-counter">
                  {{ t("admin.blog.editor.seo.metaCounter", { count: digits(count(form[key].metaDescription)), soft: digits(META_SOFT) }) }}
                </p>
              </div>
              <div class="grid gap-1 rounded-md border p-3" :dir="dirFor(key)" role="group" :aria-label="t('admin.blog.editor.seo.preview')" data-slot="seo-preview">
                <p class="text-muted-foreground text-xs" dir="ltr">{{ snippet(key).path ? `${requestUrl.origin}${snippet(key).path}` : t("admin.blog.editor.seo.noUrl") }}</p>
                <p class="text-primary truncate text-base font-medium">{{ snippet(key).title || t("admin.blog.editor.seo.noTitle") }}</p>
                <p class="text-muted-foreground line-clamp-2 text-sm">{{ snippet(key).description || t("admin.blog.editor.seo.noDescription") }}</p>
              </div>
            </section>
          </TabsContent>
        </Tabs>

        <!-- Sidebar: publishing and shared fields -->
        <aside class="grid gap-4 lg:sticky lg:top-4" :aria-label="t('admin.blog.editor.sidebar')" data-slot="editor-sidebar">
          <Card data-slot="publishing-card">
            <CardHeader><CardTitle class="text-base">{{ t("admin.blog.editor.publishing.title") }}</CardTitle></CardHeader>
            <CardContent class="grid gap-4">
              <dl class="grid gap-1.5 text-sm">
                <div v-for="key in LOCALES" :key="key" class="flex items-center justify-between gap-2">
                  <dt>{{ t(`admin.blog.editor.locale.${key}`) }}</dt>
                  <dd><Badge :variant="statusOf(key) === 'published' ? 'default' : 'secondary'" :data-slot="`status-${key}`">{{ t(`admin.blog.status.${statusOf(key)}`) }}</Badge></dd>
                </div>
                <div v-if="detail" class="text-muted-foreground flex items-center justify-between gap-2 text-xs">
                  <dt>{{ t("admin.blog.editor.publishing.lastUpdated") }}</dt><dd>{{ formatDate(detail.updatedAt, digitLocale) }}</dd>
                </div>
                <div v-for="key in LOCALES.filter((k) => publishedAtOf(k))" :key="`pub-${key}`" class="text-muted-foreground flex items-center justify-between gap-2 text-xs">
                  <dt>{{ t("admin.blog.editor.publishing.publishedOn", { locale: t(`admin.blog.editor.locale.${key}`) }) }}</dt><dd>{{ formatDate(publishedAtOf(key)!, digitLocale) }}</dd>
                </div>
              </dl>

              <Button type="button" :disabled="pending || (!isNew && !dirty)" data-slot="save" @click="onSave">{{ isNew ? t("admin.blog.editor.create") : t("admin.blog.editor.save") }}</Button>
              <p v-if="dirty" class="text-muted-foreground text-xs" role="status" data-slot="unsaved-note">{{ t("admin.blog.editor.unsavedNote") }}</p>

              <div v-for="key in LOCALES" :key="`act-${key}`" class="grid gap-2" :data-slot="`publish-${key}`">
                <Button v-if="statusOf(key) === 'published'" type="button" variant="outline" :disabled="pending || isNew" @click="onUnpublish(key)">{{ t(`admin.blog.editor.publishing.unpublish.${key}`) }}</Button>
                <Button v-else type="button" variant="secondary" :disabled="pending || isNew || missing[key].length > 0" @click="onPublish(key)">{{ t(`admin.blog.editor.publishing.publish.${key}`) }}</Button>
                <div v-if="statusOf(key) !== 'published'" class="text-xs" :data-slot="`readiness-${key}`">
                  <p v-if="isNew" class="text-muted-foreground">{{ t("admin.blog.editor.publishing.saveFirst") }}</p>
                  <p v-else-if="missing[key].length === 0" class="flex items-center gap-1 text-emerald-700 dark:text-emerald-400"><IconCircleCheck class="size-4" aria-hidden="true" />{{ t("admin.blog.editor.publishing.ready", { locale: t(`admin.blog.editor.locale.${key}`) }) }}</p>
                  <template v-else>
                    <p class="flex items-center gap-1 font-medium"><IconAlertTriangle class="size-4 text-amber-600" aria-hidden="true" />{{ t("admin.blog.editor.publishing.missingTitle", { locale: t(`admin.blog.editor.locale.${key}`) }) }}</p>
                    <ul class="text-muted-foreground mt-1 list-disc ps-5">
                      <li v-for="field in missing[key]" :key="field">{{ t(`admin.blog.editor.publishing.missing.${field}`) }}</li>
                    </ul>
                  </template>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card data-slot="slug-card">
            <CardContent class="grid gap-3">
              <div class="grid gap-1.5">
                <Label for="blog-slug">{{ t("admin.blog.editor.slug.label") }}</Label>
                <Input id="blog-slug" v-model="form.slug" dir="ltr" class="font-mono" autocomplete="off" :maxlength="BLOG_ARTICLE_SLUG_MAX_LENGTH" :aria-invalid="slugInvalid || Boolean(errorText('slug'))" :aria-describedby="slugInvalid || errorText('slug') ? 'blog-slug-error' : 'blog-slug-hint'" />
                <p v-if="slugInvalid || errorText('slug')" id="blog-slug-error" class="text-destructive text-sm" role="alert">{{ errorText("slug") || t("admin.blog.editor.errors.invalidSlug") }}</p>
                <p v-else id="blog-slug-hint" class="text-muted-foreground text-xs">{{ t("admin.blog.editor.slug.hint") }}</p>
              </div>
              <div><Button type="button" variant="outline" size="sm" data-slot="slug-generate" @click="generateSlug">{{ t("admin.blog.editor.slug.generate") }}</Button></div>
              <p v-if="showSlugRedirect" class="bg-muted text-muted-foreground rounded-md border p-2 text-sm" role="status" data-slot="slug-redirect-notice">{{ t("admin.blog.editor.slug.redirectNotice") }}</p>
            </CardContent>
          </Card>

          <Card data-slot="category-card">
            <CardContent class="grid gap-2">
              <Label for="blog-category">{{ t("admin.blog.editor.category.label") }}</Label>
              <Select :model-value="form.categoryId || NO_CATEGORY" @update:model-value="(value) => (form.categoryId = value === NO_CATEGORY ? '' : String(value))">
                <SelectTrigger id="blog-category" class="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem :value="NO_CATEGORY">{{ t("admin.blog.articles.uncategorized") }}</SelectItem>
                  <SelectItem v-for="category in categories.data.value ?? []" :key="category.id" :value="category.id">{{ categoryLabel(category) }}</SelectItem>
                </SelectContent>
              </Select>
              <p v-if="categories.data.value && categories.data.value.length === 0" class="text-muted-foreground text-xs" data-slot="no-categories">
                {{ t("admin.blog.editor.category.none") }}
                <NuxtLink :to="{ path: localePath('/admin/blog'), query: { tab: 'categories' } }" class="underline underline-offset-4">{{ t("admin.blog.editor.category.create") }}</NuxtLink>
              </p>
            </CardContent>
          </Card>

          <Card data-slot="cover-card">
            <CardContent class="grid gap-2">
              <AdminImageField v-model="coverField" purpose="blog" id-prefix="blog-cover" @busy="imageBusy = $event" />
              <p class="text-muted-foreground text-xs">{{ t("admin.blog.editor.cover.hint", { max: BLOG_ARTICLE_COVER_ALT_MAX_LENGTH }) }}</p>
            </CardContent>
          </Card>
        </aside>
      </div>
    </template>

    <AlertDialog v-model:open="guard.open.value">
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{{ t("admin.blog.editor.discard.title") }}</AlertDialogTitle>
          <AlertDialogDescription>{{ t("admin.blog.editor.discard.description") }}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel @click="guard.answer(false)">{{ t("admin.blog.editor.discard.stay") }}</AlertDialogCancel>
          <AlertDialogAction variant="destructive" @click="guard.answer(true)">{{ t("admin.blog.editor.discard.leave") }}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>

    <AlertDialog v-model:open="staleOpen">
      <AlertDialogContent data-slot="stale-dialog">
        <AlertDialogHeader>
          <AlertDialogTitle>{{ t("admin.blog.editor.stale.title") }}</AlertDialogTitle>
          <AlertDialogDescription>{{ t("admin.blog.editor.stale.description") }}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{{ t("admin.blog.editor.stale.keep") }}</AlertDialogCancel>
          <AlertDialogAction variant="destructive" @click="reloadLatest">{{ t("admin.blog.editor.stale.reload") }}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>
</template>
