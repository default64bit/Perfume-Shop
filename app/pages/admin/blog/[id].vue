<script setup lang="ts">
import AdminBlogArticleEditor from "~/components/admin/blog/AdminBlogArticleEditor.vue";

// Edit one Article (admin-blog spec). The key remounts the editor, and so resets its form, when the route moves to another Article.
definePageMeta({ permission: "manage-blog" });
const route = useRoute();
</script>

<template>
  <AdminBlogArticleEditor :key="String(route.params.id)" :article-id="String(route.params.id)" />
</template>
