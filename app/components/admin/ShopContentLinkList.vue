<script setup lang="ts">
import { IconArrowDown, IconArrowUp, IconPlus, IconTrash } from "@tabler/icons-vue";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import ShopContentField from "~/components/admin/ShopContentField.vue";
import { emptyLink, fieldId, LINK_GROUPS, type LinkDraft, type LinkGroupKey } from "~~/shared/utils/shop-contact-form";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";

// A list of link rows (platform label and URL) with reorder and remove (admin-shop-content spec "Contact tab").
// Up and down buttons stand in for drag and drop; the row order is the order the public pages show.
const props = defineProps<{ group: LinkGroupKey; errors: Record<string, string> }>();
const rows = defineModel<LinkDraft[]>({ required: true });
const { t, locale } = useI18n();
const digits = computed(() => (locale.value === "en" ? "en" : "fa"));
const num = (value: number) => toLocaleDigits(String(value), digits.value);
const max = computed(() => LINK_GROUPS[props.group].max);
const URL_PLACEHOLDER = "https://"; // a constant, because a literal `//` inside a template attribute trips the type-check tooling
const pathOf = (index: number, field: "platform" | "url") => `${props.group}.${index}.${field}`;

const update = (index: number, field: "platform" | "url", value: string | number) => {
  rows.value = rows.value.map((row, at) => (at === index ? { ...row, [field]: String(value) } : row));
};
const move = (index: number, by: -1 | 1) => {
  const next = [...rows.value];
  const [row] = next.splice(index, 1);
  next.splice(index + by, 0, row!);
  rows.value = next;
};
const remove = (index: number) => {
  rows.value = rows.value.filter((_, at) => at !== index);
};
async function add() {
  rows.value = [...rows.value, emptyLink()];
  await nextTick();
  document.getElementById(fieldId(pathOf(rows.value.length - 1, "platform")))?.focus();
}
</script>

<template>
  <div class="grid gap-3" :data-slot="`links-${group}`">
    <ul v-if="rows.length" class="grid gap-3">
      <li v-for="(row, index) in rows" :key="row.key" class="grid gap-3 rounded-lg border p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)_auto] sm:items-start" data-slot="link-row">
        <ShopContentField :id="fieldId(pathOf(index, 'platform'))" :label="t('admin.shopContent.links.platform')" :error="errors[pathOf(index, 'platform')]">
          <template #default="{ describedBy, invalid }">
            <Input :id="fieldId(pathOf(index, 'platform'))" :model-value="row.platform" dir="auto" autocomplete="off" :aria-invalid="invalid" :aria-describedby="describedBy" @update:model-value="update(index, 'platform', $event)" />
          </template>
        </ShopContentField>
        <ShopContentField :id="fieldId(pathOf(index, 'url'))" :label="t('admin.shopContent.links.url')" :error="errors[pathOf(index, 'url')]">
          <template #default="{ describedBy, invalid }">
            <Input :id="fieldId(pathOf(index, 'url'))" :model-value="row.url" dir="ltr" inputmode="url" autocomplete="off" :placeholder="URL_PLACEHOLDER" :aria-invalid="invalid" :aria-describedby="describedBy" @update:model-value="update(index, 'url', $event)" />
          </template>
        </ShopContentField>
        <div class="flex items-center gap-1 sm:mt-[1.625rem]">
          <Button type="button" variant="outline" size="icon" :disabled="index === 0" :aria-label="t('admin.shopContent.links.moveUp', { n: num(index + 1) })" @click="move(index, -1)">
            <IconArrowUp class="size-4" aria-hidden="true" />
          </Button>
          <Button type="button" variant="outline" size="icon" :disabled="index === rows.length - 1" :aria-label="t('admin.shopContent.links.moveDown', { n: num(index + 1) })" @click="move(index, 1)">
            <IconArrowDown class="size-4" aria-hidden="true" />
          </Button>
          <Button type="button" variant="outline" size="icon" :aria-label="t('admin.shopContent.links.remove', { n: num(index + 1) })" @click="remove(index)">
            <IconTrash class="size-4" aria-hidden="true" />
          </Button>
        </div>
      </li>
    </ul>
    <p v-else class="text-muted-foreground text-sm" data-slot="links-empty">{{ t("admin.shopContent.links.empty") }}</p>
    <p v-if="errors[group]" class="text-destructive text-sm" role="alert">{{ errors[group] }}</p>
    <div class="flex flex-wrap items-center gap-3">
      <Button type="button" variant="outline" size="sm" :disabled="rows.length >= max" data-slot="add-link" @click="add">
        <IconPlus class="size-4" aria-hidden="true" />
        {{ t("admin.shopContent.links.add") }}
      </Button>
      <span class="text-muted-foreground text-sm">{{ t("admin.shopContent.links.count", { count: num(rows.length), max: num(max) }) }}</span>
    </div>
  </div>
</template>
