<script setup lang="ts">
import { toast } from "vue-sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import AdminUserRoleChecklist from "~/components/admin/AdminUserRoleChecklist.vue";
import { useAdminRoleOptions } from "~/composables/admin/useAdminRoles";
import { useUserMutations } from "~/composables/admin/useAdminUsers";
import type { AdminUserPage } from "~~/shared/schemas/admin-users";
import { parseApiError } from "~~/shared/utils/api-error-client";

// Make admin (a shopper gets their first roles) and Edit roles (an admin's whole set of roles), one
// dialog (admin-users spec "Promoting and editing roles"). Emptying the set is not a role edit: the
// server answers `last_role` and the dialog points to Remove admin access. The dialog owns its
// mutation and reports `saved`, `stale` (the account changed underneath) and `demote`.
const props = defineProps<{ mode: "promote" | "edit"; user: AdminUserPage; canDemote: boolean }>();
const open = defineModel<boolean>("open", { required: true });
const emit = defineEmits<{ saved: []; stale: []; demote: [] }>();

const { t } = useI18n();
const { setRoles } = useUserMutations();
const roleOptions = useAdminRoleOptions();
const selected = ref<string[]>([]);
const problem = ref<"none" | "lastRole" | "unknownRole" | null>(null);

// Each opening starts from the roles the account holds now.
watch(open, (isOpen) => {
  if (!isOpen) return;
  selected.value = props.user.roles.map((role) => role.id);
  problem.value = null;
});
watch(selected, () => (problem.value = null));

const superLocked = computed(() => props.user.isDefaultAdmin && props.user.roles.some((role) => role.isSuper));

async function submit() {
  if (setRoles.isPending.value) return;
  if (selected.value.length === 0) {
    problem.value = props.mode === "edit" ? "lastRole" : "none";
    return;
  }
  try {
    await setRoles.mutateAsync({ id: props.user.id, body: { roleIds: selected.value } });
    toast.success(t(props.mode === "promote" ? "admin.users.toast.promoted" : "admin.users.toast.rolesSaved"));
    emit("saved");
  } catch (error) {
    const parsed = parseApiError(error);
    if (parsed.code === "last_role") problem.value = "lastRole";
    else if (parsed.code === "invalid_transition" || parsed.code === "account_disabled") emit("stale");
    else if (parsed.code === "validation_failed") {
      // A role was deleted while the dialog was open.
      problem.value = "unknownRole";
      void roleOptions.refetch();
    } else if (parsed.status !== 401 && parsed.status !== 403) toast.error(t("admin.users.toast.failed"));
  }
}
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent class="sm:max-w-md" data-slot="user-roles-dialog">
      <DialogHeader>
        <DialogTitle>{{ t(`admin.users.dialogs.roles.${mode}.title`) }}</DialogTitle>
        <DialogDescription>{{ t(`admin.users.dialogs.roles.${mode}.description`) }}</DialogDescription>
      </DialogHeader>
      <form class="grid gap-4" novalidate @submit.prevent="submit">
        <AdminUserRoleChecklist v-model="selected" :locked-super="superLocked" :invalid="problem !== null" describedby="user-roles-problem" />
        <p v-if="superLocked" class="text-muted-foreground text-sm">{{ t("admin.users.dialogs.roles.superLocked") }}</p>
        <div v-if="problem" id="user-roles-problem" role="alert" class="text-destructive grid justify-items-start gap-2 text-sm" data-slot="roles-problem">
          <p>{{ t(`admin.users.dialogs.roles.problems.${problem}`) }}</p>
          <Button v-if="problem === 'lastRole' && canDemote" type="button" variant="outline" size="sm" data-slot="roles-to-demote" @click="emit('demote')">{{ t("admin.users.actions.removeAccess") }}</Button>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" :disabled="setRoles.isPending.value" @click="open = false">{{ t("admin.users.dialogs.cancel") }}</Button>
          <Button type="submit" :loading="setRoles.isPending.value">{{ t(`admin.users.dialogs.roles.${mode}.confirm`) }}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>
