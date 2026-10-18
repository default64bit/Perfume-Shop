import { eq } from "drizzle-orm";
import type { Executor } from "../database/types";
import { users } from "../database/schema";

export async function findStatusByPhone(db: Executor, phoneE164: string) {
  const [row] = await db
    .select({ status: users.status })
    .from(users)
    .where(eq(users.phoneE164, phoneE164))
    .limit(1);
  return row?.status ?? null;
}
