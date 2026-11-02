// @vitest-environment node
import { afterEach, expect, it } from "vitest";
import { getAccount, updateAccountNames } from "../../server/services/account.service";
import { hashSessionToken } from "../../server/services/auth.service";
import { resolveSession, toSessionPayload } from "../../server/services/session.service";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

// Real-PostgreSQL contract for the account read and save (profile spec "Edit profile identity").
dbSuite("account", () => {
  const fx = useCatalogFixtures();
  // The shared fixtures delete users before each test; this suite's sessions must go first.
  afterEach(() => fx.q("DELETE FROM auth_sessions"));
  const phoneOf = async (userId: string) => (await fx.q("SELECT phone_e164 FROM users WHERE id = $1", [userId]))[0].phone_e164 as string;
  async function sessionFor(userId: string) {
    const token = `token-${userId}`;
    await fx.q(
      `INSERT INTO auth_sessions (user_id, token_hash, idle_expires_at, absolute_expires_at)
       VALUES ($1, $2, now() + interval '1 day', now() + interval '2 days')`,
      [userId, hashSessionToken(token)],
    );
    return hashSessionToken(token);
  }

  it("reads the canonical phone and unset names as null", async () => {
    const userId = await fx.user();
    expect(await getAccount({ db: fx.db, userId })).toEqual({ givenName: null, familyName: null, phone: await phoneOf(userId) });
  });

  it("saves both names, and a fresh read and the session payload show them at once", async () => {
    const userId = await fx.user();
    const tokenHash = await sessionFor(userId);
    const saved = await updateAccountNames({ db: fx.db, userId, givenName: "Sara", familyName: "Ahmadi" });
    expect(saved).toEqual({ givenName: "Sara", familyName: "Ahmadi", phone: await phoneOf(userId) });
    expect(await getAccount({ db: fx.db, userId })).toEqual(saved);
    const row = (await fx.q("SELECT given_name, family_name FROM users WHERE id = $1", [userId]))[0];
    expect(row).toEqual({ given_name: "Sara", family_name: "Ahmadi" });
    const payload = toSessionPayload(await resolveSession(tokenHash, { db: fx.db, now: () => new Date() }));
    expect(payload).toMatchObject({ loggedIn: true, user: { givenName: "Sara", familyName: "Ahmadi" } });
  });

  it("replaces earlier names and bumps updated_at, leaving the phone, status and verification alone", async () => {
    const userId = await fx.user();
    const before = (await fx.q("SELECT phone_e164, phone_verified_at, status, updated_at FROM users WHERE id = $1", [userId]))[0];
    await updateAccountNames({ db: fx.db, userId, givenName: "Sara", familyName: "Ahmadi" });
    await updateAccountNames({ db: fx.db, userId, givenName: "سارا", familyName: "احمدی" });
    const after = (await fx.q("SELECT given_name, family_name, phone_e164, phone_verified_at, status, updated_at FROM users WHERE id = $1", [userId]))[0];
    expect(after).toMatchObject({ given_name: "سارا", family_name: "احمدی", phone_e164: before.phone_e164, phone_verified_at: before.phone_verified_at, status: before.status });
    expect(after.updated_at.getTime()).toBeGreaterThanOrEqual(before.updated_at.getTime());
  });

  it("never lets one user read or change another's names", async () => {
    const [alice, bob] = [await fx.user(), await fx.user()];
    await updateAccountNames({ db: fx.db, userId: alice, givenName: "Alice", familyName: "A" });
    await updateAccountNames({ db: fx.db, userId: bob, givenName: "Bob", familyName: "B" });
    expect(await getAccount({ db: fx.db, userId: alice })).toMatchObject({ givenName: "Alice", familyName: "A", phone: await phoneOf(alice) });
    expect(await getAccount({ db: fx.db, userId: bob })).toMatchObject({ givenName: "Bob", familyName: "B", phone: await phoneOf(bob) });
    await updateAccountNames({ db: fx.db, userId: alice, givenName: "Alicia", familyName: "AA" });
    expect(await getAccount({ db: fx.db, userId: bob })).toMatchObject({ givenName: "Bob", familyName: "B" });
  });

  it("answers 401 for an account that no longer exists", async () => {
    await expect(getAccount({ db: fx.db, userId: "00000000-0000-7000-8000-000000000000" })).rejects.toMatchObject({ statusCode: 401, data: { code: "unauthenticated" } });
    await expect(updateAccountNames({ db: fx.db, userId: "00000000-0000-7000-8000-000000000000", givenName: "A", familyName: "B" })).rejects.toMatchObject({ statusCode: 401 });
  });
});
