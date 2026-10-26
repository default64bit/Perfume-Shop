import type { Db } from "../database/types";
import type { LandingSectionData } from "../../shared/schemas/landing";
import { listFaqs } from "../repositories/site-info.repository";

/** Landing FAQ section: every saved entry (all are public immediately), in admin order. */
export async function buildFaqSection({ db }: { db: Db }): Promise<LandingSectionData["faq"]> {
  const rows = await listFaqs(db);
  return {
    entries: rows.map((row) => ({
      id: row.id,
      question: { fa: row.questionFa, en: row.questionEn },
      answer: { fa: row.answerFa, en: row.answerEn },
    })),
  };
}
