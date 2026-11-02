<script setup lang="ts">
import { toast } from "vue-sonner";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ADMIN_NAV_ICONS } from "~/components/admin/admin-nav-icons";
import AdminAnalyticsStrip from "~/components/admin/AdminAnalyticsStrip.vue";
import ProductBasicsFields from "~/components/admin/ProductBasicsFields.vue";
import ProductClassification from "~/components/admin/ProductClassification.vue";
import ProductDetailRows from "~/components/admin/ProductDetailRows.vue";
import ProductImages from "~/components/admin/ProductImages.vue";
import ProductPrices from "~/components/admin/ProductPrices.vue";
import { productFormKey } from "~/composables/admin/product-form-context";
import { useAdminBreadcrumbs } from "~/composables/admin/useAdminBreadcrumbs";
import { useAdminProductDocument, useEnabledSizes, useProductMutations, useProductStateMutations, type ProductStateAction } from "~/composables/admin/useAdminProduct";
import {
  detailRowErrors,
  emptyProductForm,
  formFromDocument,
  formToBody,
  mapServerFieldErrors,
  priceErrors,
  slugForName,
  toPublicationDraft,
  type ProductForm,
} from "~/utils/product-form";
import type { AdminProductDocument } from "~~/shared/schemas/admin-products";
import { parseApiError, parseFieldErrors } from "~~/shared/utils/api-error-client";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";
import { localizedPath } from "~~/shared/utils/locale-path";
import { evaluatePublicationReadiness, PUBLICATION_SECTION, type ProductSection } from "~~/shared/utils/publication-readiness";

// The product page (admin-products spec): one page for create and edit, Variant B tabs. The server
// enforces every rule; this page shows the readiness live, keeps the form state, and maps the
// API's errors back to fields. Prices and images join as their own tabs later.
const props = defineProps<{ productId?: string }>();

const { t, locale } = useI18n();
const { session } = useAuthSession();
const digitLocale = computed(() => (locale.value === "en" ? "en" : "fa"));
const permissions = computed(() => (session.value?.loggedIn ? (session.value.user?.permissions ?? []) : []));

const editing = computed(() => Boolean(props.productId));
const id = computed(() => props.productId ?? "");
const document = editing.value ? useAdminProductDocument(id) : null;
const { create, save } = useProductMutations();
const { transition, availability } = useProductStateMutations();

// ---- form state ----
const form = reactive<ProductForm>(emptyProductForm());
const errors = reactive<Record<string, string>>({});
const resetErrors = () => Object.keys(errors).forEach((key) => Reflect.deleteProperty(errors, key));
const loaded = ref<AdminProductDocument | undefined>();
const stale = ref<AdminProductDocument | null>(null);
const tab = ref<ProductSection>("basics");

function apply(next: AdminProductDocument) {
  loaded.value = next;
  stale.value = null;
  Object.assign(form, formFromDocument(next));
  resetErrors();
}
if (document) watch(() => document.data.value, (next) => { if (next && !loaded.value) apply(next); }, { immediate: true });

// The slug follows the English name until the admin edits it (or the perfume already has one).
watch(() => form.nameEn, (name) => {
  if (!form.slugTouched) form.slug = slugForName(name);
});

const canEdit = (section: ProductSection) => {
  if (editing.value) return (loaded.value?.editableSections ?? []).includes(section);
  if (section === "prices") return permissions.value.includes("create-products") && permissions.value.includes("manage-product-prices");
  if (section === "images") return permissions.value.includes("create-products") && permissions.value.includes("manage-product-images");
  return ["basics", "classification", "details"].includes(section) && permissions.value.includes("create-products");
};
// The lifecycle actions need their own permission; a page without any editable section can still offer them.
const status = computed(() => loaded.value?.status ?? "draft");
const canPublish = computed(() => permissions.value.includes("publish-products") && status.value === "draft");
const canArchive = computed(() => editing.value && permissions.value.includes("archive-products") && status.value !== "archived");
const canRestore = computed(() => editing.value && permissions.value.includes("archive-products") && status.value === "archived");
const canSetAvailability = computed(() => editing.value && permissions.value.includes("manage-product-availability") && status.value === "published");
const saveLabelKey = computed(() => ({ draft: "save", published: "saveKeep", archived: "saveArchived" })[status.value]);
const canSave = computed(() => (["basics", "classification", "details", "prices", "images"] as const).some(canEdit));
const clearError = (field: string) => { Reflect.deleteProperty(errors, field); };
// An existing product carries the enabled sizes in its document; a new one asks for them.
const sizeOptions = useEnabledSizes(computed(() => !editing.value));
const enabledSizes = computed(() => (editing.value ? (loaded.value?.enabledSizes ?? []) : (sizeOptions.data.value?.items ?? [])));
// Uploads in flight: the save waits for them, so an image is never half-attached.
const uploads = reactive(new Set<string>());
const setUploading = (key: string, busy: boolean) => (busy ? uploads.add(key) : uploads.delete(key));
const uploading = computed(() => uploads.size > 0);
provide(productFormKey, { form, errors, canEdit, clearError, enabledSizes, setUploading });

// ---- readiness ----
const readiness = computed(() =>
  evaluatePublicationReadiness(toPublicationDraft(form), { enabledSizeIds: enabledSizes.value.map((size) => size.id) }),
);
const metCount = computed(() => readiness.value.requirements.filter((requirement) => requirement.met).length);
const missingIn = (section: ProductSection) => readiness.value.missing.filter((key) => PUBLICATION_SECTION[key] === section).length;
const tabs = ["basics", "classification", "details", "prices", "images"] as const;

// ---- header ----
const title = computed(() => {
  if (!editing.value) return t("admin.products.form.titleNew");
  const preferred = locale.value === "en" ? form.nameEn : form.nameFa;
  return preferred || form.nameEn || form.nameFa || t("admin.products.name.untitled");
});
const breadcrumbs = useAdminBreadcrumbs();
watchEffect(() => {
  breadcrumbs.set([
    { labelKey: "admin.nav.groups.catalog" },
    { labelKey: "admin.nav.items.products", to: localizedPath("/admin/products", digitLocale.value) },
    { label: title.value },
  ]);
});
onBeforeUnmount(() => breadcrumbs.set(null));
useHead({ title });

// ---- saving ----
const saving = computed(() => create.isPending.value || save.isPending.value);
const changingState = computed(() => transition.isPending.value || availability.isPending.value);
const busy = computed(() => saving.value || changingState.value);
const firstTabWithError = () => {
  const keys = Object.keys(errors);
  if (keys.some((key) => key.startsWith("detailRows"))) return "details";
  if (keys.some((key) => key.startsWith("prices"))) return "prices";
  if (keys.some((key) => key.startsWith("images") || key === "primaryMediaObjectId")) return "images";
  if (keys.some((key) => ["brandId", "noteIds", "occasionIds", "gender", "temperature"].includes(key))) return "classification";
  return "basics";
};

/** The client-side checks; a failure marks the fields and opens the first tab with an error. */
function checkForm(): boolean {
  resetErrors();
  Object.assign(errors, detailRowErrors(form), priceErrors(form));
  if (Object.keys(errors).length === 0) return true;
  tab.value = firstTabWithError();
  toast.error(t("admin.products.form.toast.fixErrors"));
  return false;
}

/** Shows what the API refused: the newer version, a lost upload, or the fields (and tab) to fix. */
function showError(error: unknown, blockedKey = "admin.products.form.toast.fixErrors") {
  const parsed = parseApiError(error);
  const fieldErrors = parseFieldErrors(error);
  if (parsed.code === "stale_version") {
    stale.value = ((error as { data?: { data?: { current?: AdminProductDocument } } }).data?.data?.current as AdminProductDocument | undefined) ?? null;
  } else if (parsed.code === "media_invalid") {
    // A staged upload is gone or not this admin's: say so and let them pick the file again.
    tab.value = "images";
    toast.error(t("admin.media.errors.mediaInvalid"));
  } else if (parsed.code === "invalid_transition") {
    toast.error(t("admin.products.toast.invalidTransition"));
  } else if (Object.keys(fieldErrors).length > 0) {
    Object.assign(errors, mapServerFieldErrors(fieldErrors));
    tab.value = firstTabWithError();
    toast.error(t(blockedKey));
  } else if (parsed.status !== 401 && parsed.status !== 403) {
    toast.error(t("admin.products.form.toast.saveFailed"));
  }
}

/** Creates or saves the form as it is; the saved document, or nothing after the error has been shown. */
async function persist(): Promise<AdminProductDocument | undefined> {
  if (!checkForm()) return undefined;
  const body = formToBody(form);
  try {
    return editing.value ? await save.mutateAsync({ id: id.value, body, expectedUpdatedAt: loaded.value!.updatedAt }) : await create.mutateAsync(body);
  } catch (error) {
    showError(error);
    return undefined;
  }
}

async function submit() {
  const saved = await persist();
  if (!saved) return;
  if (!editing.value) {
    toast.success(t("admin.products.form.toast.created"));
    await navigateTo(localizedPath(`/admin/products/${saved.id}`, digitLocale.value));
  } else {
    apply(saved);
    toast.success(t("admin.products.form.toast.saved"));
  }
}

// Whether the form differs from the loaded document: publishing saves first only when it does.
const formDirty = computed(() => !loaded.value || JSON.stringify(formToBody(form)) !== JSON.stringify(formToBody(formFromDocument(loaded.value))));

/** Takes the new version and status of an action without touching what the admin has typed. */
const adopt = (next: AdminProductDocument) => {
  loaded.value = next;
  stale.value = null;
};

/**
 * Publish: saves the form first when it has changes (or the product is new), then asks the server to
 * publish. The server runs the full publication rules; when it refuses, the draft stays saved and the
 * tabs with missing requirements are marked.
 */
async function publish() {
  let current = formDirty.value || !editing.value ? await persist() : loaded.value;
  if (!current) return;
  const created = !editing.value;
  if (!created) apply(current);
  try {
    current = await transition.mutateAsync({ id: current.id, action: "publish", expectedUpdatedAt: current.updatedAt });
    toast.success(t("admin.products.toast.published"));
    if (created) await navigateTo(localizedPath(`/admin/products/${current.id}`, digitLocale.value));
    else apply(current);
  } catch (error) {
    if (created) {
      toast.error(t("admin.products.form.toast.savedNotPublished"));
      await navigateTo(localizedPath(`/admin/products/${current.id}`, digitLocale.value));
    } else showError(error, "admin.products.form.toast.publishBlocked");
  }
}

const archiveOpen = ref(false);
async function changeState(action: Exclude<ProductStateAction, "publish">) {
  try {
    adopt(await transition.mutateAsync({ id: id.value, action, expectedUpdatedAt: loaded.value!.updatedAt }));
    toast.success(t(action === "archive" ? "admin.products.toast.archived" : "admin.products.toast.restored"));
  } catch (error) {
    const parsed = parseApiError(error);
    if (parsed.code === "stale_version" || parsed.code === "invalid_transition") showError(error);
    else if (parsed.status !== 401 && parsed.status !== 403) toast.error(t("admin.products.toast.stateFailed"));
  }
}
async function setAvailable(available: boolean) {
  try {
    adopt(await availability.mutateAsync({ id: id.value, available, expectedUpdatedAt: loaded.value!.updatedAt }));
    toast.success(t(available ? "admin.products.toast.availableOn" : "admin.products.toast.availableOff"));
  } catch (error) {
    const parsed = parseApiError(error);
    if (parsed.code === "stale_version" || parsed.code === "invalid_transition") showError(error);
    else if (parsed.status !== 401 && parsed.status !== 403) toast.error(t("admin.products.toast.stateFailed"));
  }
}
const loadLatest = async () => {
  if (stale.value) apply(stale.value);
  else if (document) apply((await document.refetch()).data!);
};

const notFound = computed(() => document?.isError.value && parseApiError(document.error.value).status === 404);
const statusVariant = { draft: "secondary", published: "default", archived: "outline" } as const;
</script>

<template>
  <div class="mx-auto grid w-full max-w-3xl gap-4">
    <template v-if="editing && !loaded">
      <div v-if="notFound" role="alert" class="grid justify-items-center gap-2 rounded-lg border p-10 text-center">
        <h1 class="text-xl font-semibold">{{ t("admin.products.form.notFound.title") }}</h1>
        <p class="text-muted-foreground text-sm">{{ t("admin.products.form.notFound.description") }}</p>
        <Button as-child variant="outline"><NuxtLink :to="localizedPath('/admin/products', digitLocale)">{{ t("admin.products.form.back") }}</NuxtLink></Button>
      </div>
      <div v-else-if="document?.isError.value" role="alert" class="flex flex-col items-start gap-3 rounded-lg border p-4">
        <p class="text-sm font-medium">{{ t("admin.products.form.loadError") }}</p>
        <Button type="button" variant="outline" size="sm" @click="document?.refetch()">{{ t("admin.shell.retry") }}</Button>
      </div>
      <div v-else class="grid gap-3" data-slot="product-loading" aria-busy="true">
        <Skeleton class="h-10 w-2/3" />
        <Skeleton class="h-10 w-full" />
        <Skeleton class="h-64 w-full" />
      </div>
    </template>

    <template v-else>
      <AdminPageHeader :title="title" :icon="ADMIN_NAV_ICONS.products">
        <template #actions>
          <div class="flex flex-wrap items-center justify-end gap-2">
            <Badge v-if="loaded" :variant="statusVariant[loaded.status]">{{ t(`admin.products.status.${loaded.status}`) }}</Badge>
            <div v-if="canSetAvailability" class="flex items-center gap-2">
              <Switch id="product-available" :model-value="loaded?.availability === 'available'" :disabled="busy" @update:model-value="(value: boolean) => setAvailable(value)" />
              <Label for="product-available" class="text-sm" :title="t('admin.products.form.availability.hint')">{{ t("admin.products.form.availability.label") }}</Label>
            </div>
            <Button v-if="canArchive" type="button" variant="outline" :disabled="busy || uploading" @click="archiveOpen = true">{{ t("admin.products.form.archive") }}</Button>
            <Button v-if="canRestore" type="button" variant="outline" :disabled="busy" @click="changeState('restore')">{{ t("admin.products.form.restore") }}</Button>
            <Button v-if="canSave" type="button" :variant="canPublish ? 'outline' : 'default'" :disabled="busy || uploading" :title="uploading ? t('admin.products.form.images.uploading') : undefined" @click="submit">{{ saving ? t("admin.products.form.saving") : t(`admin.products.form.${saveLabelKey}`) }}</Button>
            <Button v-if="canPublish" type="button" :disabled="busy || uploading" :title="uploading ? t('admin.products.form.images.uploading') : undefined" @click="publish">{{ changingState ? t("admin.products.form.publishing") : t("admin.products.form.publish") }}</Button>
          </div>
        </template>
      </AdminPageHeader>
      <AdminAnalyticsStrip v-if="editing && loaded" :id="id" strip-key="product" />

      <p v-if="!canSave" class="bg-muted text-muted-foreground rounded-lg border px-4 py-3 text-sm" role="status" data-slot="read-only">{{ t("admin.products.form.readOnly") }}</p>
      <div v-if="stale" role="alert" class="border-destructive/40 bg-destructive/5 grid gap-1 rounded-lg border px-4 py-3 text-sm" data-slot="stale-version">
        <p class="font-medium">{{ t("admin.products.form.stale.title") }}</p>
        <p class="text-muted-foreground">{{ t("admin.products.form.stale.description") }}</p>
        <div class="mt-1"><Button type="button" variant="outline" size="sm" @click="loadLatest">{{ t("admin.products.form.stale.load") }}</Button></div>
      </div>

      <p class="text-muted-foreground text-sm" role="status">
        {{ t("admin.products.form.readiness", { met: toLocaleDigits(String(metCount), digitLocale), total: toLocaleDigits(String(readiness.requirements.length), digitLocale) }) }}
      </p>

      <Tabs v-model="tab" class="w-full">
        <TabsList class="grid h-auto w-full grid-cols-5">
          <TabsTrigger v-for="name in tabs" :key="name" :value="name" class="gap-1.5">
            {{ t(`admin.products.form.tabs.${name}`) }}
            <span v-if="missingIn(name)" class="bg-destructive size-1.5 rounded-full" :title="t('admin.products.form.readinessHint')" data-slot="tab-dot" />
          </TabsTrigger>
        </TabsList>
        <TabsContent value="basics" class="mt-4"><Card><CardContent><ProductBasicsFields /></CardContent></Card></TabsContent>
        <TabsContent value="classification" class="mt-4"><ProductClassification /></TabsContent>
        <TabsContent value="details" class="mt-4"><Card><CardContent><ProductDetailRows /></CardContent></Card></TabsContent>
        <TabsContent value="prices" class="mt-4"><Card><CardContent><ProductPrices /></CardContent></Card></TabsContent>
        <TabsContent value="images" class="mt-4"><Card><CardContent><ProductImages /></CardContent></Card></TabsContent>
      </Tabs>
    </template>

    <AlertDialog v-model:open="archiveOpen">
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{{ t("admin.products.archiveDialog.title") }}</AlertDialogTitle>
          <AlertDialogDescription>{{ t("admin.products.archiveDialog.description", { name: title }) }}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{{ t("admin.products.archiveDialog.cancel") }}</AlertDialogCancel>
          <AlertDialogAction variant="destructive" @click="changeState('archive')">{{ t("admin.products.archiveDialog.confirm") }}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>
</template>
