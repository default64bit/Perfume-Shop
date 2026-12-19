<script setup lang="ts">
import { IconDots, IconExternalLink } from "@tabler/icons-vue";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import type { AdminBlogArticleListRow } from "~~/shared/schemas/admin-blog";

const props = defineProps<{ article: AdminBlogArticleListRow; title: string }>();
const emit = defineEmits<{ edit: []; delete: [] }>();

const { t } = useI18n();
const faLiveUrl = computed(() => (props.article.statusFa === "published" && props.article.slug ? `/blog/${props.article.slug}` : null));
const enLiveUrl = computed(() => (props.article.statusEn === "published" && props.article.slug ? `/en/blog/${props.article.slug}` : null));
</script>

<template>
  <DropdownMenu>
    <DropdownMenuTrigger as-child>
      <Button type="button" variant="ghost" size="icon-sm" :aria-label="t('admin.blog.articles.actions.open', { title })">
        <IconDots aria-hidden="true" />
      </Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end">
      <DropdownMenuItem @select="emit('edit')">{{ t("admin.blog.articles.actions.edit") }}</DropdownMenuItem>
      <DropdownMenuItem v-if="faLiveUrl" as-child>
        <a :href="faLiveUrl" target="_blank" rel="noopener noreferrer" data-slot="view-fa">
          <IconExternalLink aria-hidden="true" />{{ t("admin.blog.articles.actions.viewFa") }}
        </a>
      </DropdownMenuItem>
      <DropdownMenuItem v-if="enLiveUrl" as-child>
        <a :href="enLiveUrl" target="_blank" rel="noopener noreferrer" data-slot="view-en">
          <IconExternalLink aria-hidden="true" />{{ t("admin.blog.articles.actions.viewEn") }}
        </a>
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem variant="destructive" @select="emit('delete')">
        {{ t("admin.blog.articles.actions.delete") }}
      </DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>
</template>
