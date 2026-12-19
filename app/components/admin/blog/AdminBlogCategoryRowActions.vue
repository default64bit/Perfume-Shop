<script setup lang="ts">
import { IconDots } from "@tabler/icons-vue";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { AdminBlogCategoryRow } from "~~/shared/schemas/admin-blog";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";

const props = defineProps<{ category: AdminBlogCategoryRow }>();
const emit = defineEmits<{ edit: []; delete: [] }>();

const { t, locale } = useI18n();
const digitLocale = computed(() => (locale.value === "en" ? "en" : "fa"));
const displayName = computed(() => (locale.value === "en" ? props.category.nameEn : props.category.nameFa));
const inUse = computed(() => props.category.articleCount > 0);
const usedBy = computed(() =>
  t(
    "admin.blog.categories.usedBy",
    { count: toLocaleDigits(String(props.category.articleCount), digitLocale.value) },
    props.category.articleCount,
  ),
);
</script>

<template>
  <DropdownMenu>
    <DropdownMenuTrigger as-child>
      <Button type="button" variant="ghost" size="icon-sm" :aria-label="t('admin.blog.categories.actions.open', { name: displayName })">
        <IconDots aria-hidden="true" />
      </Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end">
      <DropdownMenuItem @select="emit('edit')">{{ t("admin.blog.categories.actions.edit") }}</DropdownMenuItem>
      <Tooltip v-if="inUse">
        <TooltipTrigger as-child>
          <span class="block" data-slot="delete-blocked">
            <DropdownMenuItem disabled :aria-description="usedBy">{{ t("admin.blog.categories.actions.delete") }}</DropdownMenuItem>
          </span>
        </TooltipTrigger>
        <TooltipContent>{{ usedBy }}</TooltipContent>
      </Tooltip>
      <DropdownMenuItem v-else variant="destructive" @select="emit('delete')">
        {{ t("admin.blog.categories.actions.delete") }}
      </DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>
</template>
