// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { AddressResponse } from "~~/shared/schemas/address";
import { applyCreated, applyDefault, applyRemoved, applyUpdated, sortAddresses } from "~~/shared/utils/addresses";

const address = (id: string, createdAt: string, isDefault = false, overrides: Partial<AddressResponse> = {}): AddressResponse => ({
  id,
  label: null,
  province: "tehran",
  city: "Tehran",
  postalCode: "1234567890",
  addressText: "Street",
  recipientPhone: "+989121112233",
  isDefault,
  createdAt,
  ...overrides,
});
const A = address("a", "2026-01-01T00:00:00.000Z");
const B = address("b", "2026-02-01T00:00:00.000Z", true);
const C = address("c", "2026-03-01T00:00:00.000Z");
const ids = (list: AddressResponse[]) => list.map((item) => item.id);

describe("sortAddresses", () => {
  it("puts the default first and then the newest first, breaking ties by id", () => {
    expect(ids(sortAddresses([A, C, B]))).toEqual(["b", "c", "a"]);
    const t1 = address("x", "2026-04-01T00:00:00.000Z");
    const t2 = address("y", "2026-04-01T00:00:00.000Z");
    expect(ids(sortAddresses([t1, t2]))).toEqual(["y", "x"]);
  });

  it("does not change the list it is given", () => {
    const list = [A, B, C];
    sortAddresses(list);
    expect(ids(list)).toEqual(["a", "b", "c"]);
  });
});

describe("applyDefault", () => {
  it("makes exactly one address the default and moves it first", () => {
    const next = applyDefault([B, C, A], "a");
    expect(next.filter((item) => item.isDefault).map((item) => item.id)).toEqual(["a"]);
    expect(ids(next)).toEqual(["a", "c", "b"]);
  });

  it("leaves the list alone for an id that is not in it", () => {
    expect(ids(applyDefault([B, C], "zzz"))).toEqual(["b", "c"]);
    expect(applyDefault([B, C], "zzz").find((item) => item.isDefault)?.id).toBe("b");
  });
});

describe("applyCreated", () => {
  it("adds an address in its place; the first one arrives as the default", () => {
    const first = address("n", "2026-05-01T00:00:00.000Z", true);
    expect(applyCreated([], first)).toEqual([first]);
    expect(ids(applyCreated([B, A], C))).toEqual(["b", "c", "a"]);
  });

  it("keeps a single default even if the created address claims it", () => {
    const next = applyCreated([B, A], address("n", "2026-05-01T00:00:00.000Z", true));
    expect(next.filter((item) => item.isDefault)).toHaveLength(1);
    expect(next[0]!.id).toBe("n");
  });
});

describe("applyUpdated and applyRemoved", () => {
  it("replaces an address in place", () => {
    const next = applyUpdated([B, C, A], { ...C, city: "Karaj" });
    expect(next.find((item) => item.id === "c")!.city).toBe("Karaj");
    expect(ids(next)).toEqual(["b", "c", "a"]);
  });

  it("removes an address and promotes nothing", () => {
    const next = applyRemoved([B, C, A], "b");
    expect(ids(next)).toEqual(["c", "a"]);
    expect(next.some((item) => item.isDefault)).toBe(false);
  });
});
