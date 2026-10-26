<script setup lang="ts">
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useAdminOrderFormat } from "~/composables/admin/useAdminOrderFormat";
import type { AdminOrderDetail } from "~~/shared/schemas/admin-order-detail";

// The side column's Customer and Tracking cards (admin-orders spec "Order detail layout"). The customer's
// name links to their account and wallet only for an admin holding view-users / view-wallets.
defineProps<{ customer: AdminOrderDetail["customer"]; tracking: AdminOrderDetail["tracking"]; canViewUsers: boolean; canViewWallets: boolean }>();
const { t, phone, localePath } = useAdminOrderFormat();
</script>

<template>
  <Card data-slot="customer-card">
    <CardHeader><CardTitle><h2>{{ t("admin.orders.detail.customer.title") }}</h2></CardTitle></CardHeader>
    <CardContent class="grid gap-3 text-sm">
      <dl class="grid gap-2">
        <div class="grid gap-0.5">
          <dt class="text-muted-foreground text-xs">{{ t("admin.orders.detail.customer.name") }}</dt>
          <dd class="flex flex-wrap items-center gap-2 font-medium" data-slot="customer-name">
            <NuxtLink v-if="canViewUsers" :to="localePath(`/admin/users/${customer.userId}`)" class="underline-offset-4 hover:underline">{{ customer.givenName }} {{ customer.familyName }}</NuxtLink>
            <span v-else>{{ customer.givenName }} {{ customer.familyName }}</span>
            <Badge v-if="customer.disabled" variant="secondary">{{ t("admin.orders.disabled") }}</Badge>
          </dd>
        </div>
        <div class="grid gap-0.5">
          <dt class="text-muted-foreground text-xs">{{ t("admin.orders.detail.customer.phone") }}</dt>
          <dd dir="ltr" class="justify-self-start">{{ phone(customer.phone) }}</dd>
        </div>
        <div v-if="customer.telephone" class="grid gap-0.5">
          <dt class="text-muted-foreground text-xs">{{ t("admin.orders.detail.customer.telephone") }}</dt>
          <dd dir="ltr" class="justify-self-start">{{ phone(customer.telephone) }}</dd>
        </div>
      </dl>
      <div v-if="canViewUsers || canViewWallets" class="flex flex-wrap gap-2">
        <Button v-if="canViewUsers" as-child variant="outline" size="sm"><NuxtLink :to="localePath(`/admin/users/${customer.userId}`)">{{ t("admin.orders.detail.customer.viewAccount") }}</NuxtLink></Button>
        <Button v-if="canViewWallets" as-child variant="outline" size="sm"><NuxtLink :to="localePath(`/admin/wallets/${customer.userId}`)">{{ t("admin.orders.detail.customer.viewWallet") }}</NuxtLink></Button>
      </div>
    </CardContent>
  </Card>

  <Card data-slot="tracking-card">
    <CardHeader><CardTitle><h2>{{ t("admin.orders.detail.tracking.title") }}</h2></CardTitle></CardHeader>
    <CardContent class="grid gap-2 text-sm">
      <template v-if="tracking">
        <p class="text-muted-foreground text-xs">{{ t("admin.orders.detail.tracking.code") }}</p>
        <p dir="ltr" class="justify-self-start font-mono font-medium" data-slot="tracking-code">{{ tracking.code }}</p>
        <Button v-if="tracking.url" as-child variant="outline" size="sm" class="justify-self-start">
          <a :href="tracking.url" target="_blank" rel="noopener noreferrer" data-slot="tracking-link">{{ t("admin.orders.detail.tracking.link") }}</a>
        </Button>
      </template>
      <p v-else class="text-muted-foreground" data-slot="tracking-none">{{ t("admin.orders.detail.tracking.none") }}</p>
    </CardContent>
  </Card>
</template>
