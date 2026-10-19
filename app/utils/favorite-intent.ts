import { z } from "zod";
import type { SignInIntent } from "~~/shared/utils/sign-in-intent";

const payloadSchema = z.object({ perfumeId: z.string().uuid() });

export interface FavoriteIntentDeps {
  /** PUTs the favorite; rejects when the server refuses (for example the perfume is no longer published). */
  save: (perfumeId: string) => Promise<unknown>;
  /** Refreshes every favorites lookup so hearts reflect the saved favorite. */
  refresh: () => unknown;
}

/**
 * The sign-in intent handler for a guest's favorite: saves it once after sign-in. A malformed
 * payload or a refused save throws, so the intent runner reports it as dropped (and explains it)
 * instead of pretending the favorite exists.
 */
export function createFavoriteIntentHandler({ save, refresh }: FavoriteIntentDeps) {
  return async (intent: SignInIntent) => {
    const { perfumeId } = payloadSchema.parse(intent.payload);
    await save(perfumeId);
    await refresh();
  };
}
