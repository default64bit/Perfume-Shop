<script setup lang="ts">
import { IconGift, IconPrinter } from "@tabler/icons-vue";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useAdminOrderFormat } from "~/composables/admin/useAdminOrderFormat";
import { useAdminOrder } from "~/composables/admin/useAdminOrders";
import { parseApiError } from "~~/shared/utils/api-error-client";
import { provincePrintName } from "~~/shared/utils/provinces";

// The packing slip (admin-orders spec "Packing slip"): order number, recipient names and phone, the active
// address and postal code, the items with size and quantity, a large gift-wrap mark when chosen, and no prices.
// Browser print only, in the admin theme; the toolbar is hidden on paper.
definePageMeta({ permission: "view-orders", layout: false });

const { t, locale, num, dateTime, phone, localePath } = useAdminOrderFormat();
const route = useRoute();
const id = computed(() => String(route.params.orderId));
const query = useAdminOrder(id);
const order = computed(() => query.data.value);
const notFound = computed(() => query.isError.value && parseApiError(query.error.value).status === 404);
const numberText = computed(() => (order.value ? num(order.value.orderNumber) : ""));
useHead({ title: () => (order.value ? `${t("admin.orders.slip.title")} · ${t("admin.orders.slip.order", { number: numberText.value })}` : t("admin.orders.slip.title")) });

const recipient = computed(() => {
  const destination = order.value?.delivery.active;
  return destination ? [destination.recipientGivenName, destination.recipientFamilyName].filter(Boolean).join(" ") : "";
});
const print = () => window.print();
const nameOf = (line: { perfumeNameFa: string; perfumeNameEn: string }) => (locale.value === "en" ? line.perfumeNameEn : line.perfumeNameFa);
</script>

<template>
  <main class="bg-background text-foreground mx-auto flex min-h-dvh max-w-3xl flex-col gap-6 p-6 print:max-w-none print:bg-white print:p-0 print:text-black" data-slot="packing-slip">
    <div class="flex flex-wrap items-center justify-between gap-2 print:hidden" data-slot="slip-toolbar">
      <Button as-child variant="outline"><NuxtLink :to="localePath(`/admin/orders/${id}`)">{{ t("admin.orders.slip.backToOrder") }}</NuxtLink></Button>
      <Button v-if="order" type="button" data-slot="slip-print" @click="print"><IconPrinter aria-hidden="true" />{{ t("admin.orders.slip.print") }}</Button>
    </div>

    <div v-if="notFound" role="alert" class="grid justify-items-center gap-2 rounded-lg border p-10 text-center" data-slot="order-not-found">
      <h1 class="text-xl font-semibold">{{ t("admin.orders.detail.notFound.title") }}</h1>
    </div>
    <div v-else-if="query.isError.value && !order" role="alert" class="flex flex-col items-start gap-3 rounded-lg border p-4">
      <p class="text-sm font-medium">{{ t("admin.orders.slip.loadError") }}</p>
      <Button type="button" variant="outline" size="sm" @click="query.refetch()">{{ t("admin.shell.retry") }}</Button>
    </div>
    <div v-else-if="!order" class="grid gap-4" aria-busy="true"><Skeleton class="h-24 w-full" /><Skeleton class="h-48 w-full" /></div>

    <template v-else>
      <header class="flex flex-wrap items-start justify-between gap-4 border-b pb-4 print:border-black">
        <div class="grid gap-1">
          <h1 class="text-3xl font-bold">{{ t("admin.orders.slip.order", { number: numberText }) }}</h1>
          <p class="text-muted-foreground text-sm print:text-black">{{ t("admin.orders.slip.placed", { date: dateTime(order.createdAt) }) }}</p>
        </div>
        <p v-if="order.giftWrap.selected" class="flex items-center gap-2 rounded-lg border-4 border-current px-4 py-2 text-2xl font-extrabold tracking-wide" data-slot="gift-wrap-mark">
          <IconGift class="size-8" aria-hidden="true" />{{ t("admin.orders.slip.giftWrap") }}
        </p>
      </header>

      <section class="grid gap-2" aria-labelledby="slip-recipient">
        <h2 id="slip-recipient" class="text-lg font-semibold">{{ t("admin.orders.slip.recipient") }}</h2>
        <dl class="grid gap-1 text-base sm:grid-cols-[auto_1fr] sm:gap-x-6" data-slot="slip-destination">
          <dt class="text-muted-foreground print:text-black">{{ t("admin.orders.detail.delivery.recipient") }}</dt>
          <dd class="font-medium">{{ recipient || "—" }}</dd>
          <dt class="text-muted-foreground print:text-black">{{ t("admin.orders.slip.phone") }}</dt>
          <dd dir="ltr" class="justify-self-start font-medium">{{ phone(order.delivery.active.recipientPhone) }}</dd>
          <dt class="text-muted-foreground print:text-black">{{ t("admin.orders.slip.address") }}</dt>
          <dd class="whitespace-pre-line">{{ provincePrintName(order.delivery.active.province) }}, {{ order.delivery.active.city }}<br>{{ order.delivery.active.addressText }}</dd>
          <dt class="text-muted-foreground print:text-black">{{ t("admin.orders.slip.postalCode") }}</dt>
          <dd dir="ltr" class="justify-self-start font-medium tabular-nums">{{ order.delivery.active.postalCode }}</dd>
        </dl>
      </section>

      <section class="grid gap-2" aria-labelledby="slip-items">
        <h2 id="slip-items" class="text-lg font-semibold">{{ t("admin.orders.slip.items") }}</h2>
        <table class="w-full border-collapse text-base" data-slot="slip-items">
          <thead>
            <tr class="border-b text-start print:border-black">
              <th scope="col" class="py-2 text-start font-medium">{{ t("admin.orders.slip.item") }}</th>
              <th scope="col" class="py-2 text-start font-medium">{{ t("admin.orders.slip.size") }}</th>
              <th scope="col" class="py-2 text-start font-medium">{{ t("admin.orders.slip.quantity") }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(line, index) in order.items" :key="index" class="border-b print:border-black" data-slot="slip-line">
              <td class="py-2">{{ nameOf(line) }}</td>
              <td class="py-2">{{ t("admin.orders.detail.items.size", { ml: num(line.sizeMl) }) }}</td>
              <td class="py-2 font-semibold tabular-nums">{{ num(line.quantity) }}</td>
            </tr>
          </tbody>
        </table>
      </section>
    </template>
  </main>
</template>
