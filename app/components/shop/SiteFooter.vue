<script setup lang="ts">
// Footer landmark (storefront-shell spec, "Footer"). Optional parts come from the site-info feed and
// collapse without placeholders; while the feed is pending they render fixed-size skeletons. The
// language and theme switches live in the base row and never depend on site-info.
const { t } = useI18n();
const routes = useShopRoutes();
const dialog = useSignInDialog();
const siteInfo = useSiteInfo();
const contactOpen = ref(false);
const signOutOpen = ref(false);

const visibility = siteInfo.visibility;
const loading = siteInfo.isLoading;
const social = computed(() => siteInfo.info.value?.links?.social ?? []);
const linkClass = "hover:text-shop-ink underline-offset-4 hover:underline";
</script>

<template>
  <footer data-slot="site-footer" :aria-label="t('footer.label')" class="bg-shop-surface border-shop-line text-shop-muted border-t text-[15px]">
    <div class="px-shop-page mx-auto max-w-[calc(1312px+2*var(--spacing-shop-page))] py-10">
      <div class="grid gap-8 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_1fr]">
        <div class="max-w-sm">
          <NuxtLink :to="routes.about()" class="text-shop-ink font-semibold">{{ t("footer.aboutTitle") }}</NuxtLink>
          <p class="mt-2">{{ t("footer.aboutBlurb") }}</p>
        </div>

        <nav :aria-label="t('footer.shop')">
          <h2 class="text-shop-ink mb-3 font-semibold">{{ t("footer.shop") }}</h2>
          <ul class="grid gap-2">
            <li><NuxtLink :to="routes.shopGender('women')" :class="linkClass">{{ t("footer.women") }}</NuxtLink></li>
            <li><NuxtLink :to="routes.shopGender('men')" :class="linkClass">{{ t("footer.men") }}</NuxtLink></li>
            <li><NuxtLink :to="routes.shopPopular()" :class="linkClass">{{ t("footer.popular") }}</NuxtLink></li>
            <!-- Brands and Notes have no dedicated view route in v1; they open the catalog filters. -->
            <li><NuxtLink :to="routes.shop()" :class="linkClass">{{ t("footer.brands") }}</NuxtLink></li>
          </ul>
        </nav>

        <nav :aria-label="t('footer.visit')">
          <h2 class="text-shop-ink mb-3 font-semibold">{{ t("footer.visit") }}</h2>
          <ul class="grid gap-2">
            <li><NuxtLink :to="routes.shop()" :class="linkClass">{{ t("footer.notes") }}</NuxtLink></li>
            <li v-if="loading" aria-hidden="true"><span class="bg-shop-soft block h-5 w-24 motion-safe:animate-pulse rounded" /></li>
            <template v-else>
              <li v-if="visibility.faq"><NuxtLink :to="routes.faq()" :class="linkClass">{{ t("footer.faq") }}</NuxtLink></li>
              <li v-if="visibility.contact">
                <button type="button" data-slot="footer-contact" :class="[linkClass, 'text-start']" @click="contactOpen = true">
                  {{ t("footer.contact") }}
                </button>
              </li>
            </template>
          </ul>
        </nav>

        <nav :aria-label="t('footer.account')">
          <h2 class="text-shop-ink mb-3 font-semibold">{{ t("footer.account") }}</h2>
          <AuthState>
            <template #placeholder>
              <span aria-hidden="true" class="bg-shop-soft block h-5 w-24 motion-safe:animate-pulse rounded" />
            </template>
            <template #guest>
              <button type="button" :class="[linkClass, 'text-start']" @click="dialog.open()">{{ t("footer.signIn") }}</button>
            </template>
            <template #user>
              <ul class="grid gap-2">
                <li><NuxtLink :to="routes.profile()" :class="linkClass">{{ t("nav.profile") }}</NuxtLink></li>
                <li><NuxtLink :to="routes.orders()" :class="linkClass">{{ t("nav.orders") }}</NuxtLink></li>
                <li><NuxtLink :to="routes.wallet()" :class="linkClass">{{ t("nav.wallet") }}</NuxtLink></li>
                <!-- The only Sign out on phones (their top bar has no avatar menu); same confirmation as the avatar menu. -->
                <li><button type="button" data-slot="footer-sign-out" :class="[linkClass, 'text-start']" @click="signOutOpen = true">{{ t("nav.signOut") }}</button></li>
              </ul>
            </template>
          </AuthState>
        </nav>
      </div>

      <div class="border-shop-line mt-10 flex flex-wrap items-center justify-between gap-4 border-t pt-6">
        <p>{{ t("footer.tagline") }}</p>
        <div class="flex flex-wrap items-center gap-4">
          <span v-if="loading" aria-hidden="true" class="bg-shop-soft block h-5 w-28 motion-safe:animate-pulse rounded" />
          <FooterSocialPopover v-else-if="visibility.social" :links="social" />
          <div role="group" :aria-label="t('footer.settings')" class="flex items-center gap-2">
            <LanguageSwitch variant="footer" />
            <AppearanceSwitch variant="footer" />
          </div>
        </div>
      </div>
    </div>
    <SignOutConfirm v-model:open="signOutOpen" />
    <FooterContactDialog v-model:open="contactOpen" :info="siteInfo.info.value" />
  </footer>
</template>
