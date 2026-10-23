<script setup lang="ts">
// One profile section: the page's single `h1` (focusable so a page can move focus to it), the
// one-line helper (Account has none; Orders has no page yet), and the section's content. A failed
// section query shows an inline Retry here and never touches the shell around it (profile spec
// "Profile shell and section navigation"): the heading stays, the content slot is replaced.
import type { ProfileSection } from "~~/shared/utils/nav";

const props = defineProps<{ section: Exclude<ProfileSection, "orders">; error?: boolean }>();
const emit = defineEmits<{ retry: [] }>();

const { t } = useI18n();
const title = computed(() => t(`profile.sections.${props.section}`));
const helper = computed(() => (props.section === "account" ? null : t(`profile.helper.${props.section}`)));
useSeoMeta({ title: () => title.value });
</script>

<template>
  <section :data-section="section" :aria-labelledby="`profile-${section}-title`" class="flex min-w-0 flex-col gap-6">
    <header class="flex flex-col gap-1">
      <h1 :id="`profile-${section}-title`" tabindex="-1" data-slot="profile-heading" class="text-shop-ink text-[32px] leading-tight font-semibold outline-none">
        {{ title }}
      </h1>
      <p v-if="helper" data-slot="profile-helper" class="text-shop-muted text-[13px]">{{ helper }}</p>
    </header>

    <div v-if="error" role="alert" data-slot="profile-error" class="bg-shop-surface border-shop-line rounded-shop-card flex flex-col items-start gap-3 border p-5">
      <p class="text-shop-ink text-sm">{{ t("profile.error.message") }}</p>
      <ShopButton variant="outline" data-slot="profile-retry" @click="emit('retry')">{{ t("profile.error.retry") }}</ShopButton>
    </div>
    <slot v-else />
  </section>
</template>
