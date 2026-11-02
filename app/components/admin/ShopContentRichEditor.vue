<script setup lang="ts">
import { IconArrowBackUp, IconArrowForwardUp, IconH2, IconH3, IconLink, IconLinkOff, IconList, IconListNumbers } from "@tabler/icons-vue";
import Document from "@tiptap/extension-document";
import Heading from "@tiptap/extension-heading";
import Link from "@tiptap/extension-link";
import { BulletList, ListItem, OrderedList } from "@tiptap/extension-list";
import Paragraph from "@tiptap/extension-paragraph";
import Text from "@tiptap/extension-text";
import { UndoRedo } from "@tiptap/extensions";
import { Editor, EditorContent } from "@tiptap/vue-3";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { isAllowedLinkUrl } from "~~/shared/utils/rich-text-link";

// The About body editor (ADR-0028, admin-shop-content spec "About tab"): Tiptap assembled from single extensions,
// never the starter kit, so the schema holds only paragraphs, H2/H3, the two lists and one link mark that keeps
// just its `href`. Anything else a paste carries is dropped by that schema. The component is loaded on the client
// only (a dynamic import behind `ClientOnly`). `injectCSS` is off: the hash-based CSP blocks a runtime `<style>`,
// so the content styling below is Tailwind classes shipped with the app. The server sanitizer stays the trust boundary.
const props = defineProps<{ id: string; label: string; dir: "rtl" | "ltr"; modelValue: string; error?: string }>();
const emit = defineEmits<{ "update:modelValue": [html: string] }>();
const { t } = useI18n();

const LinkMark = Link.extend({
  addAttributes() {
    return { href: { default: null } };
  },
});

const labelId = computed(() => `${props.id}-label`);
const errorId = computed(() => `${props.id}-error`);
const attributes = () => ({
  id: props.id,
  dir: props.dir,
  "aria-labelledby": labelId.value,
  "aria-invalid": props.error ? "true" : "false",
  ...(props.error ? { "aria-describedby": errorId.value } : {}),
  class:
    "min-h-48 px-3 py-2 text-sm outline-none whitespace-pre-wrap break-words [&_p]:my-2 [&_h2]:mt-4 [&_h2]:mb-2 [&_h2]:text-xl [&_h2]:font-semibold [&_h3]:mt-3 [&_h3]:mb-1.5 [&_h3]:text-lg [&_h3]:font-semibold [&_ul]:my-2 [&_ul]:list-disc [&_ul]:ps-6 [&_ol]:my-2 [&_ol]:list-decimal [&_ol]:ps-6 [&_a]:text-primary [&_a]:underline [&_a]:underline-offset-4",
});

/** An empty document is `""`, not `<p></p>`, so the shared schema's "required" applies. */
const htmlOf = (editor: { isEmpty: boolean; getHTML: () => string }) => (editor.isEmpty ? "" : editor.getHTML());

const revision = ref(0);
const editor = new Editor({
  extensions: [
    Document,
    Paragraph,
    Text,
    Heading.configure({ levels: [2, 3] }),
    BulletList,
    OrderedList,
    ListItem,
    LinkMark.configure({
      openOnClick: false,
      autolink: false,
      linkOnPaste: false,
      defaultProtocol: "https",
      isAllowedUri: (url) => isAllowedLinkUrl(url),
      HTMLAttributes: { rel: "noopener noreferrer", target: null, class: null },
    }),
    UndoRedo,
  ],
  content: props.modelValue,
  injectCSS: false,
  editorProps: { attributes: attributes() },
  onUpdate: ({ editor: current }) => emit("update:modelValue", htmlOf(current)),
  onTransaction: () => (revision.value += 1),
});
onBeforeUnmount(() => editor.destroy());

// A new value from outside (the first load, a save, Reload) replaces the document without counting as an edit.
watch(
  () => props.modelValue,
  (value) => {
    if (value !== htmlOf(editor)) editor.commands.setContent(value, { emitUpdate: false });
  },
);
watch(
  () => [props.error, props.dir],
  () => editor.setOptions({ editorProps: { attributes: attributes() } }),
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
  { key: "bulletList", icon: IconList, active: () => is("bulletList"), run: () => editor.chain().focus().toggleBulletList().run() },
  { key: "orderedList", icon: IconListNumbers, active: () => is("orderedList"), run: () => editor.chain().focus().toggleOrderedList().run() },
] as const;

// The link dialog: only https, http, mailto and tel; anything else is an inline error and nothing is applied.
const linkOpen = ref(false);
const linkValue = ref("");
const linkError = ref("");
function openLink() {
  linkValue.value = (editor.getAttributes("link").href as string | undefined) ?? "";
  linkError.value = "";
  linkOpen.value = true;
}
function applyLink() {
  const href = linkValue.value.trim();
  if (!isAllowedLinkUrl(href)) {
    linkError.value = t("admin.shopContent.about.editor.linkInvalid");
    return;
  }
  const chain = editor.chain().focus();
  if (editor.state.selection.empty && !is("link")) {
    chain.insertContent({ type: "text", text: href, marks: [{ type: "link", attrs: { href } }] }).run();
  } else {
    chain.extendMarkRange("link").setLink({ href }).run();
  }
  linkOpen.value = false;
}
function removeLink() {
  editor.chain().focus().extendMarkRange("link").unsetLink().run();
  linkOpen.value = false;
}
watch(linkValue, () => (linkError.value = ""));
</script>

<template>
  <div class="grid content-start gap-1.5" data-slot="rich-editor" :data-dir="dir">
    <Label :id="labelId" as="span" class="text-sm leading-none font-medium">{{ label }}</Label>
    <div class="bg-background focus-within:border-ring focus-within:ring-ring/50 has-[[aria-invalid=true]]:border-destructive rounded-md border focus-within:ring-3">
      <div class="flex flex-wrap items-center gap-1 border-b p-1" role="toolbar" :aria-label="t('admin.shopContent.about.editor.toolbar', { language: label })" data-slot="rich-toolbar">
        <Button
          v-for="tool in tools"
          :key="tool.key"
          type="button"
          :variant="tool.active() ? 'secondary' : 'ghost'"
          size="icon-sm"
          :aria-label="t(`admin.shopContent.about.editor.${tool.key}`)"
          :aria-pressed="tool.active()"
          :data-slot="`tool-${tool.key}`"
          @click="tool.run()"
        >
          <component :is="tool.icon" aria-hidden="true" />
        </Button>
        <Button type="button" :variant="is('link') ? 'secondary' : 'ghost'" size="icon-sm" :aria-label="t('admin.shopContent.about.editor.link')" :aria-pressed="is('link')" data-slot="tool-link" @click="openLink">
          <IconLink aria-hidden="true" />
        </Button>
        <span class="bg-border mx-1 h-5 w-px" aria-hidden="true" />
        <Button type="button" variant="ghost" size="icon-sm" :disabled="!can('undo')" :aria-label="t('admin.shopContent.about.editor.undo')" data-slot="tool-undo" @click="editor.chain().focus().undo().run()">
          <IconArrowBackUp aria-hidden="true" />
        </Button>
        <Button type="button" variant="ghost" size="icon-sm" :disabled="!can('redo')" :aria-label="t('admin.shopContent.about.editor.redo')" data-slot="tool-redo" @click="editor.chain().focus().redo().run()">
          <IconArrowForwardUp aria-hidden="true" />
        </Button>
      </div>
      <EditorContent :editor="editor" data-slot="rich-content" />
    </div>
    <p v-if="error" :id="errorId" class="text-destructive text-sm" role="alert">{{ error }}</p>

    <Dialog v-model:open="linkOpen">
      <DialogContent class="sm:max-w-md" data-slot="link-dialog">
        <DialogHeader>
          <DialogTitle>{{ t("admin.shopContent.about.editor.linkTitle") }}</DialogTitle>
          <DialogDescription>{{ t("admin.shopContent.about.editor.linkDescription") }}</DialogDescription>
        </DialogHeader>
        <form class="grid gap-2" novalidate @submit.prevent="applyLink">
          <Label :for="`${id}-link-url`">{{ t("admin.shopContent.about.editor.linkAddress") }}</Label>
          <Input :id="`${id}-link-url`" v-model="linkValue" dir="ltr" inputmode="url" autocomplete="off" :aria-invalid="Boolean(linkError)" :aria-describedby="linkError ? `${id}-link-error` : undefined" data-slot="link-input" />
          <p v-if="linkError" :id="`${id}-link-error`" class="text-destructive text-sm" role="alert" data-slot="link-error">{{ linkError }}</p>
          <DialogFooter class="mt-2">
            <Button v-if="is('link')" type="button" variant="outline" data-slot="link-remove" @click="removeLink"><IconLinkOff aria-hidden="true" />{{ t("admin.shopContent.about.editor.linkRemove") }}</Button>
            <Button type="submit" data-slot="link-apply">{{ t("admin.shopContent.about.editor.linkApply") }}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  </div>
</template>
