<script setup lang="ts">
import { toast } from "vue-sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import ShopContentField from "~/components/admin/ShopContentField.vue";
import { currentContentOf, useFaqMutations } from "~/composables/admin/useAdminShopContent";
import { FAQ_ANSWER_MAX, FAQ_QUESTION_MAX, faqCreateSchema, faqUpdateSchema, type AdminFaq } from "~~/shared/schemas/admin-shop-content";
import { parseApiError, parseFieldErrors } from "~~/shared/utils/api-error-client";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";

// Add and edit one FAQ entry (admin-shop-content spec "FAQ tab"): the Persian question and answer first, the English
// beside them, each with its own direction and a live counter. Edit sends the version it loaded; a stale save keeps the
// typed text and waits for Reload, and an entry deleted meanwhile closes the dialog. Changes report `dirty` so the
// page's discard guard covers them; Cancel and Escape discard them.
const props = defineProps<{ faq: AdminFaq | null }>();
const open = defineModel<boolean>("open", { required: true });
const emit = defineEmits<{ dirty: [value: boolean] }>();

const { t, locale } = useI18n();
const num = (value: number) => toLocaleDigits(String(value), locale.value === "en" ? "en" : "fa");
const mutations = useFaqMutations();

type Field = "questionFa" | "questionEn" | "answerFa" | "answerEn";
const FIELDS: Field[] = ["questionFa", "answerFa", "questionEn", "answerEn"];
const MAX: Record<Field, number> = { questionFa: FAQ_QUESTION_MAX, questionEn: FAQ_QUESTION_MAX, answerFa: FAQ_ANSWER_MAX, answerEn: FAQ_ANSWER_MAX };
const empty = (): Record<Field, string> => ({ questionFa: "", questionEn: "", answerFa: "", answerEn: "" });

const form = reactive(empty());
const baseline = ref("");
const version = ref("");
const attempted = ref(false);
const serverErrors = ref<Partial<Record<Field, string>>>({});
const stale = ref(false);
const staleCurrent = ref<AdminFaq | null>(null);
const formEl = ref<HTMLFormElement | null>(null);
const editing = computed(() => props.faq !== null);
const signature = () => JSON.stringify(FIELDS.map((field) => form[field]));

function load(source: AdminFaq | null) {
  Object.assign(form, source ? { questionFa: source.questionFa, questionEn: source.questionEn, answerFa: source.answerFa, answerEn: source.answerEn } : empty());
  baseline.value = signature();
  version.value = source?.updatedAt ?? "";
  attempted.value = false;
  serverErrors.value = {};
  stale.value = false;
  staleCurrent.value = null;
}
// Each opening starts from the entry being edited (or empty) with no leftover errors.
watch(open, (isOpen) => isOpen && load(props.faq), { immediate: true });

const dirty = computed(() => open.value && signature() !== baseline.value);
watch(dirty, (value) => emit("dirty", value), { immediate: true });
// A server error belongs to the value that was sent; changing anything clears it.
watch(signature, () => (serverErrors.value = {}));

const body = () => (editing.value ? { ...form, expectedUpdatedAt: version.value } : { ...form });
const validation = computed(() => (editing.value ? faqUpdateSchema : faqCreateSchema).safeParse(body()));
const messageOf = (field: Field, code: string) => {
  if (code === "required") return t("admin.shopContent.errors.required");
  if (code === "too_long") return t("admin.shopContent.errors.tooLong", { max: num(MAX[field]) });
  if (code === "invalid") return t("admin.shopContent.errors.invalid.text");
  return t("admin.shopContent.errors.unknown");
};
/** Once Save was tried the form validates live, so a fixed field stops being flagged as soon as it is fixed. */
const errors = computed<Partial<Record<Field, string>>>(() => {
  const result: Partial<Record<Field, string>> = { ...serverErrors.value };
  if (attempted.value && !validation.value.success) {
    for (const issue of validation.value.error.issues) {
      const field = issue.path[0] as Field;
      if (FIELDS.includes(field)) result[field] ??= messageOf(field, issue.message);
    }
  }
  return result;
});

const pending = computed(() => mutations.create.isPending.value || mutations.update.isPending.value);
const canSave = computed(() => !pending.value && !stale.value && (!editing.value || signature() !== baseline.value));
const length = (value: string) => value.replace(/\r\n?/g, "\n").trim().length;
const counter = (field: Field) => t("admin.shopContent.faq.counter", { count: num(length(form[field])), max: num(MAX[field]) });

async function focusFirstInvalid() {
  await nextTick();
  formEl.value?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
}

async function submit() {
  if (!canSave.value) return;
  attempted.value = true;
  const parsed = validation.value;
  if (!parsed.success) {
    toast.error(t("admin.shopContent.toast.invalid"));
    await focusFirstInvalid();
    return;
  }
  try {
    if (props.faq) {
      await mutations.update.mutateAsync({ id: props.faq.id, body: parsed.data });
      toast.success(t("admin.shopContent.faq.toast.saved"));
    } else {
      await mutations.create.mutateAsync(parsed.data);
      toast.success(t("admin.shopContent.faq.toast.created"));
    }
    open.value = false;
  } catch (failure) {
    const api = parseApiError(failure);
    if (api.status === 409 && api.code === "stale_content") {
      stale.value = true;
      staleCurrent.value = currentContentOf<AdminFaq>(failure);
      return;
    }
    if (api.status === 404 && props.faq) {
      toast.error(t("admin.shopContent.faq.toast.goneMeanwhile"));
      open.value = false;
      await mutations.reload();
      return;
    }
    if (api.status === 400) {
      serverErrors.value = Object.fromEntries(
        Object.entries(parseFieldErrors(failure))
          .filter(([path]) => FIELDS.includes(path as Field))
          .map(([path, codes]) => [path, messageOf(path as Field, codes[0] ?? "")]),
      );
      toast.error(t("admin.shopContent.toast.invalid"));
      await focusFirstInvalid();
      return;
    }
    if (![401, 403].includes(api.status ?? 0)) toast.error(t("admin.shopContent.toast.failed"));
  }
}

function reload() {
  if (staleCurrent.value) load(staleCurrent.value);
}

const ID = (field: Field) => `faq-${field}`;
const describedBy = (field: Field, base: string | undefined) => [base, `${ID(field)}-counter`].filter(Boolean).join(" ");
const LANGUAGES = [
  { code: "fa", dir: "rtl", question: "questionFa", answer: "answerFa" },
  { code: "en", dir: "ltr", question: "questionEn", answer: "answerEn" },
] as const;
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent class="sm:max-w-3xl" data-slot="faq-dialog">
      <DialogHeader>
        <DialogTitle>{{ editing ? t("admin.shopContent.faq.dialog.editTitle") : t("admin.shopContent.faq.dialog.createTitle") }}</DialogTitle>
        <DialogDescription>{{ t("admin.shopContent.faq.dialog.description") }}</DialogDescription>
      </DialogHeader>
      <div v-if="stale" class="flex flex-wrap items-center gap-3 rounded-lg border p-3 text-sm" role="alert" data-slot="stale-notice">
        <div class="grid flex-1 gap-0.5">
          <p class="font-medium">{{ t("admin.shopContent.stale.title") }}</p>
          <p class="text-muted-foreground">{{ t("admin.shopContent.stale.description") }}</p>
        </div>
        <Button type="button" variant="outline" size="sm" :disabled="!staleCurrent" @click="reload">{{ t("admin.shopContent.stale.reload") }}</Button>
      </div>
      <form ref="formEl" class="grid gap-4" novalidate @submit.prevent="submit">
        <fieldset :disabled="pending" class="m-0 grid min-w-0 gap-4 border-0 p-0 md:grid-cols-2">
          <div v-for="language in LANGUAGES" :key="language.code" class="grid content-start gap-4" :data-slot="`faq-fields-${language.code}`">
            <p class="text-sm font-semibold">{{ t(`admin.shopContent.languages.${language.code}`) }}</p>
            <ShopContentField :id="ID(language.question)" :label="t('admin.shopContent.faq.dialog.question')" :error="errors[language.question]">
              <template #default="{ describedBy: base, invalid }">
                <Input
                  :id="ID(language.question)"
                  v-model="form[language.question]"
                  :dir="language.dir"
                  autocomplete="off"
                  :aria-invalid="invalid"
                  :aria-describedby="describedBy(language.question, base)"
                />
                <p :id="`${ID(language.question)}-counter`" class="text-muted-foreground text-xs" aria-live="polite">{{ counter(language.question) }}</p>
              </template>
            </ShopContentField>
            <ShopContentField :id="ID(language.answer)" :label="t('admin.shopContent.faq.dialog.answer')" :error="errors[language.answer]">
              <template #default="{ describedBy: base, invalid }">
                <Textarea
                  :id="ID(language.answer)"
                  v-model="form[language.answer]"
                  :dir="language.dir"
                  rows="7"
                  :aria-invalid="invalid"
                  :aria-describedby="describedBy(language.answer, base)"
                />
                <p :id="`${ID(language.answer)}-counter`" class="text-muted-foreground text-xs" aria-live="polite">{{ counter(language.answer) }}</p>
              </template>
            </ShopContentField>
          </div>
        </fieldset>
        <DialogFooter class="items-center">
          <p v-if="stale" class="text-muted-foreground me-auto text-sm">{{ t("admin.shopContent.stale.saveDisabled") }}</p>
          <Button type="button" variant="outline" @click="open = false">{{ t("admin.shopContent.faq.dialog.cancel") }}</Button>
          <Button type="submit" data-slot="faq-save" :disabled="!canSave">
            {{ pending ? t("admin.shopContent.saving") : editing ? t("admin.shopContent.save") : t("admin.shopContent.faq.dialog.create") }}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>
