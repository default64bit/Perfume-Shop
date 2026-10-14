import type { HTMLAttributes } from 'vue'

export type DataTableColumn<TRow extends object> = {
  id: string
  header: string
  headerClass?: HTMLAttributes['class']
  cellClass?: HTMLAttributes['class']
  accessorKey?: keyof TRow & string
}
