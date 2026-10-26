<script setup lang="ts">
// The profile shell (profile spec): one private parent page with the section navigation beside (lg
// and up) or above (the sticky pill row) the nested section page. The route rules already serve it
// uncached with `X-Robots-Tag: noindex` and the server redirects guests to /sign-in; the meta tag
// repeats the noindex for crawlers that read the HTML only. Sections load their own data, so a
// failing section never blanks this shell.
useHead({ meta: [{ name: "robots", content: "noindex" }] });
</script>

<template>
  <div data-page="profile" class="px-shop-page mx-auto flex max-w-[calc(1312px+2*var(--spacing-shop-page))] flex-col pb-10 lg:flex-row lg:items-start lg:gap-8 lg:pt-3">
    <ProfileNav />
    <div class="min-w-0 flex-1 pt-4 lg:pt-0">
      <NuxtPage />
    </div>
  </div>
</template>
