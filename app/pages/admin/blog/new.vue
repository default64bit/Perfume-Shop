<script setup lang="ts">
import AdminBlogArticleEditor from "~/components/admin/blog/AdminBlogArticleEditor.vue";

// Create a draft Article (admin-blog spec). The page is gated by `manage-blog`, like the rest of the Blog.
definePageMeta({ permission: "manage-blog" });
</script>

<template>
  <AdminBlogArticleEditor />
</template>
