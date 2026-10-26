import { describe, expect, it, vi } from "vitest";
import { createFavoriteIntentHandler } from "~/utils/favorite-intent";
import type { SignInIntent } from "~~/shared/utils/sign-in-intent";

const ID = "0190a000-0000-7000-8000-0000000000a1";
const intent = (payload: unknown): SignInIntent => ({ kind: "favorite", payload, returnPath: "/", createdAt: Date.now() });

describe("favorite sign-in intent handler", () => {
  it("saves the favorite once and then refreshes the favorites lookups", async () => {
    const save = vi.fn(async (_perfumeId: string) => undefined);
    const refresh = vi.fn();
    await createFavoriteIntentHandler({ save, refresh })(intent({ perfumeId: ID }));
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith(ID);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("lets a refused save (perfume no longer published) fail so the runner reports the intent as dropped", async () => {
    const save = vi.fn(async () => Promise.reject(new Error("404")));
    const refresh = vi.fn();
    await expect(createFavoriteIntentHandler({ save, refresh })(intent({ perfumeId: ID }))).rejects.toThrow();
    expect(refresh).not.toHaveBeenCalled();
  });

  it.each([null, {}, { perfumeId: 5 }, { perfumeId: "not-a-uuid" }, "text"])("rejects a malformed payload %j without saving", async (payload) => {
    const save = vi.fn(async () => undefined);
    await expect(createFavoriteIntentHandler({ save, refresh: vi.fn() })(intent(payload))).rejects.toThrow();
    expect(save).not.toHaveBeenCalled();
  });
});
