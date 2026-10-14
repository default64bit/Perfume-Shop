<script setup lang="ts">
import { User } from 'lucide-vue-next'

const { t } = useI18n()
const localePath = useLocalePath()
const { user, clear } = useUserSession()
const menuOpen = ref(false)
const logoutOpen = ref(false)
const signingOut = ref(false)

const displayName = computed(() => {
  const u = user.value as { name?: string, phone?: string } | null
  return u?.name || u?.phone || t('admin.profile.admin')
})

const phone = computed(() => {
  const u = user.value as { phone?: string } | null
  return u?.phone ?? ''
})

function openLogout() {
  menuOpen.value = false
  logoutOpen.value = true
}

async function confirmLogout() {
  signingOut.value = true
  try {
    await clear()
    await navigateTo(localePath('/'))
  }
  finally {
    signingOut.value = false
  }
}
</script>

<template>
  <Popover v-model:open="menuOpen">
    <PopoverTrigger as-child>
      <Button
        variant="secondary"
        size="icon-sm"
        class="rounded-full"
        :aria-label="t('admin.profile.menu')"
      >
        <User class="size-4" />
      </Button>
    </PopoverTrigger>
    <PopoverContent align="end" class="w-56 p-2">
      <div class="flex flex-col gap-0.5 p-2">
        <p class="truncate text-sm font-medium" dir="auto">
          {{ displayName }}
        </p>
        <p v-if="phone" class="truncate text-xs text-muted-foreground" dir="ltr">
          {{ phone }}
        </p>
      </div>
      <Separator class="mb-2" />
      <Button
        type="button"
        variant="ghost"
        class="h-8 w-full justify-start px-2 text-destructive"
        @click="openLogout"
      >
        {{ t('admin.profile.logout') }}
      </Button>
    </PopoverContent>
  </Popover>

  <Dialog v-model:open="logoutOpen">
    <DialogContent>
      <DialogHeader>
        <DialogTitle>{{ t('admin.profile.logoutTitle') }}</DialogTitle>
        <DialogDescription>
          {{ t('admin.profile.logoutBody') }}
        </DialogDescription>
      </DialogHeader>
      <div class="flex justify-end gap-2">
        <Button
          type="button"
          variant="outline"
          :disabled="signingOut"
          @click="logoutOpen = false"
        >
          {{ t('admin.profile.cancel') }}
        </Button>
        <Button
          type="button"
          variant="destructive"
          :disabled="signingOut"
          @click="confirmLogout"
        >
          {{ t('admin.profile.logout') }}
        </Button>
      </div>
    </DialogContent>
  </Dialog>
</template>
