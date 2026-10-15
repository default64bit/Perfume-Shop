<script setup lang="ts">
import { IconChevronLeft, IconChevronRight } from "@tabler/icons-vue";
import {
  Pagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
  PaginationNext,
  PaginationPrevious,
} from "@/components/ui/pagination";

const page = defineModel<number>("page", { required: true });

const props = defineProps<{
  total: number;
  pageSize: number;
}>();

const { t } = useI18n();
</script>

<template>
  <Pagination
    v-if="total > pageSize"
    v-slot="{ page: current }"
    v-model:page="page"
    :items-per-page="pageSize"
    :total="total"
    :sibling-count="1"
    show-edges
    class="mt-3 justify-end"
  >
    <PaginationContent v-slot="{ items }">
      <PaginationPrevious size="icon-sm">
        <IconChevronLeft class="rtl:rotate-180" />
        <span class="sr-only">{{ t("applications.paginationPrevious") }}</span>
      </PaginationPrevious>
      <template v-for="(item, index) in items" :key="index">
        <PaginationItem
          v-if="item.type === 'page'"
          :value="item.value"
          :is-active="item.value === current"
          size="icon-sm"
        >
          {{ item.value }}
        </PaginationItem>
        <PaginationEllipsis v-else :index="index" />
      </template>
      <PaginationNext size="icon-sm">
        <span class="sr-only">{{ t("applications.paginationNext") }}</span>
        <IconChevronRight class="rtl:rotate-180" />
      </PaginationNext>
    </PaginationContent>
  </Pagination>
</template>
