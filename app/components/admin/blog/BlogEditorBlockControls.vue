<script setup lang="ts">
import { IconArrowDown, IconArrowUp, IconTrash } from "@tabler/icons-vue";
import { Button } from "@/components/ui/button";

// Move up / Move down / Remove of an atomic block (articleImage, perfumeCard). Real buttons so the keyboard
// reaches them; vertical icons and logical spacing, so they read the same in RTL and LTR (admin-blog spec).
defineProps<{ label: string }>();
const emit = defineEmits<{ up: []; down: []; remove: [] }>();
const { t } = useI18n();
</script>

<template>
  <div class="flex items-center gap-1" role="group" :aria-label="t('admin.blog.editor.block.controls', { block: label })" data-slot="block-controls">
    <Button type="button" variant="ghost" size="icon-sm" :aria-label="t('admin.blog.editor.block.moveUp')" data-slot="block-up" @click="emit('up')">
      <IconArrowUp aria-hidden="true" />
    </Button>
    <Button type="button" variant="ghost" size="icon-sm" :aria-label="t('admin.blog.editor.block.moveDown')" data-slot="block-down" @click="emit('down')">
      <IconArrowDown aria-hidden="true" />
    </Button>
    <Button type="button" variant="ghost" size="icon-sm" :aria-label="t('admin.blog.editor.block.remove')" data-slot="block-remove" @click="emit('remove')">
      <IconTrash aria-hidden="true" />
    </Button>
  </div>
</template>
