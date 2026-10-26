<script setup lang="ts">
import type { AdminTaxonomyRow } from "~~/shared/schemas/admin-taxonomy";
import TaxonomyFormDialog from "./TaxonomyFormDialog.vue";

// The shared create/edit dialog for occasions (reused by the list page, the checklist and the product form).
defineProps<{ record?: AdminTaxonomyRow | null }>();
const open = defineModel<boolean>("open", { required: true });
const emit = defineEmits<{ created: [record: AdminTaxonomyRow]; updated: [record: AdminTaxonomyRow] }>();
</script>

<template>
  <TaxonomyFormDialog v-model:open="open" kind="occasion" :record="record" @created="emit('created', $event)" @updated="emit('updated', $event)" />
</template>
