<script setup lang="ts">
import { IconExternalLink } from "@tabler/icons-vue";
import { toast } from "vue-sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import ShopContentField from "~/components/admin/ShopContentField.vue";
import ShopContentLinkList from "~/components/admin/ShopContentLinkList.vue";
import { currentContentOf, useAdminContact, useSaveContact } from "~/composables/admin/useAdminShopContent";
import { contactSaveSchema, type AdminContact } from "~~/shared/schemas/admin-shop-content";
import { parseApiError, parseFieldErrors } from "~~/shared/utils/api-error-client";
import { formatDateTime } from "~~/shared/utils/format-date";
import { localizedPath } from "~~/shared/utils/locale-path";
import { bodyFromForm, errorMessageOf, fieldId, formFromContact, formSignature, type ContactDetailsForm } from "~~/shared/utils/shop-contact-form";

// The Contact tab (admin-shop-content spec "Contact tab", "Saving, last editor and stale saves"): every
// field and both link lists of the contact record, saved as one document. The form keeps what was typed
// until the admin saves or reloads; a stale save keeps the text and waits for Reload.
const emit = defineEmits<{ dirty: [value: boolean] }>();
const { t, locale } = useI18n();
const digits = computed(() => (locale.value === "en" ? "en" : "fa"));
const query = useAdminContact();
const save = useSaveContact();
const data = computed(() => query.data.value);

const form = ref<ContactDetailsForm | null>(null);
const baseline = ref("");
const loadedVersion = ref("");
const stale = ref(false);
const staleCurrent = ref<AdminContact | null>(null);
const attempted = ref(false);
const serverErrors = ref<Record<string, string>>({});
const formEl = ref<HTMLFormElement | null>(null);

function load(contact: AdminContact) {
  form.value = formFromContact(contact);
  baseline.value = formSignature(form.value);
  loadedVersion.value = contact.updatedAt;
  stale.value = false;
  staleCurrent.value = null;
  attempted.value = false;
  serverErrors.value = {};
}
watch(
  data,
  (next) => {
    if (next && !form.value) load(next);
  },
  { immediate: true },
);

const dirty = computed(() => form.value !== null && formSignature(form.value) !== baseline.value);
watch(dirty, (value) => emit("dirty", value), { immediate: true });
// A server error belongs to the value that was sent; changing anything clears it.
watch(
  () => (form.value ? formSignature(form.value) : ""),
  () => (serverErrors.value = {}),
);

const validation = computed(() => (form.value ? contactSaveSchema.safeParse(bodyFromForm(form.value, loadedVersion.value)) : null));
/** Once Save was tried the form validates live, so a fixed field stops being flagged as soon as it is fixed. */
const errors = computed<Record<string, string>>(() => {
  const result: Record<string, string> = {};
  const message = (path: string, code: string) => {
    const { key, values } = errorMessageOf(path, code);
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
const canSave = computed(() => dirty.value && !stale.value && !saving.value);
const lastChanged = computed(() => (data.value?.updatedByName ? t("admin.shopContent.lastChanged", { name: data.value.updatedByName, time: formatDateTime(data.value.updatedAt, digits.value) }) : null));
const pagePath = (language: "fa" | "en") => localizedPath("/contact", language);

async function focusFirstInvalid() {
  await nextTick();
  formEl.value?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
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
    toast.success(t("admin.shopContent.contact.toast.saved"));
  } catch (failure) {
    const api = parseApiError(failure);
    if (api.status === 409 && api.code === "stale_content") {
      stale.value = true;
      staleCurrent.value = currentContentOf<AdminContact>(failure);
      return;
    }
    if (api.status === 400) {
      serverErrors.value = Object.fromEntries(
        Object.entries(parseFieldErrors(failure)).map(([path, codes]) => {
          const { key, values } = errorMessageOf(path, codes[0] ?? "");
          return [path, t(`admin.shopContent.errors.${key}`, values)];
        }),
      );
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

// A constant, because a literal `//` inside a template attribute trips the type-check tooling.
const URL_PLACEHOLDER = "https://";
const ID = (path: string) => fieldId(path);
// The link lists bind through these so the template needs no non-null form.
const linkModel = (group: "messagingLinks" | "socialLinks") =>
  computed({
    get: () => form.value?.[group] ?? [],
    set: (rows) => {
      if (form.value) form.value[group] = rows;
    },
  });
const messagingLinks = linkModel("messagingLinks");
const socialLinks = linkModel("socialLinks");
</script>

<template>
  <div class="grid max-w-3xl gap-4 mx-auto" data-slot="contact-tab">
    <div v-if="query.isError.value && !data" class="grid justify-items-start gap-2 rounded-lg border p-4 text-sm" role="alert" data-slot="contact-error">
      <p>{{ t("admin.shopContent.contact.loadError") }}</p>
      <Button type="button" variant="outline" size="sm" @click="query.refetch()">{{ t("admin.shopContent.retry") }}</Button>
    </div>
    <div v-else-if="!form || !data" class="grid gap-4" aria-busy="true" data-slot="contact-skeleton">
      <Skeleton v-for="n in 4" :key="n" class="h-40 w-full rounded-xl" />
    </div>
    <template v-else>
      <div class="grid gap-2">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex flex-wrap items-center gap-2">
            <h2 class="text-lg font-semibold">{{ t("admin.shopContent.contact.title") }}</h2>
            <Badge :variant="data.configured ? 'secondary' : 'outline'" data-slot="status-badge">
              {{ data.configured ? t("admin.shopContent.contact.configured") : t("admin.shopContent.contact.notConfigured") }}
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
        <p class="text-muted-foreground text-sm">{{ t("admin.shopContent.contact.description") }}</p>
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
          <Card data-slot="contact-card-email-phone">
            <CardHeader>
              <CardTitle class="text-base">{{ t("admin.shopContent.contact.emailPhone.title") }}</CardTitle>
              <CardDescription>{{ t("admin.shopContent.contact.emailPhone.description") }}</CardDescription>
            </CardHeader>
            <CardContent class="grid gap-4 sm:grid-cols-2">
              <ShopContentField :id="ID('email')" :label="t('admin.shopContent.contact.email')" :error="error('email')">
                <template #default="{ describedBy, invalid }">
                  <Input :id="ID('email')" v-model="form.email" dir="ltr" type="text" inputmode="email" autocomplete="off" :aria-invalid="invalid" :aria-describedby="describedBy" />
                </template>
              </ShopContentField>
              <ShopContentField :id="ID('phone')" :label="t('admin.shopContent.contact.phone')" :help="t('admin.shopContent.contact.phoneHelp')" :error="error('phone')">
                <template #default="{ describedBy, invalid }">
                  <Input :id="ID('phone')" v-model="form.phone" dir="ltr" type="text" inputmode="tel" autocomplete="off" :aria-invalid="invalid" :aria-describedby="describedBy" />
                </template>
              </ShopContentField>
            </CardContent>
          </Card>

          <Card data-slot="contact-card-hours">
            <CardHeader>
              <CardTitle class="text-base">{{ t("admin.shopContent.contact.hours.title") }}</CardTitle>
              <CardDescription>{{ t("admin.shopContent.contact.hours.description") }}</CardDescription>
            </CardHeader>
            <CardContent class="grid gap-4 sm:grid-cols-2">
              <ShopContentField :id="ID('hoursFa')" :label="t('admin.shopContent.languages.fa')" :error="error('hoursFa')">
                <template #default="{ describedBy, invalid }">
                  <Textarea :id="ID('hoursFa')" v-model="form.hoursFa" dir="rtl" rows="3" :aria-invalid="invalid" :aria-describedby="describedBy" />
                </template>
              </ShopContentField>
              <ShopContentField :id="ID('hoursEn')" :label="t('admin.shopContent.languages.en')" :error="error('hoursEn')">
                <template #default="{ describedBy, invalid }">
                  <Textarea :id="ID('hoursEn')" v-model="form.hoursEn" dir="ltr" rows="3" :aria-invalid="invalid" :aria-describedby="describedBy" />
                </template>
              </ShopContentField>
            </CardContent>
          </Card>

          <Card data-slot="contact-card-address">
            <CardHeader>
              <CardTitle class="text-base">{{ t("admin.shopContent.contact.address.title") }}</CardTitle>
              <CardDescription>{{ t("admin.shopContent.contact.address.description") }}</CardDescription>
            </CardHeader>
            <CardContent class="grid gap-4">
              <div class="grid gap-4 sm:grid-cols-2">
                <ShopContentField :id="ID('addressFa')" :label="t('admin.shopContent.languages.fa')" :error="error('addressFa')">
                  <template #default="{ describedBy, invalid }">
                    <Textarea :id="ID('addressFa')" v-model="form.addressFa" dir="rtl" rows="3" :aria-invalid="invalid" :aria-describedby="describedBy" />
                  </template>
                </ShopContentField>
                <ShopContentField :id="ID('addressEn')" :label="t('admin.shopContent.languages.en')" :error="error('addressEn')">
                  <template #default="{ describedBy, invalid }">
                    <Textarea :id="ID('addressEn')" v-model="form.addressEn" dir="ltr" rows="3" :aria-invalid="invalid" :aria-describedby="describedBy" />
                  </template>
                </ShopContentField>
              </div>
              <ShopContentField :id="ID('mapsUrl')" :label="t('admin.shopContent.contact.mapsUrl')" :help="t('admin.shopContent.contact.mapsHelp')" :error="error('mapsUrl')">
                <template #default="{ describedBy, invalid }">
                  <Input :id="ID('mapsUrl')" v-model="form.mapsUrl" dir="ltr" type="text" inputmode="url" autocomplete="off" :placeholder="URL_PLACEHOLDER" :aria-invalid="invalid" :aria-describedby="describedBy" />
                </template>
              </ShopContentField>
            </CardContent>
          </Card>

          <Card data-slot="contact-card-messaging">
            <CardHeader>
              <CardTitle class="text-base">{{ t("admin.shopContent.contact.messaging.title") }}</CardTitle>
              <CardDescription>{{ t("admin.shopContent.contact.messaging.description") }}</CardDescription>
            </CardHeader>
            <CardContent>
              <ShopContentLinkList v-model="messagingLinks" group="messagingLinks" :errors="errors" />
            </CardContent>
          </Card>

          <Card data-slot="contact-card-social">
            <CardHeader>
              <CardTitle class="text-base">{{ t("admin.shopContent.contact.social.title") }}</CardTitle>
              <CardDescription>{{ t("admin.shopContent.contact.social.description") }}</CardDescription>
            </CardHeader>
            <CardContent>
              <ShopContentLinkList v-model="socialLinks" group="socialLinks" :errors="errors" />
            </CardContent>
          </Card>
        </fieldset>

        <div class="flex flex-wrap items-center justify-end gap-3">
          <p v-if="stale" class="text-muted-foreground text-sm">{{ t("admin.shopContent.stale.saveDisabled") }}</p>
          <Button type="submit" :disabled="!canSave">{{ saving ? t("admin.shopContent.saving") : t("admin.shopContent.save") }}</Button>
        </div>
      </form>
    </template>
  </div>
</template>
