<script setup lang="ts" generic="TData extends RowData">
import type { ColumnDef, RowData } from '@tanstack/vue-table'
import { FlexRender, useTable } from '@tanstack/vue-table'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { features, type DataTableFeatures } from './features'

const props = defineProps<{
  columns: ColumnDef<DataTableFeatures, TData>[]
  data: TData[]
  clickableRows?: boolean
}>()

const emit = defineEmits<{
  rowClick: [row: TData]
}>()

const table = useTable({
  features,
  get data() { return props.data },
  get columns() { return props.columns },
})
</script>

<template>
  <div class="rounded-md border">
    <Table>
      <TableHeader>
        <TableRow v-for="headerGroup in table.getHeaderGroups()" :key="headerGroup.id">
          <template v-for="header in headerGroup.headers" :key="header.id">
            <TableHead v-if="!header.isPlaceholder && !header.column.columnDef.meta?.headerless">
              <FlexRender :header="header" />
            </TableHead>
            <td v-else class="h-10 px-2" />
          </template>
        </TableRow>
      </TableHeader>
      <TableBody v-if="table.getRowModel().rows.length">
        <TableRow
          v-for="row in table.getRowModel().rows"
          :key="row.id"
          :class="clickableRows ? 'cursor-pointer' : undefined"
          @click="clickableRows ? emit('rowClick', row.original) : undefined"
        >
          <TableCell v-for="cell in row.getVisibleCells()" :key="cell.id">
            <FlexRender :cell="cell" />
          </TableCell>
        </TableRow>
      </TableBody>
    </Table>
    <slot v-if="!table.getRowModel().rows.length" name="empty" />
  </div>
</template>
