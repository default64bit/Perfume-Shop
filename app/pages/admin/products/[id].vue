<script setup lang="ts">
import ProductEditor from "~/components/admin/ProductEditor.vue";

// Edit a perfume; an admin with only view-products sees the same page read-only.
definePageMeta({ permission: "view-products" });
const route = useRoute();
</script>

<template>
  <ProductEditor :key="String(route.params.id)" :product-id="String(route.params.id)" />
</template>
