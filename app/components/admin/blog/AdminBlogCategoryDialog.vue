<script setup lang="ts">
import { IconInfoCircle } from "@tabler/icons-vue";
import { toast } from "vue-sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAdminBlogCategoryMutations } from "~/composables/admin/blog/useAdminBlogCategories";
import {
  BLOG_CATEGORY_NAME_MAX_LENGTH,
  BLOG_CATEGORY_SLUG_MAX_LENGTH,
  type AdminBlogCategoryRow,
} from "~~/shared/schemas/admin-blog";
import { parseApiError, parseFieldErrors } from "~~/shared/utils/api-error-client";
import { slugFromName } from "~~/shared/utils/slug";

const SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;

const props = defineProps<{ record?: AdminBlogCategoryRow | null }>();
const open = defineModel<boolean>("open", { required: true });
const emit = defineEmits<{ created: [record: AdminBlogCategoryRow]; updated: [record: AdminBlogCategoryRow] }>();

const { t } = useI18n();
const { create, update } = useAdminBlogCategoryMutations();

const nameFa = ref("");
const nameEn = ref("");
const slug = ref("");
const slugManuallyEdited = ref(false);
const errors = ref<Record<string, string[]>>({});

const editing = computed(() => Boolean(props.record));
const pending = computed(() => create.isPending.value || update.isPending.value);
const slugChangedOnEdit = computed(() => Boolean(props.record && slug.value.trim() !== props.record.slug));

const suggestedSlugFromEn = (value: string) =>
  slugFromName(value).slice(0, BLOG_CATEGORY_SLUG_MAX_LENGTH).replace(/-+$/, "");

watch(
  open,
  (isOpen) => {
    if (!isOpen) return;
    nameFa.value = props.record?.nameFa ?? "";
    nameEn.value = props.record?.nameEn ?? "";
    slug.value = props.record?.slug ?? "";
    slugManuallyEdited.value = Boolean(props.record);
    errors.value = {};
  },
  { immediate: true },
);

watch(nameEn, (value) => {
  // Auto-suggest slug from English name on creation only; never overwrite once manually edited or on edit.
  if (editing.value || slugManuallyEdited.value) return;
  slug.value = suggestedSlugFromEn(value);
});

const onSlugInput = (value: string | number) => {
  slug.value = String(value);
  slugManuallyEdited.value = true;
};

const MESSAGE_KEYS: Record<string, string> = {
  required: "required",
  too_long: "tooLong",
  duplicate_name: "duplicateName",
  duplicate_slug: "duplicateSlug",
  invalid_slug: "invalidSlug",
};

const message = (field: string) => {
  const code = errors.value[field]?.[0];
  return code ? t(`admin.blog.categories.errors.${MESSAGE_KEYS[code] ?? "invalid"}`) : "";
};

async function submit() {
  errors.value = {};
  const nextErrors: Record<string, string[]> = {};
  const trimmedFa = nameFa.value.trim();
  const trimmedEn = nameEn.value.trim();
  const trimmedSlug = slug.value.trim();

  if (!trimmedFa) nextErrors.nameFa = ["required"];
  else if (trimmedFa.length > BLOG_CATEGORY_NAME_MAX_LENGTH) nextErrors.nameFa = ["too_long"];

  if (!trimmedEn) nextErrors.nameEn = ["required"];
  else if (trimmedEn.length > BLOG_CATEGORY_NAME_MAX_LENGTH) nextErrors.nameEn = ["too_long"];

  if (!trimmedSlug) nextErrors.slug = ["required"];
  else if (trimmedSlug.length > BLOG_CATEGORY_SLUG_MAX_LENGTH) nextErrors.slug = ["too_long"];
  else if (!SLUG_PATTERN.test(trimmedSlug)) nextErrors.slug = ["invalid_slug"];

  if (Object.keys(nextErrors).length > 0) {
    errors.value = nextErrors;
    return;
  }

  const input = { nameFa: trimmedFa, nameEn: trimmedEn, slug: trimmedSlug };
  try {
    if (props.record) {
      const updated = await update.mutateAsync({ id: props.record.id, input });
      toast.success(t("admin.blog.categories.toast.updated"));
      open.value = false;
      emit("updated", updated);
    } else {
      const created = await create.mutateAsync(input);
      toast.success(t("admin.blog.categories.toast.created"));
      open.value = false;
      emit("created", created);
    }
  } catch (error) {
    const fieldErrors = parseFieldErrors(error);
    const parsed = parseApiError(error);
    if (Object.keys(fieldErrors).length > 0) {
      errors.value = fieldErrors;
    } else if (parsed.code === "duplicate_name") {
      errors.value = { nameEn: ["duplicate_name"] };
    } else if (parsed.code === "duplicate_slug") {
      errors.value = { slug: ["duplicate_slug"] };
    } else if (parsed.status !== 401 && parsed.status !== 403) {
      toast.error(t("admin.blog.categories.toast.saveFailed"));
    }
  }
}
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent class="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>{{ editing ? t("admin.blog.categories.dialog.editTitle") : t("admin.blog.categories.dialog.createTitle") }}</DialogTitle>
      </DialogHeader>
      <form class="grid gap-4" novalidate @submit.prevent="submit">
        <div class="grid gap-1.5">
          <Label for="blog-category-name-fa">{{ t("admin.blog.categories.dialog.nameFa") }}</Label>
          <Input
            id="blog-category-name-fa"
            v-model="nameFa"
            dir="rtl"
            autocomplete="off"
            :maxlength="BLOG_CATEGORY_NAME_MAX_LENGTH"
            :aria-invalid="Boolean(errors.nameFa)"
            :aria-describedby="errors.nameFa ? 'blog-category-name-fa-error' : undefined"
          />
          <p v-if="errors.nameFa" id="blog-category-name-fa-error" class="text-destructive text-sm" role="alert">
            {{ message("nameFa") }}
          </p>
        </div>

        <div class="grid gap-1.5">
          <Label for="blog-category-name-en">{{ t("admin.blog.categories.dialog.nameEn") }}</Label>
          <Input
            id="blog-category-name-en"
            v-model="nameEn"
            dir="ltr"
            autocomplete="off"
            :maxlength="BLOG_CATEGORY_NAME_MAX_LENGTH"
            :aria-invalid="Boolean(errors.nameEn)"
            :aria-describedby="errors.nameEn ? 'blog-category-name-en-error' : undefined"
          />
          <p v-if="errors.nameEn" id="blog-category-name-en-error" class="text-destructive text-sm" role="alert">
            {{ message("nameEn") }}
          </p>
        </div>

        <div class="grid gap-1.5">
          <Label for="blog-category-slug">{{ t("admin.blog.categories.dialog.slug") }}</Label>
          <Input
            id="blog-category-slug"
            :model-value="slug"
            dir="ltr"
            class="font-mono"
            autocomplete="off"
            :maxlength="BLOG_CATEGORY_SLUG_MAX_LENGTH"
            :placeholder="t('admin.blog.categories.dialog.slugPlaceholder')"
            :aria-invalid="Boolean(errors.slug)"
            :aria-describedby="errors.slug ? 'blog-category-slug-error' : 'blog-category-slug-hint'"
            @update:model-value="onSlugInput"
          />
          <p v-if="errors.slug" id="blog-category-slug-error" class="text-destructive text-sm" role="alert">
            {{ message("slug") }}
          </p>
          <p v-else id="blog-category-slug-hint" class="text-muted-foreground text-xs">
            {{ t("admin.blog.categories.dialog.slugHint") }}
          </p>
        </div>

        <p v-if="slugChangedOnEdit" class="bg-muted text-muted-foreground flex items-start gap-2 rounded-md border p-3 text-sm" role="status" data-slot="slug-redirect-notice">
          <IconInfoCircle class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>{{ t("admin.blog.categories.dialog.slugRedirectNotice") }}</span>
        </p>

        <DialogFooter>
          <Button type="button" variant="outline" @click="open = false">
            {{ t("admin.blog.categories.dialog.cancel") }}
          </Button>
          <Button type="submit" :disabled="pending">
            {{ editing ? t("admin.blog.categories.dialog.save") : t("admin.blog.categories.dialog.create") }}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>
