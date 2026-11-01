// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest";
import { ADDRESS_LIMIT, type AddressInput } from "../../shared/schemas/address";
import { createAddress, deleteAddress, listAddresses, setDefaultAddress, updateAddress } from "../../server/services/addresses.service";
import { createAddressFactory } from "../fixtures/address-factory";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

// Real-PostgreSQL contract for saved addresses (profile spec "Manage saved addresses").
dbSuite("saved addresses", () => {
  const fx = useCatalogFixtures();
  const factory = () => createAddressFactory(fx.q);
  // Orders are removed by the shared fixtures before users; this suite's orders go with them.
  afterEach(async () => {
    for (const table of ["order_state_history", "order_items", "orders"]) {
      await fx.q(`ALTER TABLE ${table} DISABLE TRIGGER ALL`);
      await fx.q(`DELETE FROM ${table}`);
      await fx.q(`ALTER TABLE ${table} ENABLE TRIGGER ALL`);
    }
    await fx.q("DELETE FROM addresses");
  });

  const input = (n: number, overrides: Partial<AddressInput> = {}): AddressInput => ({
    label: null,
    province: "tehran",
    city: "Tehran",
    postalCode: String(1_000_000_000 + n),
    addressText: `Street ${n}`,
    recipientPhone: "+989121112233",
    ...overrides,
  });
  const create = (userId: string, n: number, overrides: Partial<AddressInput> = {}) => createAddress({ db: fx.db, userId, input: input(n, overrides) });
  const list = async (userId: string) => (await listAddresses({ db: fx.db, userId })).items;
  const defaults = async (userId: string) => (await fx.q("SELECT id FROM addresses WHERE user_id = $1 AND is_default", [userId])).map((row) => row.id as string);
  const failure = (promise: Promise<unknown>) => promise.then(() => null, (error: { statusCode: number; data: { code: string } }) => error);

  describe("database", () => {
    it("rejects a recipient phone that is not a canonical Iranian mobile", async () => {
      const f = factory();
      const userId = await f.user();
      for (const recipientPhone of ["02112345678", "09121112233", "+982112345678", "+98912111223", "+9891211122334", "+989abcdefghi"]) {
        await expect(f.address({ userId, recipientPhone }), recipientPhone).rejects.toThrow(/addresses_recipient_phone_format/);
      }
      await expect(f.address({ userId, recipientPhone: "+989121112233" })).resolves.toBeDefined();
    });

    it("allows at most one default per user, in the database too", async () => {
      const f = factory();
      const userId = await f.user();
      await f.address({ userId, isDefault: true });
      await expect(f.address({ userId, isDefault: true })).rejects.toThrow(/addresses_one_default_per_user_unique/);
      const other = await f.user();
      await expect(f.address({ userId: other, isDefault: true })).resolves.toBeDefined();
    });
  });

  describe("create", () => {
    it("makes the first address the default and later ones not", async () => {
      const userId = await fx.user();
      const first = await create(userId, 1);
      const second = await create(userId, 2);
      expect(first.isDefault).toBe(true);
      expect(second.isDefault).toBe(false);
      expect(await defaults(userId)).toEqual([first.id]);
    });

    it("stores the cleaned values and returns them with an ISO timestamp", async () => {
      const userId = await fx.user();
      const created = await create(userId, 1, { label: "Home", province: "tehran", city: "ونک", addressText: "خیابان ولیعصر\nپلاک ۱۲" });
      expect(created).toMatchObject({ label: "Home", province: "tehran", city: "ونک", postalCode: "1000000001", addressText: "خیابان ولیعصر\nپلاک ۱۲", recipientPhone: "+989121112233", isDefault: true });
      expect(new Date(created.createdAt).toISOString()).toBe(created.createdAt);
    });

    it("refuses the eleventh address with a clear code and stores nothing more", async () => {
      const userId = await fx.user();
      for (let n = 1; n <= ADDRESS_LIMIT; n += 1) await create(userId, n);
      const error = await failure(create(userId, 11));
      expect(error).toMatchObject({ statusCode: 409, data: { code: "address_limit_reached" } });
      expect(await list(userId)).toHaveLength(ADDRESS_LIMIT);
    });

    it("keeps a user's cap separate from everyone else's, and frees a place when an address is deleted", async () => {
      const [a, b] = [await fx.user(), await fx.user()];
      for (let n = 1; n <= ADDRESS_LIMIT; n += 1) await create(a, n);
      await expect(create(b, 1)).resolves.toBeDefined();
      const some = (await list(a))[3]!;
      await deleteAddress({ db: fx.db, userId: a, id: some.id });
      await expect(create(a, 99)).resolves.toBeDefined();
    });

    it("holds the cap under concurrent creates: from nine, two parallel creates add exactly one", async () => {
      const userId = await fx.user();
      for (let n = 1; n < ADDRESS_LIMIT; n += 1) await create(userId, n);
      const results = await Promise.all([failure(create(userId, 100)), failure(create(userId, 101))]);
      expect(results.filter((result) => result === null)).toHaveLength(1);
      expect(results.find((result) => result !== null)).toMatchObject({ statusCode: 409, data: { code: "address_limit_reached" } });
      expect(await list(userId)).toHaveLength(ADDRESS_LIMIT);
    });

    it("holds the cap under a burst of twenty concurrent creates from empty, with exactly one default", async () => {
      const userId = await fx.user();
      const results = await Promise.all(Array.from({ length: 20 }, (_, index) => failure(create(userId, index + 1))));
      expect(results.filter((result) => result === null)).toHaveLength(ADDRESS_LIMIT);
      expect(results.filter((result) => result !== null).every((result) => result!.data.code === "address_limit_reached")).toBe(true);
      expect(await list(userId)).toHaveLength(ADDRESS_LIMIT);
      expect(await defaults(userId)).toHaveLength(1);
    });
  });

  describe("list", () => {
    it("puts the default first and then the newest first, for the user's own addresses only", async () => {
      const f = factory();
      const userId = await f.user();
      const stranger = await f.user();
      const old = await f.address({ userId, label: "old", createdAt: new Date("2026-01-01T00:00:00Z") });
      const defaultOne = await f.address({ userId, label: "default", isDefault: true, createdAt: new Date("2026-01-02T00:00:00Z") });
      const newest = await f.address({ userId, label: "newest", createdAt: new Date("2026-03-01T00:00:00Z") });
      const middle = await f.address({ userId, label: "middle", createdAt: new Date("2026-02-01T00:00:00Z") });
      await f.address({ userId: stranger, label: "not mine", isDefault: true });
      expect((await list(userId)).map((item) => item.id)).toEqual([defaultOne.id, newest.id, middle.id, old.id]);
    });

    it("is empty for a user with no addresses", async () => {
      expect(await list(await fx.user())).toEqual([]);
    });
  });

  describe("update", () => {
    it("changes only the given fields and keeps the default flag", async () => {
      const userId = await fx.user();
      const created = await create(userId, 1, { label: "Home" });
      const updated = await updateAddress({ db: fx.db, userId, id: created.id, input: { city: "Karaj", label: null } });
      expect(updated).toMatchObject({ ...created, city: "Karaj", label: null, isDefault: true });
      expect((await list(userId))[0]).toMatchObject({ city: "Karaj", postalCode: created.postalCode });
    });

    it("answers 404 for another user's address and changes nothing", async () => {
      const [owner, stranger] = [await fx.user(), await fx.user()];
      const created = await create(owner, 1);
      expect(await failure(updateAddress({ db: fx.db, userId: stranger, id: created.id, input: { city: "Hacked" } }))).toMatchObject({ statusCode: 404, data: { code: "address_not_found" } });
      expect((await list(owner))[0]!.city).toBe("Tehran");
    });

    it("answers 404 for an address that does not exist", async () => {
      expect(await failure(updateAddress({ db: fx.db, userId: await fx.user(), id: "00000000-0000-7000-8000-000000000000", input: { city: "X" } }))).toMatchObject({ statusCode: 404 });
    });
  });

  describe("default", () => {
    it("swaps the default in one step: the old one is cleared, the new one set", async () => {
      const userId = await fx.user();
      const first = await create(userId, 1);
      const second = await create(userId, 2);
      const result = await setDefaultAddress({ db: fx.db, userId, id: second.id });
      expect(result).toMatchObject({ id: second.id, isDefault: true });
      expect(await defaults(userId)).toEqual([second.id]);
      expect((await list(userId)).map((item) => item.id)).toEqual([second.id, first.id]);
    });

    it("is idempotent for the current default", async () => {
      const userId = await fx.user();
      const first = await create(userId, 1);
      await setDefaultAddress({ db: fx.db, userId, id: first.id });
      await setDefaultAddress({ db: fx.db, userId, id: first.id });
      expect(await defaults(userId)).toEqual([first.id]);
    });

    it("never leaves two defaults or none under concurrent swaps", async () => {
      const userId = await fx.user();
      const created = [];
      for (let n = 1; n <= 5; n += 1) created.push(await create(userId, n));
      for (let round = 0; round < 5; round += 1) {
        await Promise.all(created.map((address) => setDefaultAddress({ db: fx.db, userId, id: address.id })));
        expect(await defaults(userId)).toHaveLength(1);
      }
    });

    it("answers 404 for another user's address, leaving the caller's default alone", async () => {
      const [owner, stranger] = [await fx.user(), await fx.user()];
      const mine = await create(stranger, 1);
      const theirs = await create(owner, 1);
      expect(await failure(setDefaultAddress({ db: fx.db, userId: stranger, id: theirs.id }))).toMatchObject({ statusCode: 404 });
      expect(await defaults(stranger)).toEqual([mine.id]);
      expect(await defaults(owner)).toEqual([theirs.id]);
    });
  });

  describe("delete", () => {
    it("removes the row, and deleting the default leaves no default and promotes nothing", async () => {
      const userId = await fx.user();
      const first = await create(userId, 1);
      const second = await create(userId, 2);
      await deleteAddress({ db: fx.db, userId, id: first.id });
      expect((await list(userId)).map((item) => item.id)).toEqual([second.id]);
      expect(await defaults(userId)).toEqual([]);
      expect(await fx.q("SELECT 1 FROM addresses WHERE id = $1", [first.id])).toEqual([]);
    });

    it("deleting a non-default address keeps the default", async () => {
      const userId = await fx.user();
      const first = await create(userId, 1);
      const second = await create(userId, 2);
      await deleteAddress({ db: fx.db, userId, id: second.id });
      expect(await defaults(userId)).toEqual([first.id]);
    });

    it("after the default is gone, a new address does not become the default by itself, but the first-ever one does", async () => {
      const userId = await fx.user();
      const first = await create(userId, 1);
      const second = await create(userId, 2);
      await deleteAddress({ db: fx.db, userId, id: first.id });
      const third = await create(userId, 3);
      expect(third.isDefault).toBe(false);
      expect(await defaults(userId)).toEqual([]);
      await deleteAddress({ db: fx.db, userId, id: second.id });
      await deleteAddress({ db: fx.db, userId, id: third.id });
      expect((await create(userId, 4)).isDefault).toBe(true);
    });

    it("answers 404 for another user's address and deletes nothing", async () => {
      const [owner, stranger] = [await fx.user(), await fx.user()];
      const created = await create(owner, 1);
      expect(await failure(deleteAddress({ db: fx.db, userId: stranger, id: created.id }))).toMatchObject({ statusCode: 404, data: { code: "address_not_found" } });
      expect(await list(owner)).toHaveLength(1);
      expect(await failure(deleteAddress({ db: fx.db, userId: owner, id: "00000000-0000-7000-8000-000000000000" }))).toMatchObject({ statusCode: 404 });
    });
  });

  describe("orders keep their own snapshot", () => {
    const snapshot = async (orderId: string) =>
      (await fx.q("SELECT delivery_province, delivery_city, delivery_postal_code, delivery_address_text, recipient_phone FROM orders WHERE id = $1", [orderId]))[0];

    it("is unchanged after the saved address is edited, and after it is deleted", async () => {
      const f = factory();
      const userId = await f.user();
      const saved = await f.address({ userId, city: "Tehran", addressText: "Original street", recipientPhone: "+989121112233" });
      const orderId = await f.orderFrom(saved);
      const before = await snapshot(orderId);
      expect(before).toEqual({ delivery_province: "tehran", delivery_city: "Tehran", delivery_postal_code: saved.postalCode, delivery_address_text: "Original street", recipient_phone: "+989121112233" });

      await updateAddress({ db: fx.db, userId, id: saved.id, input: { city: "Karaj", addressText: "New street", recipientPhone: "+989129998877", postalCode: "9999999999" } });
      expect(await snapshot(orderId)).toEqual(before);

      await deleteAddress({ db: fx.db, userId, id: saved.id });
      expect(await snapshot(orderId)).toEqual(before);
      expect(await fx.q("SELECT 1 FROM orders WHERE id = $1", [orderId])).toHaveLength(1);
    });
  });
});
