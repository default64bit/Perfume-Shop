<script setup lang="ts">
import { toast } from "vue-sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { ADMIN_NAV_ICONS } from "~/components/admin/admin-nav-icons";
import AdminUserNamesDialog from "~/components/admin/AdminUserNamesDialog.vue";
import AdminUserReasonDialog from "~/components/admin/AdminUserReasonDialog.vue";
import AdminUserRolesDialog from "~/components/admin/AdminUserRolesDialog.vue";
import { useAdminBreadcrumbs } from "~/composables/admin/useAdminBreadcrumbs";
import { useAdminUser, useUserMutations } from "~/composables/admin/useAdminUsers";
import { parseApiError } from "~~/shared/utils/api-error-client";
import { formatDate, formatDateTime } from "~~/shared/utils/format-date";
import { formatPhoneForDisplay, toLocaleDigits } from "~~/shared/utils/locale-digits";
import { localizedPath } from "~~/shared/utils/locale-path";

// One account (admin-users spec "User page"): the header with its badges and the account actions,
// the Account and Access cards and the links to the wallet and the user's reviews. Every action is a
// dialog; after success a toast shows and the page refetches. The actions the rules forbid are not
// rendered (own account, super without a super actor, the default admin); the server enforces them
// again. A `409 invalid_transition` says the account was already changed and refetches.
definePageMeta({ permission: "view-users" });

const { t, locale } = useI18n();
const route = useRoute();
const { session } = useAuthSession();
const digits = computed(() => (locale.value === "en" ? "en" : "fa"));
const localePath = (path: string) => localizedPath(path, digits.value);
const permissions = computed(() => (session.value?.loggedIn ? (session.value.user?.permissions ?? []) : []));
const can = (...keys: string[]) => keys.every((key) => permissions.value.includes(key));

const id = computed(() => String(route.params.id));
const query = useAdminUser(id);
const user = computed(() => query.data.value);
const notFound = computed(() => query.isError.value && parseApiError(query.error.value).status === 404);

const nameOf = (value: { givenName: string | null; familyName: string | null }) => [value.givenName, value.familyName].filter(Boolean).join(" ") || t("admin.users.noName");
const displayName = computed(() => (user.value ? nameOf(user.value) : ""));
const roleLabel = (role: { name: string; isSuper: boolean }) => (role.isSuper ? t("admin.roles.superName") : role.name);

// --- what this admin may do here ----------------------------------------------------------------
const holdsSuper = computed(() => Boolean(user.value?.roles.some((role) => role.isSuper)));
// Never on oneself, and an account holding super needs a super viewer; both are re-checked by the server.
const mayAct = computed(() => Boolean(user.value && !user.value.isSelf && (user.value.viewerIsSuper || !holdsSuper.value)));
const canDisable = computed(() => mayAct.value && can("disable-users") && !user.value!.isDefaultAdmin && user.value!.status === "active");
const canEnable = computed(() => mayAct.value && can("disable-users") && user.value!.status === "disabled");
const canPromote = computed(() => mayAct.value && can("promote-admins", "manage-roles") && !user.value!.isAdmin && user.value!.status === "active");
const canEditRoles = computed(() => mayAct.value && can("manage-roles") && user.value!.isAdmin);
const canDemote = computed(() => mayAct.value && can("demote-admins", "manage-roles") && user.value!.isAdmin && !user.value!.isDefaultAdmin);

// --- the breadcrumb --------------------------------------------------------------------------------
const breadcrumbs = useAdminBreadcrumbs();
watchEffect(() =>
  breadcrumbs.set([
    { labelKey: "admin.nav.groups.people" },
    { labelKey: "admin.nav.items.users", to: localePath("/admin/users") },
    { label: displayName.value || t("admin.users.detail.loadingName") },
  ]),
);
onBeforeUnmount(() => breadcrumbs.set(null));
useHead({ title: () => (displayName.value ? `${displayName.value} · ${t("admin.nav.items.users")}` : t("admin.nav.items.users")) });

// --- dialogs -------------------------------------------------------------------------------------
const namesOpen = ref(false);
const rolesMode = ref<"promote" | "edit">("edit");
const rolesOpen = ref(false);
const reasonAction = ref<"disable" | "enable" | "demote">("disable");
const reasonOpen = ref(false);
const { disable, enable, demote } = useUserMutations();
const reasonPending = computed(() => disable.isPending.value || enable.isPending.value || demote.isPending.value);

const openRoles = (mode: "promote" | "edit") => {
  rolesMode.value = mode;
  rolesOpen.value = true;
};
const openReason = (action: "disable" | "enable" | "demote") => {
  reasonAction.value = action;
  reasonOpen.value = true;
};
/** The account changed underneath the open dialog: say so, close it and show the account as it is now. */
function stale() {
  namesOpen.value = rolesOpen.value = reasonOpen.value = false;
  toast.error(t("admin.users.toast.stale"));
  void query.refetch();
}
const refreshed = () => {
  namesOpen.value = rolesOpen.value = false;
};
// "Remove admin access" from the Edit roles dialog's last-role message.
const roleDialogToDemote = () => {
  rolesOpen.value = false;
  openReason("demote");
};

const TOASTS = { disable: "disabled", enable: "enabled", demote: "demoted" } as const;
async function confirmReason(reason: string) {
  const action = reasonAction.value;
  try {
    await { disable, enable, demote }[action].mutateAsync({ id: id.value, body: { reason } });
    toast.success(t(`admin.users.toast.${TOASTS[action]}`));
    reasonOpen.value = false;
  } catch (error) {
    const parsed = parseApiError(error);
    if (parsed.code === "invalid_transition") stale();
    else if (parsed.code === "default_admin_protected") {
      reasonOpen.value = false;
      toast.error(t("admin.users.toast.defaultAdminProtected"));
      void query.refetch();
    } else if (parsed.status === 403) {
      // The shell toasts the lost permission; a changed role of the person or the viewer is shown fresh.
      reasonOpen.value = false;
      void query.refetch();
    } else if (parsed.status !== 401) toast.error(t("admin.users.toast.failed"));
  }
}

const reviewsPath = computed(() => ({ path: localePath("/admin/reviews"), query: { q: `0${user.value!.phoneE164.slice(3)}` } }));
</script>

<template>
  <div class="flex flex-col gap-6">
    <div v-if="notFound" role="alert" class="grid justify-items-center gap-2 rounded-lg border p-10 text-center" data-slot="user-not-found">
      <h1 class="text-xl font-semibold">{{ t("admin.users.detail.notFound.title") }}</h1>
      <p class="text-muted-foreground text-sm">{{ t("admin.users.detail.notFound.description") }}</p>
      <Button as-child variant="outline" class="mt-2"><NuxtLink :to="localePath('/admin/users')">{{ t("admin.users.detail.notFound.back") }}</NuxtLink></Button>
    </div>

    <template v-else>
      <AdminPageHeader :title="displayName || t('admin.users.detail.loadingName')" :icon="ADMIN_NAV_ICONS.users">
        <template v-if="user" #actions>
          <Button v-if="can('edit-users')" type="button" variant="outline" data-slot="edit-names" @click="namesOpen = true">{{ t("admin.users.actions.editNames") }}</Button>
          <Button v-if="canDisable" type="button" variant="destructive" data-slot="disable-user" @click="openReason('disable')">{{ t("admin.users.actions.disable") }}</Button>
          <Button v-if="canEnable" type="button" data-slot="enable-user" @click="openReason('enable')">{{ t("admin.users.actions.enable") }}</Button>
        </template>
        <template v-if="user" #toolbar>
          <div class="flex flex-wrap items-center gap-2 text-sm" data-slot="user-badges">
            <span dir="ltr">{{ formatPhoneForDisplay(user.phoneE164, digits) }}</span>
            <Badge :variant="user.isAdmin ? 'secondary' : 'outline'">{{ t(user.isAdmin ? "admin.users.types.admin" : "admin.users.types.shopper") }}</Badge>
            <Badge v-if="user.isDefaultAdmin" variant="outline">{{ t("admin.users.defaultAdmin") }}</Badge>
            <Badge v-if="user.status === 'disabled'" variant="secondary">{{ t("admin.users.statuses.disabled") }}</Badge>
            <Badge v-if="user.isSelf" variant="outline">{{ t("admin.users.you") }}</Badge>
          </div>
        </template>
      </AdminPageHeader>

      <div v-if="query.isError.value && !user" role="alert" class="flex flex-col items-start gap-3 rounded-lg border p-4" data-slot="user-load-error">
        <p class="text-sm font-medium">{{ t("admin.users.detail.loadError") }}</p>
        <Button type="button" variant="outline" size="sm" @click="query.refetch()">{{ t("admin.shell.retry") }}</Button>
      </div>
      <div v-else-if="!user" class="grid gap-4 lg:grid-cols-2" data-slot="user-loading" aria-busy="true">
        <Skeleton class="h-56 w-full" />
        <Skeleton class="h-56 w-full" />
      </div>
      <template v-else>
        <div class="grid items-start gap-4 lg:grid-cols-2" :class="query.isFetching.value ? 'opacity-80' : undefined">
          <Card data-slot="account-card">
            <CardHeader><CardTitle><h2>{{ t("admin.users.detail.account.title") }}</h2></CardTitle></CardHeader>
            <CardContent>
              <dl class="grid gap-3 text-sm sm:grid-cols-[auto_1fr] sm:gap-x-6">
                <dt class="text-muted-foreground">{{ t("admin.users.fields.givenName") }}</dt>
                <dd data-slot="given-name">{{ user.givenName ?? "—" }}</dd>
                <dt class="text-muted-foreground">{{ t("admin.users.fields.familyName") }}</dt>
                <dd data-slot="family-name">{{ user.familyName ?? "—" }}</dd>
                <dt class="text-muted-foreground">{{ t("admin.users.fields.phone") }}</dt>
                <dd dir="ltr" class="justify-self-start">{{ formatPhoneForDisplay(user.phoneE164, digits) }}</dd>
                <dt class="text-muted-foreground">{{ t("admin.users.columns.joined") }}</dt>
                <dd>{{ formatDate(user.createdAt, digits) }}</dd>
                <dt class="text-muted-foreground">{{ t("admin.users.columns.lastActive") }}</dt>
                <dd>{{ user.lastActiveAt ? formatDateTime(user.lastActiveAt, digits) : t("admin.users.neverSignedIn") }}</dd>
                <dt class="text-muted-foreground">{{ t("admin.users.detail.account.sessions") }}</dt>
                <dd data-slot="active-sessions">{{ toLocaleDigits(String(user.activeSessionCount), digits) }}</dd>
              </dl>
            </CardContent>
          </Card>

          <Card data-slot="access-card">
            <CardHeader><CardTitle><h2>{{ t("admin.users.detail.access.title") }}</h2></CardTitle></CardHeader>
            <CardContent class="grid gap-4">
              <p v-if="user.roles.length === 0" class="text-muted-foreground text-sm" data-slot="no-roles">{{ t("admin.users.detail.access.shopper") }}</p>
              <ul v-else class="flex flex-wrap gap-2" data-slot="roles">
                <li v-for="role in user.roles" :key="role.id"><Badge :variant="role.isSuper ? 'default' : 'outline'">{{ roleLabel(role) }}</Badge></li>
              </ul>
              <div v-if="canPromote || canEditRoles || canDemote" class="flex flex-wrap gap-2">
                <Button v-if="canPromote" type="button" data-slot="make-admin" @click="openRoles('promote')">{{ t("admin.users.actions.makeAdmin") }}</Button>
                <Button v-if="canEditRoles" type="button" variant="outline" data-slot="edit-roles" @click="openRoles('edit')">{{ t("admin.users.actions.editRoles") }}</Button>
                <Button v-if="canDemote" type="button" variant="destructive" data-slot="remove-access" @click="openReason('demote')">{{ t("admin.users.actions.removeAccess") }}</Button>
              </div>
            </CardContent>
          </Card>
        </div>

        <nav v-if="can('view-wallets') || can('moderate-reviews')" class="flex flex-wrap gap-2" :aria-label="t('admin.users.detail.links.label')" data-slot="user-links">
          <Button v-if="can('view-wallets')" as-child variant="outline"><NuxtLink :to="localePath(`/admin/wallets/${user.id}`)">{{ t("admin.users.detail.links.wallet") }}</NuxtLink></Button>
          <Button v-if="can('moderate-reviews')" as-child variant="outline"><NuxtLink :to="reviewsPath">{{ t("admin.users.detail.links.reviews") }}</NuxtLink></Button>
        </nav>

        <AdminUserNamesDialog v-model:open="namesOpen" :user="user" @saved="refreshed" @stale="stale" />
        <AdminUserRolesDialog v-model:open="rolesOpen" :mode="rolesMode" :user="user" :can-demote="canDemote" @saved="refreshed" @stale="stale" @demote="roleDialogToDemote" />
        <AdminUserReasonDialog v-model:open="reasonOpen" :action="reasonAction" :name="displayName" :pending="reasonPending" @confirm="confirmReason" />
      </template>
    </template>
  </div>
</template>
