<script setup lang="ts">
import { IconArrowDown, IconArrowUp, IconExternalLink, IconPlus, IconTrash } from "@tabler/icons-vue";
import { toast } from "vue-sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import AdminImageField, { type ImageFieldValue } from "~/components/admin/AdminImageField.vue";
import ShopContentField from "~/components/admin/ShopContentField.vue";
import { currentContentOf, useAdminAbout, useSaveAbout } from "~/composables/admin/useAdminShopContent";
import { ABOUT_EXCERPT_MAX, ABOUT_EXCERPT_MIN, ABOUT_HIGHLIGHT_LINE_MAX, ABOUT_HIGHLIGHT_TITLE_MAX, ABOUT_HIGHLIGHTS_MAX, aboutSaveSchema, type AdminAbout } from "~~/shared/schemas/admin-shop-content";
import { parseApiError, parseFieldErrors } from "~~/shared/utils/api-error-client";
import { formatDateTime } from "~~/shared/utils/format-date";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";
import { localizedPath } from "~~/shared/utils/locale-path";
import { aboutFieldId, aboutBodyFromForm, emptyHighlight, aboutErrorMessageOf, excerptLength, formFromAbout, aboutFormSignature, type AboutForm } from "~~/shared/utils/shop-about-form";

// The About tab (admin-shop-content spec "About tab", "Saving, last editor and stale saves"): excerpt, hero,
// highlights and body in both languages, saved as one document that publishes both languages at once. The form
// keeps what was typed until the admin saves or reloads; a stale save keeps the text and waits for Reload.
const ShopContentRichEditor = defineAsyncComponent(() => import("~/components/admin/ShopContentRichEditor.vue"));

const emit = defineEmits<{ dirty: [value: boolean] }>();
const { t, locale } = useI18n();
const digits = computed(() => (locale.value === "en" ? "en" : "fa"));
const num = (value: number) => toLocaleDigits(String(value), digits.value);
const query = useAdminAbout();
const save = useSaveAbout();
const data = computed(() => query.data.value);

const form = ref<AboutForm | null>(null);
const baseline = ref("");
const loadedVersion = ref("");
const stale = ref(false);
const staleCurrent = ref<AdminAbout | null>(null);
const attempted = ref(false);
const serverErrors = ref<Record<string, string>>({});
const heroError = ref("");
const uploading = ref(false);
const formEl = ref<HTMLFormElement | null>(null);

function load(about: AdminAbout) {
  form.value = formFromAbout(about);
  baseline.value = aboutFormSignature(form.value);
  loadedVersion.value = about.updatedAt;
  stale.value = false;
  staleCurrent.value = null;
  attempted.value = false;
  serverErrors.value = {};
  heroError.value = "";
}
watch(
  data,
  (next) => {
    if (next && !form.value) load(next);
  },
  { immediate: true },
);

const dirty = computed(() => form.value !== null && aboutFormSignature(form.value) !== baseline.value);
watch(dirty, (value) => emit("dirty", value), { immediate: true });
// A server error belongs to the value that was sent; changing anything clears it.
watch(
  () => (form.value ? aboutFormSignature(form.value) : ""),
  () => {
    serverErrors.value = {};
    heroError.value = "";
  },
);

const validation = computed(() => (form.value ? aboutSaveSchema.safeParse(aboutBodyFromForm(form.value, loadedVersion.value)) : null));
/** Once Save was tried the form validates live, so a fixed field stops being flagged as soon as it is fixed. */
const errors = computed<Record<string, string>>(() => {
  const result: Record<string, string> = {};
  const message = (path: string, code: string) => {
    const { key, values } = aboutErrorMessageOf(path, code);
    return t(`admin.shopContent.errors.${key}`, values);
  };
  if (attempted.value && validation.value && !validation.value.success) {
    for (const issue of validation.value.error.issues) result[issue.path.join(".")] ??= message(issue.path.join("."), issue.message);
  }
  for (const [path, text] of Object.entries(serverErrors.value)) result[path] ??= text;
  return result;
});
const error = (path: string) => errors.value[path];

const saving = computed(() => save.isPending.value);
const canSave = computed(() => dirty.value && !stale.value && !saving.value && !uploading.value);
const lastChanged = computed(() => (data.value?.updatedByName ? t("admin.shopContent.lastChanged", { name: data.value.updatedByName, time: formatDateTime(data.value.updatedAt, digits.value) }) : null));
const pagePath = (language: "fa" | "en") => localizedPath("/about", language);

async function focusFirstInvalid() {
  await nextTick();
  formEl.value?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
}

function serverFieldErrors(failure: unknown) {
  return Object.fromEntries(
    Object.entries(parseFieldErrors(failure)).map(([path, codes]) => {
      const { key, values } = aboutErrorMessageOf(path, codes[0] ?? "");
      return [path, t(`admin.shopContent.errors.${key}`, values)];
    }),
  );
}

async function onSave() {
  if (!form.value || !canSave.value) return;
  attempted.value = true;
  const parsed = validation.value;
  if (!parsed || !parsed.success) {
    toast.error(t("admin.shopContent.toast.invalid"));
    await focusFirstInvalid();
    return;
  }
  try {
    load(await save.mutateAsync(parsed.data));
    toast.success(t("admin.shopContent.about.toast.saved"));
  } catch (failure) {
    const api = parseApiError(failure);
    if (api.status === 409 && api.code === "stale_content") {
      stale.value = true;
      staleCurrent.value = currentContentOf<AdminAbout>(failure);
      return;
    }
    if (api.status === 422 && api.code === "media_invalid") {
      heroError.value = t("admin.shopContent.about.hero.invalid");
      toast.error(t("admin.shopContent.toast.invalid"));
      return;
    }
    if ((api.status === 400 || api.status === 422) && Object.keys(parseFieldErrors(failure)).length > 0) {
      serverErrors.value = serverFieldErrors(failure);
      toast.error(t("admin.shopContent.toast.invalid"));
      await focusFirstInvalid();
      return;
    }
    if (![401, 403].includes(api.status ?? 0)) toast.error(t("admin.shopContent.toast.failed"));
  }
}

async function reload() {
  if (staleCurrent.value) return load(staleCurrent.value);
  const refreshed = await query.refetch();
  if (refreshed.data) load(refreshed.data);
}

// The hero binds through this so the template needs no non-null form.
const hero = computed<ImageFieldValue | null>({
  get: () => form.value?.hero ?? null,
  set: (value) => {
    if (form.value) form.value.hero = value ? { mediaObjectId: value.mediaObjectId, altFa: value.altFa, altEn: value.altEn, previewUrl: value.previewUrl } : null;
  },
});

const addHighlight = async () => {
  if (!form.value || form.value.highlights.length >= ABOUT_HIGHLIGHTS_MAX) return;
  form.value.highlights.push(emptyHighlight());
  await nextTick();
  document.getElementById(aboutFieldId(`highlights.${form.value.highlights.length - 1}.titleFa`))?.focus();
};
const removeHighlight = (index: number) => form.value?.highlights.splice(index, 1);
const moveHighlight = (index: number, by: -1 | 1) => {
  if (!form.value) return;
  const [row] = form.value.highlights.splice(index, 1);
  form.value.highlights.splice(index + by, 0, row!);
};
const counter = (value: string, max: number) => t("admin.shopContent.about.counter", { count: num(excerptLength(value)), max: num(max) });
const ID = (path: string) => aboutFieldId(path);
</script>

<template>
  <div class="mx-auto grid max-w-4xl gap-4" data-slot="about-tab">
    <div v-if="query.isError.value && !data" class="grid justify-items-start gap-2 rounded-lg border p-4 text-sm" role="alert" data-slot="about-error">
      <p>{{ t("admin.shopContent.about.loadError") }}</p>
      <Button type="button" variant="outline" size="sm" @click="query.refetch()">{{ t("admin.shopContent.retry") }}</Button>
    </div>
    <div v-else-if="!form || !data" class="grid gap-4" aria-busy="true" data-slot="about-skeleton">
      <Skeleton v-for="n in 4" :key="n" class="h-40 w-full rounded-xl" />
    </div>
    <template v-else>
      <div class="grid gap-2">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex flex-wrap items-center gap-2">
            <h2 class="text-lg font-semibold">{{ t("admin.shopContent.about.title") }}</h2>
            <Badge :variant="data.published ? 'secondary' : 'outline'" data-slot="status-badge">
              {{ data.published ? t("admin.shopContent.about.published") : t("admin.shopContent.about.notPublished") }}
            </Badge>
          </div>
          <div class="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
            <a :href="pagePath('fa')" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1 underline underline-offset-4" data-slot="view-page-fa">
              {{ t("admin.shopContent.viewPage.fa") }}
              <IconExternalLink class="size-4" aria-hidden="true" />
            </a>
            <a :href="pagePath('en')" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1 underline underline-offset-4" data-slot="view-page-en">
              {{ t("admin.shopContent.viewPage.en") }}
              <IconExternalLink class="size-4" aria-hidden="true" />
            </a>
          </div>
        </div>
        <p class="text-muted-foreground text-sm">{{ data.published ? t("admin.shopContent.about.description") : t("admin.shopContent.about.notPublishedNote") }}</p>
        <p v-if="lastChanged" class="text-muted-foreground text-sm" data-slot="last-changed">{{ lastChanged }}</p>
        <div v-if="stale" class="flex flex-wrap items-center gap-3 rounded-lg border p-3 text-sm" role="alert" data-slot="stale-notice">
          <div class="grid flex-1 gap-0.5">
            <p class="font-medium">{{ t("admin.shopContent.stale.title") }}</p>
            <p class="text-muted-foreground">{{ t("admin.shopContent.stale.description") }}</p>
          </div>
          <Button type="button" variant="outline" size="sm" :disabled="query.isFetching.value" @click="reload">{{ t("admin.shopContent.stale.reload") }}</Button>
        </div>
      </div>

      <form ref="formEl" class="grid gap-4" novalidate @submit.prevent="onSave">
        <fieldset :disabled="saving" class="m-0 grid min-w-0 gap-4 border-0 p-0">
          <Card data-slot="about-card-intro">
            <CardHeader>
              <CardTitle class="text-base">{{ t("admin.shopContent.about.intro.title") }}</CardTitle>
              <CardDescription>{{ t("admin.shopContent.about.intro.description", { min: num(ABOUT_EXCERPT_MIN), max: num(ABOUT_EXCERPT_MAX) }) }}</CardDescription>
            </CardHeader>
            <CardContent class="grid gap-4 sm:grid-cols-2">
              <ShopContentField :id="ID('excerptFa')" :label="t('admin.shopContent.languages.fa')" :error="error('excerptFa')">
                <template #default="{ describedBy, invalid }">
                  <Textarea :id="ID('excerptFa')" v-model="form.excerptFa" dir="rtl" rows="5" :aria-invalid="invalid" :aria-describedby="[describedBy, `${ID('excerptFa')}-counter`].filter(Boolean).join(' ')" />
                  <p :id="`${ID('excerptFa')}-counter`" class="text-muted-foreground text-xs" data-slot="excerpt-counter-fa" aria-live="polite">{{ counter(form.excerptFa, ABOUT_EXCERPT_MAX) }}</p>
                </template>
              </ShopContentField>
              <ShopContentField :id="ID('excerptEn')" :label="t('admin.shopContent.languages.en')" :error="error('excerptEn')">
                <template #default="{ describedBy, invalid }">
                  <Textarea :id="ID('excerptEn')" v-model="form.excerptEn" dir="ltr" rows="5" :aria-invalid="invalid" :aria-describedby="[describedBy, `${ID('excerptEn')}-counter`].filter(Boolean).join(' ')" />
                  <p :id="`${ID('excerptEn')}-counter`" class="text-muted-foreground text-xs" data-slot="excerpt-counter-en" aria-live="polite">{{ counter(form.excerptEn, ABOUT_EXCERPT_MAX) }}</p>
                </template>
              </ShopContentField>
            </CardContent>
          </Card>

          <Card data-slot="about-card-hero">
            <CardHeader>
              <CardTitle class="text-base">{{ t("admin.shopContent.about.hero.title") }}</CardTitle>
              <CardDescription>{{ t("admin.shopContent.about.hero.hint") }}</CardDescription>
            </CardHeader>
            <CardContent class="grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
              <div class="grid gap-2">
                <AdminImageField v-model="hero" purpose="about" id-prefix="about-hero" :errors="{ altFa: error('imageAltFa'), altEn: error('imageAltEn') }" @busy="uploading = $event" />
                <p v-if="heroError" class="text-destructive text-sm" role="alert" data-slot="hero-error">{{ heroError }}</p>
              </div>
              <div v-if="hero" class="grid justify-items-center gap-1.5" data-slot="arch-preview-block">
                <div class="bg-muted aspect-[3/4] w-40 overflow-hidden rounded-t-full rounded-b-[2rem] border" data-slot="arch-preview">
                  <NuxtImg :src="hero.previewUrl" alt="" :width="160" :height="213" class="size-full object-cover" />
                </div>
                <p class="text-muted-foreground max-w-40 text-center text-xs">{{ t("admin.shopContent.about.hero.preview") }}</p>
              </div>
            </CardContent>
          </Card>

          <Card data-slot="about-card-highlights">
            <CardHeader>
              <CardTitle class="text-base">{{ t("admin.shopContent.about.highlights.title") }}</CardTitle>
              <CardDescription>{{ t("admin.shopContent.about.highlights.description", { max: num(ABOUT_HIGHLIGHTS_MAX) }) }}</CardDescription>
            </CardHeader>
            <CardContent class="grid gap-3">
              <ul v-if="form.highlights.length" class="grid gap-3">
                <li v-for="(row, index) in form.highlights" :key="row.key" class="grid gap-3 rounded-lg border p-3" data-slot="highlight-row">
                  <div class="flex items-center justify-between gap-2">
                    <p class="text-sm font-medium">{{ t("admin.shopContent.about.highlights.row", { n: num(index + 1) }) }}</p>
                    <div class="flex items-center gap-1">
                      <Button type="button" variant="outline" size="icon" :disabled="index === 0" :aria-label="t('admin.shopContent.about.highlights.moveUp', { n: num(index + 1) })" data-slot="highlight-up" @click="moveHighlight(index, -1)">
                        <IconArrowUp class="size-4" aria-hidden="true" />
                      </Button>
                      <Button type="button" variant="outline" size="icon" :disabled="index === form.highlights.length - 1" :aria-label="t('admin.shopContent.about.highlights.moveDown', { n: num(index + 1) })" data-slot="highlight-down" @click="moveHighlight(index, 1)">
                        <IconArrowDown class="size-4" aria-hidden="true" />
                      </Button>
                      <Button type="button" variant="outline" size="icon" :aria-label="t('admin.shopContent.about.highlights.remove', { n: num(index + 1) })" data-slot="highlight-remove" @click="removeHighlight(index)">
                        <IconTrash class="size-4" aria-hidden="true" />
                      </Button>
                    </div>
                  </div>
                  <div class="grid gap-3 sm:grid-cols-2">
                    <ShopContentField :id="ID(`highlights.${index}.titleFa`)" :label="`${t('admin.shopContent.about.highlights.titleLabel')} · ${t('admin.shopContent.languages.fa')}`" :help="counter(row.titleFa, ABOUT_HIGHLIGHT_TITLE_MAX)" :error="error(`highlights.${index}.titleFa`)">
                      <template #default="{ describedBy, invalid }">
                        <Input :id="ID(`highlights.${index}.titleFa`)" v-model="row.titleFa" dir="rtl" autocomplete="off" :aria-invalid="invalid" :aria-describedby="describedBy" />
                      </template>
                    </ShopContentField>
                    <ShopContentField :id="ID(`highlights.${index}.titleEn`)" :label="`${t('admin.shopContent.about.highlights.titleLabel')} · ${t('admin.shopContent.languages.en')}`" :help="counter(row.titleEn, ABOUT_HIGHLIGHT_TITLE_MAX)" :error="error(`highlights.${index}.titleEn`)">
                      <template #default="{ describedBy, invalid }">
                        <Input :id="ID(`highlights.${index}.titleEn`)" v-model="row.titleEn" dir="ltr" autocomplete="off" :aria-invalid="invalid" :aria-describedby="describedBy" />
                      </template>
                    </ShopContentField>
                    <ShopContentField :id="ID(`highlights.${index}.lineFa`)" :label="`${t('admin.shopContent.about.highlights.lineLabel')} · ${t('admin.shopContent.languages.fa')}`" :help="counter(row.lineFa, ABOUT_HIGHLIGHT_LINE_MAX)" :error="error(`highlights.${index}.lineFa`)">
                      <template #default="{ describedBy, invalid }">
                        <Input :id="ID(`highlights.${index}.lineFa`)" v-model="row.lineFa" dir="rtl" autocomplete="off" :aria-invalid="invalid" :aria-describedby="describedBy" />
                      </template>
                    </ShopContentField>
                    <ShopContentField :id="ID(`highlights.${index}.lineEn`)" :label="`${t('admin.shopContent.about.highlights.lineLabel')} · ${t('admin.shopContent.languages.en')}`" :help="counter(row.lineEn, ABOUT_HIGHLIGHT_LINE_MAX)" :error="error(`highlights.${index}.lineEn`)">
                      <template #default="{ describedBy, invalid }">
                        <Input :id="ID(`highlights.${index}.lineEn`)" v-model="row.lineEn" dir="ltr" autocomplete="off" :aria-invalid="invalid" :aria-describedby="describedBy" />
                      </template>
                    </ShopContentField>
                  </div>
                </li>
              </ul>
              <p v-else class="text-muted-foreground text-sm" data-slot="highlights-empty">{{ t("admin.shopContent.about.highlights.empty") }}</p>
              <p v-if="error('highlights')" class="text-destructive text-sm" role="alert">{{ error("highlights") }}</p>
              <div class="flex flex-wrap items-center gap-3">
                <Button v-if="form.highlights.length < ABOUT_HIGHLIGHTS_MAX" type="button" variant="outline" size="sm" data-slot="add-highlight" @click="addHighlight">
                  <IconPlus class="size-4" aria-hidden="true" />
                  {{ t("admin.shopContent.about.highlights.add") }}
                </Button>
                <span class="text-muted-foreground text-sm" data-slot="highlight-count">{{ t("admin.shopContent.links.count", { count: num(form.highlights.length), max: num(ABOUT_HIGHLIGHTS_MAX) }) }}</span>
              </div>
            </CardContent>
          </Card>

          <Card data-slot="about-card-body">
            <CardHeader>
              <CardTitle class="text-base">{{ t("admin.shopContent.about.body.title") }}</CardTitle>
              <CardDescription>{{ t("admin.shopContent.about.body.description") }}</CardDescription>
            </CardHeader>
            <CardContent class="grid gap-4 lg:grid-cols-2">
              <ClientOnly>
                <ShopContentRichEditor :id="ID('bodyHtmlFa')" v-model="form.bodyHtmlFa" :label="t('admin.shopContent.languages.fa')" dir="rtl" :error="error('bodyHtmlFa')" />
                <ShopContentRichEditor :id="ID('bodyHtmlEn')" v-model="form.bodyHtmlEn" :label="t('admin.shopContent.languages.en')" dir="ltr" :error="error('bodyHtmlEn')" />
                <template #fallback>
                  <Skeleton class="h-64 w-full rounded-md" />
                  <Skeleton class="h-64 w-full rounded-md" />
                </template>
              </ClientOnly>
            </CardContent>
          </Card>
        </fieldset>

        <div class="grid justify-items-end gap-1">
          <div class="flex flex-wrap items-center justify-end gap-3">
            <p v-if="stale" class="text-muted-foreground text-sm">{{ t("admin.shopContent.stale.saveDisabled") }}</p>
            <Button type="submit" :disabled="!canSave" data-slot="about-save">{{ saving ? t("admin.shopContent.saving") : t("admin.shopContent.about.save") }}</Button>
          </div>
          <p class="text-muted-foreground text-sm" data-slot="publish-note">{{ t("admin.shopContent.about.publishNote") }}</p>
        </div>
      </form>
    </template>
  </div>
</template>
