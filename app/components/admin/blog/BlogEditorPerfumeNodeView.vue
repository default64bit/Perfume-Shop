<script setup lang="ts">
import { IconAlertTriangle, IconPhoto } from "@tabler/icons-vue";
import { NodeViewWrapper, nodeViewProps } from "@tiptap/vue-3";
import { Badge } from "@/components/ui/badge";
import { moveTopLevelNode, removeTopLevelNode } from "~/utils/blog-editor-commands";
import type { AdminBlogPerfumePickerItem } from "~~/shared/schemas/admin-blog";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";
import BlogEditorBlockControls from "./BlogEditorBlockControls.vue";

// The inline Perfume card block: a preview of the perfume as the picker knows it, an explicit warning when it is
// archived or draft (hidden on the public page), and Move up / Move down / Remove. Atomic, top-level only.
const props = defineProps(nodeViewProps);
const { t, locale } = useI18n();

const perfume = computed(() => (props.extension.options.resolvePerfume as (id: string) => AdminBlogPerfumePickerItem | undefined)(props.node.attrs.perfumeId as string));
const digitLocale = computed(() => (locale.value === "en" ? "en" : "fa"));
const name = computed(() => {
  const item = perfume.value;
  if (!item) return t("admin.blog.editor.perfumeCard.unknown");
  return (locale.value === "en" ? (item.nameEn ?? item.nameFa) : (item.nameFa ?? item.nameEn)) ?? t("admin.blog.editor.perfumeCard.unknown");
});
const brand = computed(() => {
  const item = perfume.value?.brandName;
  return item ? (locale.value === "en" ? item.en : (item.fa ?? item.en)) : "";
});
const hidden = computed(() => Boolean(perfume.value) && perfume.value!.status !== "published");
const price = computed(() => (perfume.value?.fromPriceToman != null ? t("admin.blog.editor.perfumeCard.from", { price: toLocaleDigits(perfume.value.fromPriceToman.toLocaleString("en-US"), digitLocale.value) }) : ""));
const run = (action: "up" | "down" | "remove") => {
  const pos = props.getPos();
  if (typeof pos !== "number") return;
  if (action === "remove") removeTopLevelNode(props.editor, pos);
  else moveTopLevelNode(props.editor, pos, action === "up" ? -1 : 1);
};
</script>

<template>
  <NodeViewWrapper as="div" class="my-3 grid gap-3 rounded-lg border p-3" contenteditable="false" data-slot="perfume-card-block">
    <div class="flex items-center gap-3">
      <img v-if="perfume?.thumbnailUrl" :src="perfume.thumbnailUrl" alt="" class="bg-muted size-16 shrink-0 rounded-md object-cover" loading="lazy">
      <div v-else class="bg-muted text-muted-foreground flex size-16 shrink-0 items-center justify-center rounded-md" aria-hidden="true"><IconPhoto class="size-5" /></div>
      <div class="grid min-w-0 flex-1 gap-0.5">
        <p class="truncate text-sm font-medium">{{ name }}</p>
        <p v-if="brand" class="text-muted-foreground truncate text-xs">{{ brand }}</p>
        <p v-if="price" class="text-muted-foreground text-xs">{{ price }}</p>
      </div>
    </div>
    <Badge v-if="hidden" variant="outline" class="w-fit gap-1 border-amber-500/60 text-amber-700 dark:text-amber-400" role="status" data-slot="perfume-card-warning">
      <IconAlertTriangle class="size-3.5" aria-hidden="true" />{{ t("admin.blog.editor.perfumeCard.hidden") }}
    </Badge>
    <BlogEditorBlockControls :label="t('admin.blog.editor.perfumeCard.name')" @up="run('up')" @down="run('down')" @remove="run('remove')" />
  </NodeViewWrapper>
</template>
