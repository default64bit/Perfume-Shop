import type { Tx } from "../database/types";
import * as repository from "../repositories/notification-events.repository";
import { fanOutAdminChannels } from "./admin-channel-fanout.service";
import {
  ATTENTION_TYPES,
  attentionDedupeKey,
  attentionPermission,
  attentionSource,
  smsDedupeKey,
  type AttentionIds,
  type AttentionTokenName,
  type AttentionType,
  type SmsEventKey,
  type SmsSubject,
} from "../../shared/constants/notification-catalog";
import type { Locale } from "../../shared/constants/database-enums";
import { formatSmsTokens, type SmsTokenValues } from "../../shared/utils/notification-tokens";

// The one way a business change raises notifications (notifications spec, "Events are written in the source
// transaction"). Both helpers take the caller's transaction, so an event exists exactly when the change that
// caused it committed, and a replay (repeated transition, duplicate callback) writes nothing new because every
// insert is `ON CONFLICT (dedupe_key) DO NOTHING`. Delivery happens later in the worker; a failed send never
// touches business state.

export interface SmsEventInput<K extends SmsEventKey = SmsEventKey> {
  kind: "sms";
  event: K;
  subject: SmsSubject<K>;
  /** The order the SMS is about: its checkout locale and the purchaser's verified phone snapshotted at creation. */
  order: { id: string; locale: Locale; phone: string };
  values: SmsTokenValues;
}

export interface AttentionEventInput<T extends AttentionType = AttentionType> {
  kind: "attention";
  type: T;
  ids: AttentionIds<T>;
  /** Non-personal values by name; stored raw, in the type's token order. */
  tokens: Partial<Record<AttentionTokenName, string | number>>;
}

export interface RecordResult {
  /** False when the event had already been recorded and nothing was written. */
  created: boolean;
}

export function recordNotificationEvent<K extends SmsEventKey>(tx: Tx, event: SmsEventInput<K>): Promise<RecordResult>;
export function recordNotificationEvent<T extends AttentionType>(tx: Tx, event: AttentionEventInput<T>): Promise<RecordResult>;
export async function recordNotificationEvent(tx: Tx, event: SmsEventInput | AttentionEventInput): Promise<RecordResult> {
  if (event.kind === "sms") return recordSms(tx, event);
  return recordAttention(tx, event);
}

async function recordSms(tx: Tx, event: SmsEventInput): Promise<RecordResult> {
  const queued = await repository.insertSmsOutbox(tx, {
    dedupeKey: smsDedupeKey(event.event, event.subject as never),
    eventKey: event.event,
    locale: event.order.locale,
    recipient: event.order.phone,
    tokens: formatSmsTokens(event.event, event.values, event.order.locale),
    sourceEntityType: "order",
    sourceEntityId: event.order.id,
  });
  return { created: queued !== undefined };
}

async function recordAttention(tx: Tx, event: AttentionEventInput): Promise<RecordResult> {
  const { type } = event;
  const ids = event.ids as never;
  const source = attentionSource(type, ids);
  const tokens = ATTENTION_TYPES[type].tokens.map((name) => {
    const value = event.tokens[name];
    if (value === undefined || value === "") throw new Error(`Attention ${type} needs a ${name} token`);
    return String(value);
  });
  const requiredPermission = attentionPermission(type, ids);
  const inserted = await repository.insertAttention(tx, {
    type,
    requiredPermission,
    sourceEntityType: source.type,
    sourceEntityId: source.id,
    tokens,
    dedupeKey: attentionDedupeKey(type, ids),
  });
  // A replay inserted nothing, so it queues nothing; a new item reaches each admin's chosen external channels.
  if (inserted !== undefined) await fanOutAdminChannels(tx, { id: inserted, type, requiredPermission, sourceEntityType: source.type, sourceEntityId: source.id, tokens });
  return { created: inserted !== undefined };
}

/**
 * Marks the attention item done when its underlying task is resolved, in the resolving transaction. Sets
 * `resolved_at` once: true for the call that resolved it, false for a repeat or a key never raised (such as a
 * review that was already pending before notifications shipped).
 */
export function resolveAttention(tx: Tx, dedupeKey: string): Promise<boolean> {
  return repository.markResolved(tx, dedupeKey);
}
