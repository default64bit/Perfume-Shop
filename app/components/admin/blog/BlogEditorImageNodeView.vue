<script setup lang="ts">
import { IconPhoto } from "@tabler/icons-vue";
import { NodeViewWrapper, nodeViewProps } from "@tiptap/vue-3";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { moveTopLevelNode, removeTopLevelNode } from "~/utils/blog-editor-commands";
import { BLOG_INLINE_IMAGE_ALT_MAX_LENGTH, BLOG_INLINE_IMAGE_CAPTION_MAX_LENGTH } from "~~/shared/schemas/blog-body";
import BlogEditorBlockControls from "./BlogEditorBlockControls.vue";

// The inline image block of the article editor: a preview, a required alt (blocks publishing when blank) and an
// optional caption, with Move up / Move down / Remove. Atomic, top-level only (ADR-0035).
const props = defineProps(nodeViewProps);
const { t } = useI18n();

const url = computed(() => (props.extension.options.resolveMediaUrl as (id: string) => string | undefined)(props.node.attrs.mediaObjectId as string));
const alt = computed({
  get: () => (props.node.attrs.alt as string) ?? "",
  set: (value: string) => props.updateAttributes({ alt: value }),
});
const caption = computed({
  get: () => (props.node.attrs.caption as string | null) ?? "",
  set: (value: string) => props.updateAttributes({ caption: value }),
});
const altBlank = computed(() => alt.value.trim().length === 0);
const run = (action: "up" | "down" | "remove") => {
  const pos = props.getPos();
  if (typeof pos !== "number") return;
  if (action === "remove") removeTopLevelNode(props.editor, pos);
  else moveTopLevelNode(props.editor, pos, action === "up" ? -1 : 1);
};
</script>

<template>
  <NodeViewWrapper as="figure" class="my-3 grid gap-3 rounded-lg border p-3" contenteditable="false" data-slot="article-image-block">
    <div class="flex items-start gap-3">
      <img v-if="url" :src="url" :alt="alt" class="bg-muted size-24 shrink-0 rounded-md object-cover" loading="lazy">
      <div v-else class="bg-muted text-muted-foreground flex size-24 shrink-0 items-center justify-center rounded-md" role="img" :aria-label="t('admin.blog.editor.image.noPreview')">
        <IconPhoto class="size-6" aria-hidden="true" />
      </div>
      <div class="grid min-w-0 flex-1 gap-3">
        <div class="grid gap-1.5">
          <Label :for="`img-alt-${node.attrs.mediaObjectId}`" class="text-xs">{{ t("admin.blog.editor.image.alt") }}</Label>
          <Input
            :id="`img-alt-${node.attrs.mediaObjectId}`"
            v-model="alt"
            :maxlength="BLOG_INLINE_IMAGE_ALT_MAX_LENGTH"
            autocomplete="off"
            :aria-invalid="altBlank"
            data-slot="image-alt"
          />
          <p v-if="altBlank" class="text-destructive text-xs" data-slot="image-alt-hint">{{ t("admin.blog.editor.image.altRequired") }}</p>
        </div>
        <div class="grid gap-1.5">
          <Label :for="`img-caption-${node.attrs.mediaObjectId}`" class="text-xs">{{ t("admin.blog.editor.image.caption") }}</Label>
          <Input :id="`img-caption-${node.attrs.mediaObjectId}`" v-model="caption" :maxlength="BLOG_INLINE_IMAGE_CAPTION_MAX_LENGTH" autocomplete="off" data-slot="image-caption" />
        </div>
      </div>
    </div>
    <BlogEditorBlockControls :label="t('admin.blog.editor.image.name')" @up="run('up')" @down="run('down')" @remove="run('remove')" />
  </NodeViewWrapper>
</template>
