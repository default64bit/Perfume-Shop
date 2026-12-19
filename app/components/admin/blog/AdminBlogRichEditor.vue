<script setup lang="ts">
import {
  IconArrowBackUp, IconArrowForwardUp, IconBold, IconH2, IconH3, IconItalic, IconLink, IconList, IconListNumbers, IconPerfume, IconPhotoPlus, IconQuote,
} from "@tabler/icons-vue";
import { Editor, EditorContent } from "@tiptap/vue-3";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import BlogLinkDialog, { type BlogLinkInitial, type BlogLinkValue } from "~/components/admin/blog/BlogLinkDialog.vue";
import BlogPerfumePicker from "~/components/admin/blog/BlogPerfumePicker.vue";
import { adminUploader, precheckImage, UploadError } from "~/utils/admin-upload";
import { countBlocks, insertionPos, perfumeCardIds } from "~/utils/blog-editor-commands";
import { createBlogEditorExtensions, stripPastedHtml } from "~/utils/blog-editor-extensions";
import { BLOG_BODY_MAX_IMAGES, BLOG_BODY_MAX_PERFUME_CARDS, type BlogBodyDoc } from "~~/shared/schemas/blog-body";
import type { AdminBlogPerfumePickerItem } from "~~/shared/schemas/admin-blog";
import { emptyEditorDoc, stableStringify, toBlogBodyDoc } from "~~/shared/utils/blog-editor-json";

// The Blog article body editor (ADR-0035, admin-blog spec "Full-page two-zone Article editor"): Tiptap 3 assembled
// from single extensions and narrowed to the stored AST (H2/H3, bold, italic, the two lists, blockquote, typed links,
// plus the atomic `articleImage` and `perfumeCard` blocks). Client only (a dynamic import behind `ClientOnly`), with
// `injectCSS: false` because the production CSP blocks a runtime <style>; `dir` is set on the editor's own attributes
// only, never through Tiptap's `textDirection`, so a Persian editor stays RTL whatever the admin's UI language.
const props = defineProps<{
  id: string;
  label: string;
  dir: "rtl" | "ltr";
  modelValue: BlogBodyDoc | null;
  /** `mediaObjectId` to the preview URL of every image the article references or the admin just uploaded. */
  mediaUrls: Record<string, string>;
  /** `perfumeId` to the picker item, for the live card preview and the archived warning. */
  perfumes: Record<string, AdminBlogPerfumePickerItem>;
  error?: string;
}>();
const emit = defineEmits<{
  "update:modelValue": [doc: BlogBodyDoc | null];
  media: [mediaObjectId: string, previewUrl: string];
  perfume: [item: AdminBlogPerfumePickerItem];
}>();
const { t } = useI18n();

const labelId = computed(() => `${props.id}-label`);
const errorId = computed(() => `${props.id}-error`);
const attributes = () => ({
  id: props.id,
  dir: props.dir,
  role: "textbox",
  "aria-multiline": "true",
  "aria-labelledby": labelId.value,
  "aria-invalid": props.error ? "true" : "false",
  ...(props.error ? { "aria-describedby": errorId.value } : {}),
  class:
    "min-h-64 px-3 py-2 text-sm outline-none whitespace-pre-wrap break-words [&_p]:my-2 [&_h2]:mt-4 [&_h2]:mb-2 [&_h2]:text-xl [&_h2]:font-semibold [&_h3]:mt-3 [&_h3]:mb-1.5 [&_h3]:text-lg [&_h3]:font-semibold [&_ul]:my-2 [&_ul]:list-disc [&_ul]:ps-6 [&_ol]:my-2 [&_ol]:list-decimal [&_ol]:ps-6 [&_blockquote]:my-2 [&_blockquote]:border-s-4 [&_blockquote]:ps-3 [&_blockquote]:italic [&_a]:text-primary [&_a]:underline [&_a]:underline-offset-4",
});

const currentDoc = (instance: { getJSON: () => unknown }) => toBlogBodyDoc(instance.getJSON());
const sameDoc = (a: BlogBodyDoc | null, b: BlogBodyDoc | null) => stableStringify(a) === stableStringify(b);

const revision = ref(0);
const editor = new Editor({
  extensions: createBlogEditorExtensions({
    resolveMediaUrl: (mediaObjectId) => props.mediaUrls[mediaObjectId],
    resolvePerfume: (perfumeId) => props.perfumes[perfumeId],
  }),
  content: props.modelValue ?? emptyEditorDoc(),
  injectCSS: false,
  editorProps: { attributes: attributes(), transformPastedHTML: stripPastedHtml },
  onUpdate: ({ editor: current }) => emit("update:modelValue", currentDoc(current)),
  onTransaction: () => (revision.value += 1),
});
onBeforeUnmount(() => editor.destroy());

// A new document from outside (a save, a reload) replaces the content without counting as an edit.
watch(
  () => props.modelValue,
  (value) => {
    if (!sameDoc(value, currentDoc(editor))) editor.commands.setContent(value ?? emptyEditorDoc(), { emitUpdate: false });
  },
);
watch(
  () => [props.error, props.dir],
  () => editor.setOptions({ editorProps: { attributes: attributes(), transformPastedHTML: stripPastedHtml } }),
);

const is = (name: string, attrs?: Record<string, unknown>) => {
  void revision.value;
  return editor.isActive(name, attrs);
};
const can = (action: "undo" | "redo") => {
  void revision.value;
  return action === "undo" ? editor.can().undo() : editor.can().redo();
};

const tools = [
  { key: "h2", icon: IconH2, active: () => is("heading", { level: 2 }), run: () => editor.chain().focus().toggleHeading({ level: 2 }).run() },
  { key: "h3", icon: IconH3, active: () => is("heading", { level: 3 }), run: () => editor.chain().focus().toggleHeading({ level: 3 }).run() },
  { key: "bold", icon: IconBold, active: () => is("bold"), run: () => editor.chain().focus().toggleBold().run() },
  { key: "italic", icon: IconItalic, active: () => is("italic"), run: () => editor.chain().focus().toggleItalic().run() },
  { key: "bulletList", icon: IconList, active: () => is("bulletList"), run: () => editor.chain().focus().toggleBulletList().run() },
  { key: "orderedList", icon: IconListNumbers, active: () => is("orderedList"), run: () => editor.chain().focus().toggleOrderedList().run() },
  { key: "blockquote", icon: IconQuote, active: () => is("blockquote"), run: () => editor.chain().focus().toggleBlockquote().run() },
] as const;

// ---- Typed link dialog ----------------------------------------------------------------------------------------
const linkOpen = ref(false);
const linkInitial = ref<BlogLinkInitial>({ kind: null, href: null, perfumeId: null, path: null });
const hasLink = ref(false);
function openLink() {
  const attrs = editor.getAttributes("link") as Record<string, string | null>;
  hasLink.value = editor.isActive("link");
  const kind = attrs.kind === "perfume" || attrs.kind === "shop" || attrs.kind === "external" ? attrs.kind : attrs.href ? "external" : null;
  linkInitial.value = { kind, href: attrs.href ?? null, perfumeId: attrs.perfumeId ?? null, path: attrs.path ?? null };
  linkOpen.value = true;
}
function applyLink(value: BlogLinkValue, perfume?: AdminBlogPerfumePickerItem) {
  if (perfume) emit("perfume", perfume);
  const attrs = { kind: value.kind, href: value.href ?? null, perfumeId: value.perfumeId ?? null, path: value.path ?? null };
  const chain = editor.chain().focus();
  if (editor.state.selection.empty && !editor.isActive("link")) {
    chain.insertContent({ type: "text", text: value.label || value.href || value.path || "", marks: [{ type: "link", attrs }] }).run();
  } else {
    chain.extendMarkRange("link").setMark("link", attrs).run();
  }
}
const removeLink = () => editor.chain().focus().extendMarkRange("link").unsetLink().run();

// ---- Inline image upload ----------------------------------------------------------------------------------------
const fileInput = ref<HTMLInputElement | null>(null);
const imageStatus = ref<"idle" | "uploading" | "error">("idle");
const imageMessage = ref("");
const imageCount = computed(() => (void revision.value, countBlocks(editor, "articleImage")));
const cardCount = computed(() => (void revision.value, countBlocks(editor, "perfumeCard")));
const ERROR_KEYS: Record<string, string> = { unsupported_type: "unsupportedType", too_large: "tooLarge", not_decodable: "notDecodable", too_many_pixels: "tooManyPixels", rate_limited: "rateLimited" };

function chooseImage() {
  if (imageCount.value >= BLOG_BODY_MAX_IMAGES) {
    imageStatus.value = "error";
    imageMessage.value = t("admin.blog.editor.image.limit", { max: BLOG_BODY_MAX_IMAGES });
    return;
  }
  fileInput.value?.click();
}
async function onImagePicked(event: Event) {
  const target = event.target as HTMLInputElement;
  const file = target.files?.[0];
  target.value = "";
  if (!file) return;
  const refused = precheckImage(file);
  if (refused) {
    imageStatus.value = "error";
    imageMessage.value = t(`admin.media.errors.${ERROR_KEYS[refused]}`);
    return;
  }
  imageStatus.value = "uploading";
  imageMessage.value = t("admin.blog.editor.image.uploading");
  try {
    const media = await adminUploader.upload(file, "blog", {});
    emit("media", media.id, media.previewUrl);
    editor.chain().focus().insertContentAt(insertionPos(editor), { type: "articleImage", attrs: { mediaObjectId: media.id, alt: "", caption: null } }).run();
    imageStatus.value = "idle";
    imageMessage.value = "";
  } catch (error) {
    const code = error instanceof UploadError ? error.code : null;
    const key = code && ERROR_KEYS[code] ? ERROR_KEYS[code] : error instanceof UploadError && error.network ? "network" : "failed";
    imageStatus.value = "error";
    imageMessage.value = t(`admin.media.errors.${key}`);
  }
}

// ---- Inline Perfume card ---------------------------------------------------------------------------------------
const cardOpen = ref(false);
const cardIds = computed(() => (void revision.value, perfumeCardIds(editor)));
function insertCard(item: AdminBlogPerfumePickerItem) {
  if (cardIds.value.includes(item.id) || cardCount.value >= BLOG_BODY_MAX_PERFUME_CARDS) return;
  emit("perfume", item);
  editor.chain().focus().insertContentAt(insertionPos(editor), { type: "perfumeCard", attrs: { perfumeId: item.id } }).run();
  cardOpen.value = false;
}
</script>

<template>
  <div class="grid content-start gap-1.5" data-slot="blog-rich-editor" :data-dir="dir">
    <Label :id="labelId" as="span" class="text-sm leading-none font-medium">{{ label }}</Label>
    <div class="bg-background focus-within:border-ring focus-within:ring-ring/50 has-[[aria-invalid=true]]:border-destructive rounded-md border focus-within:ring-3">
      <div class="flex flex-wrap items-center gap-1 border-b p-1" role="toolbar" :aria-label="t('admin.blog.editor.toolbar', { language: label })" data-slot="rich-toolbar">
        <Button
          v-for="tool in tools"
          :key="tool.key"
          type="button"
          :variant="tool.active() ? 'secondary' : 'ghost'"
          size="icon-sm"
          :aria-label="t(`admin.blog.editor.tools.${tool.key}`)"
          :aria-pressed="tool.active()"
          :data-slot="`tool-${tool.key}`"
          @click="tool.run()"
        >
          <component :is="tool.icon" aria-hidden="true" />
        </Button>
        <Button type="button" :variant="is('link') ? 'secondary' : 'ghost'" size="icon-sm" :aria-label="t('admin.blog.editor.tools.link')" :aria-pressed="is('link')" data-slot="tool-link" @click="openLink">
          <IconLink aria-hidden="true" />
        </Button>
        <Button type="button" variant="ghost" size="icon-sm" :disabled="imageStatus === 'uploading'" :aria-label="t('admin.blog.editor.tools.image')" data-slot="tool-image" @click="chooseImage">
          <IconPhotoPlus aria-hidden="true" />
        </Button>
        <Button type="button" variant="ghost" size="icon-sm" :aria-label="t('admin.blog.editor.tools.perfumeCard')" data-slot="tool-perfume-card" @click="cardOpen = true">
          <IconPerfume aria-hidden="true" />
        </Button>
        <span class="bg-border mx-1 h-5 w-px" aria-hidden="true" />
        <Button type="button" variant="ghost" size="icon-sm" :disabled="!can('undo')" :aria-label="t('admin.blog.editor.tools.undo')" data-slot="tool-undo" @click="editor.chain().focus().undo().run()">
          <IconArrowBackUp aria-hidden="true" />
        </Button>
        <Button type="button" variant="ghost" size="icon-sm" :disabled="!can('redo')" :aria-label="t('admin.blog.editor.tools.redo')" data-slot="tool-redo" @click="editor.chain().focus().redo().run()">
          <IconArrowForwardUp aria-hidden="true" />
        </Button>
        <input ref="fileInput" type="file" accept="image/jpeg,image/png,image/webp" class="sr-only" tabindex="-1" :aria-label="t('admin.blog.editor.tools.image')" data-slot="image-input" @change="onImagePicked">
      </div>
      <p v-if="imageMessage" class="border-b px-3 py-1.5 text-sm" :class="imageStatus === 'error' ? 'text-destructive' : 'text-muted-foreground'" :role="imageStatus === 'error' ? 'alert' : 'status'" data-slot="image-status">{{ imageMessage }}</p>
      <EditorContent :editor="editor" data-slot="rich-content" />
    </div>
    <p v-if="error" :id="errorId" class="text-destructive text-sm" role="alert">{{ error }}</p>

    <BlogLinkDialog :id="id" v-model:open="linkOpen" :initial="linkInitial" :has-link="hasLink" :perfumes="perfumes" @apply="applyLink" @remove="removeLink" />

    <Dialog v-model:open="cardOpen">
      <DialogContent class="sm:max-w-lg" data-slot="perfume-card-dialog">
        <DialogHeader>
          <DialogTitle>{{ t("admin.blog.editor.perfumeCard.dialogTitle") }}</DialogTitle>
          <DialogDescription>{{ t("admin.blog.editor.perfumeCard.dialogDescription", { max: BLOG_BODY_MAX_PERFUME_CARDS }) }}</DialogDescription>
        </DialogHeader>
        <p v-if="cardCount >= BLOG_BODY_MAX_PERFUME_CARDS" class="text-destructive text-sm" role="alert">{{ t("admin.blog.editor.perfumeCard.limit", { max: BLOG_BODY_MAX_PERFUME_CARDS }) }}</p>
        <BlogPerfumePicker :id="`${id}-card`" :active="cardOpen" :disabled-ids="cardIds" :disable-all="cardCount >= BLOG_BODY_MAX_PERFUME_CARDS" @select="insertCard" />
        <p v-if="cardIds.length > 0" class="text-muted-foreground text-xs">{{ t("admin.blog.editor.perfumeCard.uniqueHint") }}</p>
      </DialogContent>
    </Dialog>
  </div>
</template>
