<script setup lang="ts">
import { toast } from "vue-sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ADMIN_NAV_ICONS } from "~/components/admin/admin-nav-icons";
import ProductBasicsFields from "~/components/admin/ProductBasicsFields.vue";
import ProductClassification from "~/components/admin/ProductClassification.vue";
import ProductDetailRows from "~/components/admin/ProductDetailRows.vue";
import ProductImages from "~/components/admin/ProductImages.vue";
import ProductPrices from "~/components/admin/ProductPrices.vue";
import { productFormKey } from "~/composables/admin/product-form-context";
import { useAdminBreadcrumbs } from "~/composables/admin/useAdminBreadcrumbs";
import { useAdminProductDocument, useEnabledSizes, useProductMutations } from "~/composables/admin/useAdminProduct";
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
const firstTabWithError = () => {
  const keys = Object.keys(errors);
  if (keys.some((key) => key.startsWith("detailRows"))) return "details";
  if (keys.some((key) => key.startsWith("prices"))) return "prices";
  if (keys.some((key) => key.startsWith("images") || key === "primaryMediaObjectId")) return "images";
  if (keys.some((key) => ["brandId", "noteIds", "occasionIds", "gender", "temperature"].includes(key))) return "classification";
  return "basics";
};

async function submit() {
  resetErrors();
  Object.assign(errors, detailRowErrors(form), priceErrors(form));
  if (Object.keys(errors).length > 0) {
    tab.value = firstTabWithError();
    toast.error(t("admin.products.form.toast.fixErrors"));
    return;
  }
  const body = formToBody(form);
  try {
    if (!editing.value) {
      const created = await create.mutateAsync(body);
      toast.success(t("admin.products.form.toast.created"));
      await navigateTo(localizedPath(`/admin/products/${created.id}`, digitLocale.value));
    } else {
      apply(await save.mutateAsync({ id: id.value, body, expectedUpdatedAt: loaded.value!.updatedAt }));
      toast.success(t("admin.products.form.toast.saved"));
    }
  } catch (error) {
    const parsed = parseApiError(error);
    const fieldErrors = parseFieldErrors(error);
    if (parsed.code === "stale_version") {
      stale.value = ((error as { data?: { data?: { current?: AdminProductDocument } } }).data?.data?.current as AdminProductDocument | undefined) ?? null;
    } else if (parsed.code === "media_invalid") {
      // A staged upload is gone or not this admin's: say so and let them pick the file again.
      tab.value = "images";
      toast.error(t("admin.media.errors.mediaInvalid"));
    } else if (Object.keys(fieldErrors).length > 0) {
      Object.assign(errors, mapServerFieldErrors(fieldErrors));
      tab.value = firstTabWithError();
      toast.error(t("admin.products.form.toast.fixErrors"));
    } else if (parsed.status !== 401 && parsed.status !== 403) {
      toast.error(t("admin.products.form.toast.saveFailed"));
    }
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
        <template v-if="canSave" #actions>
          <Badge v-if="loaded" :variant="statusVariant[loaded.status]">{{ t(`admin.products.status.${loaded.status}`) }}</Badge>
          <Button type="button" :disabled="saving || uploading" :title="uploading ? t('admin.products.form.images.uploading') : undefined" @click="submit">{{ saving ? t("admin.products.form.saving") : t("admin.products.form.save") }}</Button>
        </template>
        <template v-else #actions>
          <Badge v-if="loaded" :variant="statusVariant[loaded.status]">{{ t(`admin.products.status.${loaded.status}`) }}</Badge>
        </template>
      </AdminPageHeader>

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
  </div>
</template>
