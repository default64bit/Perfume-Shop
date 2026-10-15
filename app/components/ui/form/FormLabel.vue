<script lang="ts" setup>
import type { LabelProps } from 'reka-ui'
import type { HTMLAttributes } from 'vue'
import { IconInfoCircle } from '@tabler/icons-vue'
import { cn } from '@/lib/utils'
import { Label } from '@/components/ui/label'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { useFormField } from './useFormField'

const props = defineProps<LabelProps & { class?: HTMLAttributes['class'] }>()

const { error, formItemId } = useFormField()
</script>

<template>
  <Label
    data-slot="form-label"
    :data-error="!!error"
    :class="cn(
      'data-[error=true]:text-destructive',
      props.class,
    )"
    :for="formItemId"
  >
    <slot />
    <TooltipProvider v-if="error">
      <Tooltip>
        <TooltipTrigger as-child>
          <button
            type="button"
            class="inline-flex shrink-0 cursor-help text-destructive"
            :aria-label="error"
          >
            <IconInfoCircle class="size-4" />
          </button>
        </TooltipTrigger>
        <TooltipContent>
          {{ error }}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  </Label>
</template>
