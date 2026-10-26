<script setup lang="ts">
import RoleEditor from "~/components/admin/RoleEditor.vue";

// Create a role (admin-roles spec "Role page"). Only admins who may manage roles reach it.
definePageMeta({ permission: "manage-roles" });
</script>

<template>
  <RoleEditor />
</template>
