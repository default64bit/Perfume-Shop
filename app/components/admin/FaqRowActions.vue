<script setup lang="ts">
import { IconArrowsSort, IconDots } from "@tabler/icons-vue";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import type { MoveDirection } from "~~/shared/utils/sortable";

// The controls at the end of an FAQ entry (admin-shop-content spec "FAQ tab"): the Move menu (ADR-0032, the keyboard
// and single-pointer path beside the drag grip, each choice disabled where it changes nothing) and the actions menu.
const props = defineProps<{ question: string; position: number; total: number; moveDisabled?: boolean }>();
const emit = defineEmits<{ move: [direction: MoveDirection]; edit: []; delete: [] }>();
const { t } = useI18n();

const MOVES: MoveDirection[] = ["start", "earlier", "later", "end"];
const cannot = (direction: MoveDirection) => (direction === "start" || direction === "earlier" ? props.position <= 1 : props.position >= props.total);
</script>

<template>
  <div class="flex items-center justify-end gap-1">
    <DropdownMenu>
      <DropdownMenuTrigger as-child>
        <Button type="button" variant="ghost" size="icon-sm" data-slot="faq-move-trigger" :disabled="moveDisabled || total < 2" :aria-label="t('admin.shopContent.faq.move.label', { question })">
          <IconArrowsSort aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" data-slot="faq-move-menu">
        <DropdownMenuItem v-for="direction in MOVES" :key="direction" :disabled="cannot(direction)" :data-move="direction" @select="emit('move', direction)">
          {{ t(`admin.shopContent.faq.move.${direction}`) }}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
    <DropdownMenu>
      <DropdownMenuTrigger as-child>
        <Button type="button" variant="ghost" size="icon-sm" data-slot="faq-actions-trigger" :aria-label="t('admin.shopContent.faq.actions.open', { question })">
          <IconDots aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem data-slot="faq-edit" @select="emit('edit')">{{ t("admin.shopContent.faq.actions.edit") }}</DropdownMenuItem>
        <DropdownMenuItem variant="destructive" data-slot="faq-delete" @select="emit('delete')">{{ t("admin.shopContent.faq.actions.delete") }}</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  </div>
</template>
