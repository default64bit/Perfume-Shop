<script setup lang="ts" generic="T extends object">
import type { HTMLAttributes } from 'vue'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { cn } from '@/lib/utils'
import type { DataTableColumn } from './types'

const props = defineProps<{
  columns: DataTableColumn<T>[]
  data: T[]
  clickableRows?: boolean
  class?: HTMLAttributes['class']
}>()

const emit = defineEmits<{
  rowClick: [row: T]
}>()

const slots = useSlots()

function hasSlot(id: string) {
  return Boolean(slots[id])
}

function plainValue(column: DataTableColumn<T>, row: T) {
  if (!column.accessorKey) return ''
  const value = row[column.accessorKey]
  return value == null ? '' : String(value)
}
</script>

<template>
  <div :class="cn('rounded-md border border-border', props.class)">
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead
            v-for="column in columns"
            :key="column.id"
            :class="column.headerClass"
          >
            {{ column.header }}
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody v-if="data.length">
        <TableRow
          v-for="(row, index) in data"
          :key="index"
          :class="clickableRows ? 'cursor-pointer' : undefined"
          @click="clickableRows ? emit('rowClick', row) : undefined"
        >
          <TableCell
            v-for="column in columns"
            :key="column.id"
            :class="column.cellClass"
          >
            <slot
              v-if="hasSlot(column.id)"
              :name="column.id"
              :row="row"
              :index="index"
            />
            <template v-else>
              {{ plainValue(column, row) }}
            </template>
          </TableCell>
        </TableRow>
      </TableBody>
    </Table>
    <slot v-if="!data.length" name="empty" />
  </div>
</template>
