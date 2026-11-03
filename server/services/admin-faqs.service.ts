import type { Db, Tx } from "../database/types";
import type { AdminFaq, AdminFaqList, FaqCreateBody, FaqOrderBody, FaqUpdateBody } from "../../shared/schemas/admin-shop-content";
import * as repository from "../repositories/admin-faqs.repository";
import type { FaqRecord, FaqTexts } from "../repositories/admin-faqs.repository";
import { DomainError, staleContent, staleOrder } from "../utils/domain-errors";
import { auditedTransaction, type AuditContext } from "./admin-audit.service";

// The admin FAQ tab (.specs/admin-shop-content/spec.md "FAQ tab"). Every saved entry is public at once; a new entry
// goes to the end; a reorder names every current entry exactly once. Create, delete and reorder take one list lock, so
// the order and the set of entries cannot change under them. Audit summaries hold positions, counts and field names,
// never question or answer text.

export interface FaqDeps {
  db: Db;
}

const TEXT_FIELDS = ["questionFa", "questionEn", "answerFa", "answerEn"] as const satisfies readonly (keyof FaqTexts)[];

const notFound = () => new DomainError(404, "Not Found", "not_found");

const toAdminFaq = (record: FaqRecord, index: number): AdminFaq => ({
  id: record.id,
  position: index + 1,
  questionFa: record.questionFa,
  questionEn: record.questionEn,
  answerFa: record.answerFa,
  answerEn: record.answerEn,
  updatedAt: record.updatedAt.toISOString(),
});

const toList = (records: FaqRecord[]): AdminFaqList => ({ items: records.map(toAdminFaq) });

const textsOf = (body: FaqTexts): FaqTexts => ({ questionFa: body.questionFa, questionEn: body.questionEn, answerFa: body.answerFa, answerEn: body.answerEn });

export async function listFaqs({ db }: FaqDeps): Promise<AdminFaqList> {
  return toList(await repository.listFaqRecords(db));
}

export async function createFaq({ db }: FaqDeps, context: AuditContext, body: FaqCreateBody): Promise<AdminFaq> {
  return auditedTransaction(db, context, async (tx: Tx) => {
    await repository.lockFaqList(tx);
    const created = await repository.insertFaq(tx, textsOf(body));
    const total = (await repository.listFaqRecords(tx)).length;
    return {
      result: toAdminFaq(created, total - 1),
      audit: { action: "faq.create", entityType: "faq", entityId: created.id, changeSummary: { position: total, total } },
    };
  });
}

export async function updateFaq({ db }: FaqDeps, context: AuditContext, id: string, body: FaqUpdateBody): Promise<AdminFaq> {
  return auditedTransaction(db, context, async (tx: Tx) => {
    const current = await repository.lockFaq(tx, id);
    if (!current) throw notFound();
    const positionOf = async (faqId: string) => (await repository.listFaqRecords(tx)).findIndex((row) => row.id === faqId);
    if (new Date(body.expectedUpdatedAt).getTime() !== current.updatedAt.getTime()) throw staleContent(toAdminFaq(current, await positionOf(id)) as unknown as Record<string, unknown>);

    const next = textsOf(body);
    const changed = TEXT_FIELDS.filter((field) => current[field] !== next[field]);
    if (changed.length === 0) return { result: toAdminFaq(current, await positionOf(id)), audit: null };

    const saved = await repository.updateFaqTexts(tx, id, next);
    return {
      result: toAdminFaq(saved, await positionOf(id)),
      audit: { action: "faq.update", entityType: "faq", entityId: id, changeSummary: { changed } },
    };
  });
}

export async function deleteFaq({ db }: FaqDeps, context: AuditContext, id: string): Promise<void> {
  return auditedTransaction(db, context, async (tx: Tx) => {
    await repository.lockFaqList(tx);
    const records = await repository.listFaqRecords(tx);
    const index = records.findIndex((row) => row.id === id);
    if (index === -1 || !(await repository.deleteFaq(tx, id))) throw notFound();
    return {
      result: undefined,
      audit: { action: "faq.delete", entityType: "faq", entityId: id, changeSummary: { position: index + 1, total: records.length - 1 } },
    };
  });
}

export async function reorderFaqs({ db }: FaqDeps, context: AuditContext, body: FaqOrderBody): Promise<AdminFaqList> {
  return auditedTransaction(db, context, async (tx: Tx) => {
    await repository.lockFaqList(tx);
    const records = await repository.lockFaqRecords(tx);
    const known = new Set(records.map((row) => row.id));
    if (body.ids.length !== records.length || body.ids.some((faqId) => !known.has(faqId))) throw staleOrder(toList(records) as unknown as Record<string, unknown>);

    const moved = body.ids.flatMap((faqId, index) => {
      const from = records.findIndex((row) => row.id === faqId);
      return from === index ? [] : [{ id: faqId, from: from + 1, to: index + 1 }];
    });
    if (moved.length === 0) return { result: toList(records), audit: null };

    await repository.writeFaqOrder(tx, body.ids);
    return {
      result: toList(await repository.listFaqRecords(tx)),
      audit: { action: "faq.reorder", entityType: "faq", entityId: null, changeSummary: { count: records.length, moved } },
    };
  });
}
