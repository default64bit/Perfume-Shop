<script setup lang="ts">
import { IconDots } from "@tabler/icons-vue";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { AdminTaxonomyRow, TaxonomyKind } from "~~/shared/schemas/admin-taxonomy";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";
import { TAXONOMY_UI } from "~~/shared/utils/taxonomy-kinds";

const props = defineProps<{ kind: TaxonomyKind; record: AdminTaxonomyRow }>();
const emit = defineEmits<{ edit: []; delete: [] }>();

const { t, locale } = useI18n();
const ns = TAXONOMY_UI[props.kind].namespace;
const inUse = computed(() => props.record.perfumeCount > 0);
const usedBy = computed(() =>
  t(`${ns}.usedBy`, { count: toLocaleDigits(String(props.record.perfumeCount), locale.value === "en" ? "en" : "fa") }, props.record.perfumeCount),
);
</script>

<template>
  <DropdownMenu>
    <DropdownMenuTrigger as-child>
      <Button type="button" variant="ghost" size="icon-sm" :aria-label="t(`${ns}.actions.open`, { name: record.nameEn })">
        <IconDots aria-hidden="true" />
      </Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end">
      <DropdownMenuItem @select="emit('edit')">{{ t(`${ns}.actions.edit`) }}</DropdownMenuItem>
      <Tooltip v-if="inUse">
        <TooltipTrigger as-child>
          <span class="block" data-slot="delete-blocked">
            <DropdownMenuItem disabled :aria-description="usedBy">{{ t(`${ns}.actions.delete`) }}</DropdownMenuItem>
          </span>
        </TooltipTrigger>
        <TooltipContent>{{ usedBy }}</TooltipContent>
      </Tooltip>
      <DropdownMenuItem v-else variant="destructive" @select="emit('delete')">{{ t(`${ns}.actions.delete`) }}</DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>
</template>
