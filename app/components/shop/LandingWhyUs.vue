<script setup lang="ts">
import { IconFlower, IconPerfume, IconTruckDelivery } from "@tabler/icons-vue";

// Landing "Why us" section, the owner-chosen Arches design: three arch-topped panels, the middle one
// dropped on wider screens, each with a pastel icon badge. Copy is fixed i18n text. Every motion class
// is `motion-safe:` so reduced motion keeps the section static.
const { t } = useI18n();
const points = [
  {
    key: "sizes",
    icon: IconPerfume,
    tint: "bg-shop-tint-rose",
    title: t("landing.whyUs.sizes.title"),
    body: t("landing.whyUs.sizes.body"),
  },
  {
    key: "notes",
    icon: IconFlower,
    tint: "bg-shop-tint-sage",
    title: t("landing.whyUs.notes.title"),
    body: t("landing.whyUs.notes.body"),
  },
  {
    key: "tracking",
    icon: IconTruckDelivery,
    tint: "bg-shop-tint-lavender",
    title: t("landing.whyUs.tracking.title"),
    body: t("landing.whyUs.tracking.body"),
  },
];
const list = ref<HTMLElement | null>(null);
const { armed, revealed } = useRevealOnView(list);

// The stagger delay belongs to the reveal only. Left on the element it would also delay the hover
// lift, so it is dropped once the last panel has finished revealing.
const settled = ref(false);
watch(revealed, (value) => {
  if (value) setTimeout(() => (settled.value = true), 240 + 500);
});
</script>

<template>
  <section
    v-hydrated
    class="mx-auto max-w-5xl px-6 py-24"
    aria-labelledby="landing-why-us-title"
  >
    <header class="text-center">
      <p class="text-shop-muted text-xs tracking-[0.2em] uppercase">
        {{ t("landing.whyUs.eyebrow") }}
      </p>
      <h2
        id="landing-why-us-title"
        class="mt-4 text-3xl font-semibold text-balance md:text-4xl"
      >
        {{ t("landing.whyUs.title") }}
      </h2>
    </header>
    <ul ref="list" class="mt-16 grid gap-6 md:grid-cols-3 md:items-start">
      <li
        v-for="(point, index) in points"
        :key="point.key"
        class="bg-shop-surface border-shop-line flex flex-col items-center rounded-t-[999px] rounded-b-3xl border px-8 pt-14 pb-10 text-center motion-safe:transition-[translate,opacity] motion-safe:duration-500 motion-safe:ease-out motion-safe:hover:-translate-y-1"
        :class="[
          index === 1 ? 'md:mt-14' : '',
          armed && !revealed
            ? 'motion-safe:translate-y-4 motion-safe:opacity-0'
            : '',
        ]"
        :style="
          armed && !settled
            ? { transitionDelay: `${index * 120}ms` }
            : undefined
        "
      >
        <span
          data-slot="why-us-badge"
          class="text-shop-ink flex size-14 items-center justify-center rounded-t-full rounded-b-lg text-lg font-medium"
          :class="point.tint"
          aria-hidden="true"
        >
          <component :is="point.icon" class="size-6" :stroke-width="1.5" />
        </span>
        <h3 class="mt-8 text-lg font-semibold">{{ point.title }}</h3>
        <p class="text-shop-muted mt-3 text-sm leading-relaxed">
          {{ point.body }}
        </p>
      </li>
    </ul>
  </section>
</template>
