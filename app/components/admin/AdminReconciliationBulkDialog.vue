<script setup lang="ts">
import { toast } from "vue-sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useAdminOrderFormat } from "~/composables/admin/useAdminOrderFormat";
import { useReconciliationMutations } from "~/composables/admin/useAdminReconciliation";
import { EVIDENCE_MAX, RESOLUTION_REASON_MAX, bulkNoFundsBodySchema } from "~~/shared/schemas/admin-reconciliation";
import { parseApiError, parseFieldErrors } from "~~/shared/utils/api-error-client";
import { errorKey } from "~~/shared/utils/shop-settings";

// Marks the selected likely-returned-automatically cases of the page as "no money received" (spec "Bulk"): one
// evidence note and one reason applied to each, all or nothing, one audit event per case. A case that is resolved,
// not low-risk or still live refuses the whole batch and is named in the message; the server owns every rule.
const props = defineProps<{ caseIds: string[] }>();
const open = defineModel<boolean>("open", { required: true });
const emit = defineEmits<{ done: [] }>();
const { t, te, num } = useAdminOrderFormat();
const mutations = useReconciliationMutations();

const evidence = ref("");
const reason = ref("");
const errors = ref<Record<string, string>>({});
const refusal = ref<string | null>(null);
watch(open, (isOpen) => {
  if (!isOpen) return;
  evidence.value = reason.value = "";
  errors.value = {};
  refusal.value = null;
});
watch([evidence, reason], () => (errors.value = {}));

async function submit() {
  if (mutations.bulk.isPending.value) return;
  const parsed = bulkNoFundsBodySchema.safeParse({ caseIds: props.caseIds, evidenceReference: evidence.value, reason: reason.value });
  if (!parsed.success) {
    const next: Record<string, string> = {};
    for (const issue of parsed.error.issues) next[String(issue.path[0] ?? "form")] ??= issue.message;
    errors.value = next;
    return;
  }
  try {
    const result = await mutations.bulk.mutateAsync(parsed.data);
    open.value = false;
    toast.success(t("admin.reconciliation.bulk.done", { count: num(result.resolved.length) }));
    emit("done");
  } catch (error) {
    const info = parseApiError(error);
    if (info.status === 400 && info.code === "validation_failed") {
      errors.value = Object.fromEntries(Object.entries(parseFieldErrors(error)).flatMap(([field, messages]) => (messages[0] ? [[field, messages[0]]] : [])));
    } else if (info.code === "case_already_resolved" || info.code === "case_not_low_risk" || info.code === "case_subject_live" || info.code === "own_case" || info.status === 404) {
      refusal.value = info.code ?? "stale";
      await mutations.refresh();
    } else toast.error(t("admin.reconciliation.toast.failed"));
  } finally {
    mutations.bulk.reset();
  }
}
const message = (field: string) => {
  const code = errors.value[field];
  if (!code) return "";
  const key = `admin.reconciliation.form.errors.${errorKey(code)}`;
  return t(te(key) ? key : "admin.reconciliation.form.errors.invalid");
};
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent class="sm:max-w-md" data-slot="bulk-dialog">
      <DialogHeader>
        <DialogTitle>{{ t("admin.reconciliation.bulk.title") }}</DialogTitle>
        <DialogDescription>{{ t("admin.reconciliation.bulk.description", { count: num(caseIds.length) }) }}</DialogDescription>
      </DialogHeader>
      <form class="grid gap-4" novalidate @submit.prevent="submit">
        <p v-if="refusal" class="text-destructive text-sm" role="alert" data-slot="bulk-refusal">{{ t(`admin.reconciliation.bulk.refused.${errorKey(refusal)}`) }}</p>
        <div class="grid gap-1.5">
          <Label for="bulk-evidence">{{ t("admin.reconciliation.form.evidence") }}</Label>
          <Input id="bulk-evidence" v-model="evidence" dir="ltr" autocomplete="off" :maxlength="EVIDENCE_MAX" :aria-invalid="Boolean(errors.evidenceReference)" :aria-describedby="errors.evidenceReference ? 'bulk-evidence-error' : 'bulk-evidence-hint'" />
          <p id="bulk-evidence-hint" class="text-muted-foreground text-xs">{{ t("admin.reconciliation.bulk.evidenceHint") }}</p>
          <p v-if="errors.evidenceReference" id="bulk-evidence-error" class="text-destructive text-sm" role="alert">{{ message("evidenceReference") }}</p>
        </div>
        <div class="grid gap-1.5">
          <Label for="bulk-reason">{{ t("admin.reconciliation.form.reason") }}</Label>
          <Textarea id="bulk-reason" v-model="reason" rows="3" :maxlength="RESOLUTION_REASON_MAX" :aria-invalid="Boolean(errors.reason)" :aria-describedby="errors.reason ? 'bulk-reason-error' : 'bulk-reason-hint'" />
          <p id="bulk-reason-hint" class="text-muted-foreground text-xs">{{ t("admin.reconciliation.form.reasonHint") }}</p>
          <p v-if="errors.reason" id="bulk-reason-error" class="text-destructive text-sm" role="alert">{{ message("reason") }}</p>
        </div>
        <p v-if="errors.caseIds" class="text-destructive text-sm" role="alert">{{ message("caseIds") }}</p>
        <DialogFooter>
          <Button type="button" variant="outline" :disabled="mutations.bulk.isPending.value" @click="open = false">{{ t("admin.reconciliation.bulk.cancel") }}</Button>
          <Button type="submit" data-slot="bulk-submit" :loading="mutations.bulk.isPending.value">{{ t("admin.reconciliation.bulk.submit") }}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>
