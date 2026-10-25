import type { Db } from "../database/types";
import { BINDING_END_REASONS } from "../../shared/constants/telegram";
import { insertAuditEvent } from "../repositories/admin-audit.repository";
import { messageLocaleOf } from "../repositories/admin-channels.repository";
import * as bindings from "../repositories/admin-telegram-bindings.repository";

// The admin's Telegram subscription (.specs/telegram-bot/spec.md "Commands and subscription", "Rebind and
// invalidation", "Audit"). Each change and its audit event commit together. The audit payload carries the admin id and
// the binding id as the safe Telegram reference: never the contact payload, a phone or the token.

const ENTITY = "admin_telegram_binding";

export type SubscribeResult = { kind: "refused" } | { kind: "subscribed"; rebound: boolean } | { kind: "already_connected" };

/**
 * Binds the Telegram identity to the active admin who owns `phoneE164`. The caller has already proved the contact is
 * the sender's own. A repeat from the same identity changes nothing. Verifying from a second Telegram account ends the
 * admin's old binding (`rebound`) and tells that old chat; a Telegram account bound to another admin ends that
 * binding first.
 */
export async function subscribeFromContact(
  db: Db,
  input: { telegramUserId: number; chatId: number; phoneE164: string },
  now = new Date(),
): Promise<SubscribeResult> {
  return db.transaction(async (tx) => {
    const admin = await bindings.findActiveAdminByPhone(tx, input.phoneE164);
    if (!admin) return { kind: "refused" } as const;

    const holder = await bindings.activeByTelegramUser(tx, input.telegramUserId);
    if (holder?.adminUserId === admin.id) return { kind: "already_connected" } as const;
    if (holder) {
      // This Telegram account moves to a different admin. Its chat is this very chat, so only the audit records it.
      await bindings.endBinding(tx, holder.id, "invalidated", BINDING_END_REASONS.rebound, now);
      await insertAuditEvent(tx, { actorUserId: admin.id, action: "telegram-binding.invalidate", entityType: ENTITY, entityId: holder.id, outcome: "success", changeSummary: { adminId: holder.adminUserId, bindingId: holder.id, reason: BINDING_END_REASONS.rebound } });
    }

    const previous = await bindings.activeByAdmin(tx, admin.id);
    if (previous) {
      await bindings.endBinding(tx, previous.id, "invalidated", BINDING_END_REASONS.rebound, now);
      await bindings.insertSystemMessage(tx, {
        dedupeKey: `telegram-system:rebound:${previous.id}`,
        eventKey: "telegram.rebound",
        locale: await messageLocaleOf(tx, admin.id),
        chatId: previous.chatId,
        sourceEntityId: previous.id,
      });
    }

    const bindingId = await bindings.insertBinding(tx, { adminUserId: admin.id, telegramUserId: input.telegramUserId, chatId: input.chatId, phoneE164: input.phoneE164 });
    await insertAuditEvent(tx, {
      actorUserId: admin.id,
      action: previous ? "telegram-binding.rebind" : "telegram-binding.subscribe",
      entityType: ENTITY,
      entityId: bindingId,
      outcome: "success",
      changeSummary: { adminId: admin.id, bindingId, ...(previous ? { replacedBindingId: previous.id } : {}) },
    });
    return { kind: "subscribed", rebound: previous !== null } as const;
  });
}

/** `/stop`: ends the sender's own binding. True when there was one. */
export async function stopFromChat(db: Db, telegramUserId: number, now = new Date()): Promise<boolean> {
  return db.transaction(async (tx) => {
    const binding = await bindings.activeByTelegramUser(tx, telegramUserId);
    if (!binding || !(await bindings.endBinding(tx, binding.id, "stopped", BINDING_END_REASONS.userStop, now))) return false;
    await insertAuditEvent(tx, { actorUserId: binding.adminUserId, action: "telegram-binding.stop", entityType: ENTITY, entityId: binding.id, outcome: "success", changeSummary: { adminId: binding.adminUserId, bindingId: binding.id, reason: BINDING_END_REASONS.userStop } });
    return true;
  });
}

export async function isConnected(db: Db, telegramUserId: number): Promise<boolean> {
  return (await bindings.activeByTelegramUser(db, telegramUserId)) !== null;
}

/** Telegram refused to deliver to the chat for good (the bot was blocked or kicked): the subscription ends, by the system actor. */
export async function stopBindingForRejectedChat(db: Db, chatId: number, now = new Date()): Promise<void> {
  if (!Number.isSafeInteger(chatId)) return;
  await db.transaction(async (tx) => {
    const binding = await bindings.activeByChat(tx, chatId);
    if (!binding || !(await bindings.endBinding(tx, binding.id, "stopped", BINDING_END_REASONS.blocked, now))) return;
    await insertAuditEvent(tx, { actorUserId: null, action: "telegram-binding.stop", entityType: ENTITY, entityId: binding.id, outcome: "success", changeSummary: { adminId: binding.adminUserId, bindingId: binding.id, reason: BINDING_END_REASONS.blocked } });
  });
}
