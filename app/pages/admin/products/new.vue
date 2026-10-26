<script setup lang="ts">
import ProductEditor from "~/components/admin/ProductEditor.vue";

// Create a draft perfume (admin-products spec). Only admins who may create products reach it.
definePageMeta({ permission: "create-products" });
</script>

<template>
  <ProductEditor />
</template>
