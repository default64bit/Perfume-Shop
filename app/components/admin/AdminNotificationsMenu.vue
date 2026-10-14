<script setup lang="ts">
import { Bell } from 'lucide-vue-next'

const { t } = useI18n()
const open = ref(false)

/** Placeholder until admin notifications API exists */
const items = ref<Array<{ id: string, title: string, body: string, createdAt: string }>>([])
const unreadCount = computed(() => items.value.length)
</script>

<template>
  <Popover v-model:open="open">
    <PopoverTrigger as-child>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        class="relative rounded-full"
        :aria-label="t('admin.notifications.menu')"
      >
        <Bell class="size-4" />
        <span
          v-if="unreadCount > 0"
          class="absolute -end-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-medium text-destructive-foreground"
        >
          {{ unreadCount > 99 ? '99+' : unreadCount }}
        </span>
      </Button>
    </PopoverTrigger>
    <PopoverContent align="end" class="w-[min(100vw-2rem,18rem)] p-0">
      <div class="border-b border-border px-3 py-2">
        <p class="text-sm font-medium">
          {{ t('admin.notifications.title') }}
        </p>
      </div>
      <div class="max-h-80 overflow-y-auto">
        <p
          v-if="items.length === 0"
          class="px-3 py-6 text-center text-sm text-muted-foreground"
        >
          {{ t('admin.notifications.empty') }}
        </p>
        <ul v-else class="flex flex-col p-1" role="list">
          <li v-for="item in items" :key="item.id">
            <div class="flex w-full flex-col gap-0.5 rounded-md px-3 py-2 text-start">
              <span class="text-sm font-medium">{{ item.title }}</span>
              <span class="text-sm text-muted-foreground">{{ item.body }}</span>
            </div>
          </li>
        </ul>
      </div>
    </PopoverContent>
  </Popover>
</template>
