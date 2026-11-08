import { PUSH_TEST_COPY, PUSH_TEST_EVENT_KEY } from "../../shared/constants/admin-channels";
import { PUSH_TEST_INTERVAL_SECONDS, type PushDeviceView, type PushSubscribeBody, type PushTestResult } from "../../shared/schemas/admin-push-subscriptions";
import type { Db } from "../database/types";
import { channelAvailability } from "../notifications/channel-health";
import { findChannel, type AdminChannelRegistry } from "../notifications/admin-channels";
import { messageLocaleOf } from "../repositories/admin-channels.repository";
import { deleteOwnedByEndpoint, deleteOwnedById, findSendTarget, listDevices, ownerOfEndpoint, upsertSubscription, type PushDevice } from "../repositories/admin-push-subscriptions.repository";
import { deviceLabelFromUserAgent } from "../utils/device-label";
import { DomainError, tooManyRequests } from "../utils/domain-errors";
import { auditedTransaction, type AuditContext } from "./admin-audit.service";

// An admin's own browser push devices (admin-notifications spec "API contract"). Own devices only: another admin's
// id is a 404. The endpoint and the keys go in and are never returned, logged or audited.

export interface PushSubscriptionsDeps {
  db: Db;
  channels: AdminChannelRegistry;
  now?: () => Date;
}

const toView = (device: PushDevice): PushDeviceView => ({
  id: device.id,
  deviceLabel: device.deviceLabel,
  localeScope: device.localeScope,
  createdAt: device.createdAt.toISOString(),
  lastSuccessAt: device.lastSuccessAt?.toISOString() ?? null,
});

const notFound = () => new DomainError(404, "Not Found", "not_found");

export async function listPushDevices({ db }: PushSubscriptionsDeps, adminUserId: string): Promise<PushDeviceView[]> {
  return (await listDevices(db, adminUserId)).map(toView);
}

/** Subscribes this browser; an endpoint that belongs to another admin moves to the caller. The label comes from the user agent, which is not stored. */
export async function subscribePush(deps: PushSubscriptionsDeps, context: AuditContext, input: PushSubscribeBody & { userAgent?: string | null }): Promise<PushDeviceView> {
  const deviceLabel = deviceLabelFromUserAgent(input.userAgent);
  return auditedTransaction(deps.db, context, async (tx) => {
    const previousOwner = await ownerOfEndpoint(tx, input.endpoint);
    const device = await upsertSubscription(tx, { adminUserId: context.actorUserId, endpoint: input.endpoint, p256dh: input.keys.p256dh, auth: input.keys.auth, localeScope: input.localeScope, deviceLabel });
    return {
      result: toView(device),
      audit: {
        action: "admin_push_subscription.create",
        entityType: "admin_push_subscription",
        entityId: device.id,
        changeSummary: { deviceLabel: device.deviceLabel, localeScope: device.localeScope, ...(previousOwner && previousOwner !== context.actorUserId ? { movedFromAdminId: previousOwner } : {}) },
      },
    };
  });
}

/** Removes one of the caller's own devices, by id or by endpoint ("this browser"). */
export async function removePushDevice(deps: PushSubscriptionsDeps, context: AuditContext, target: { id: string } | { endpoint: string }): Promise<void> {
  await auditedTransaction(deps.db, context, async (tx) => {
    const device = "id" in target ? await deleteOwnedById(tx, context.actorUserId, target.id) : await deleteOwnedByEndpoint(tx, context.actorUserId, target.endpoint);
    if (!device) throw notFound();
    return {
      result: undefined,
      audit: { action: "admin_push_subscription.delete", entityType: "admin_push_subscription", entityId: device.id, changeSummary: { deviceLabel: device.deviceLabel, localeScope: device.localeScope, reason: "removed_by_admin" } },
    };
  });
}

// The last test push per admin. A test push is a convenience with no stored state (no audit, no outbox), so the
// 30 second pace lives in memory; the app runs as one process in v1.
const lastTest = new Map<string, number>();

/** For tests: forget every pace. */
export const resetPushTestPace = () => lastTest.clear();

/**
 * Pushes the fixed test text to one of the caller's devices, in the admin's message language. No inbox item, outbox
 * row or audit. At most one per admin per 30 seconds (`429`). Reports `sent`, `rejected` (the push service no longer
 * knows the device) or `unavailable` (channel off, down, throttled or unreachable).
 */
export async function sendPushTest(deps: PushSubscriptionsDeps, adminUserId: string, id: string): Promise<{ result: PushTestResult }> {
  const target = await findSendTarget(deps.db, id);
  if (!target || target.adminUserId !== adminUserId) throw notFound();

  const nowMs = (deps.now ?? (() => new Date()))().getTime();
  const last = lastTest.get(adminUserId);
  const windowMs = PUSH_TEST_INTERVAL_SECONDS * 1000;
  if (last !== undefined && nowMs - last < windowMs) throw tooManyRequests("push_test_rate_limited", Math.ceil((windowMs - (nowMs - last)) / 1000));

  const channel = findChannel(deps.channels, "push");
  if (!channel || (await channelAvailability(deps.db, channel)) !== "operational") return { result: "unavailable" };

  lastTest.set(adminUserId, nowMs);
  const locale = await messageLocaleOf(deps.db, adminUserId);
  const copy = PUSH_TEST_COPY[locale];
  const text = JSON.stringify({ title: copy.title, body: copy.body, link: null, locale, dir: locale === "fa" ? "rtl" : "ltr" });
  const outcome = await channel.send({ address: id, text, eventKey: PUSH_TEST_EVENT_KEY, locale, link: null, notificationId: null }, { db: deps.db });
  if (outcome.ok) return { result: "sent" };
  return { result: outcome.permanent && (outcome.category === "recipient_rejected" || outcome.category === "subscription_missing") ? "rejected" : "unavailable" };
}
