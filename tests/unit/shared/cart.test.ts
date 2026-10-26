import { describe, expect, it } from "vitest";
import {
  CART_MAX_LINES,
  CART_TTL_MS,
  addToLines,
  badgeValue,
  decrementLine,
  incrementLine,
  parseCart,
  removeLine,
  serializeCart,
  totalBottles,
  type CartLine,
  type NewLine,
} from "../../../shared/utils/cart";

const item = (id = "p1", sizeMl = 10, price = 100_000): NewLine => ({
  perfumeId: id,
  slug: `slug-${id}`,
  name: { fa: "عطر", en: "Scent" },
  image: { url: "https://m/a.webp", alt: { fa: "a", en: "a" }, width: 600, height: 800 },
  sizeMl,
  unitPriceToman: price,
});
const line = (id = "p1", sizeMl = 10, quantity = 1): CartLine => ({ ...item(id, sizeMl), quantity });
const NOW = 1_800_000_000_000;

describe("addToLines", () => {
  it("starts a new line at quantity 1 with the observed price", () => {
    const { lines, outcome } = addToLines([], item("p1", 30, 250_000), false);
    expect(outcome).toBe("added");
    expect(lines).toEqual([{ ...item("p1", 30, 250_000), quantity: 1 }]);
  });

  it("keeps a separate line for another size of the same perfume", () => {
    const { lines } = addToLines([line("p1", 10)], item("p1", 30), false);
    expect(lines.map((l) => [l.sizeMl, l.quantity])).toEqual([[10, 1], [30, 1]]);
  });

  it("increments an existing pair by one, without a duplicate, and refreshes the price", () => {
    const { lines, outcome } = addToLines([line("p1", 10, 2)], item("p1", 10, 120_000), false);
    expect(outcome).toBe("incremented");
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ quantity: 3, unitPriceToman: 120_000 });
  });

  it("leaves a line at 5 unchanged and reports the maximum", () => {
    const start = [line("p1", 10, 5)];
    const { lines, outcome } = addToLines(start, item("p1", 10), false);
    expect(outcome).toBe("max");
    expect(lines).toBe(start);
  });

  it("changes nothing for an unavailable perfume, even one already in the cart", () => {
    const start = [line("p1", 10, 2)];
    expect(addToLines([], item(), true)).toEqual({ lines: [], outcome: "unavailable" });
    expect(addToLines(start, item(), true).lines).toBe(start);
  });

  it("refuses a 21st line but still increments an existing one when full", () => {
    const full = Array.from({ length: CART_MAX_LINES }, (_, i) => line(`p${i}`));
    expect(addToLines(full, item("new"), false)).toEqual({ lines: full, outcome: "full" });
    expect(addToLines(full, item("p3"), false).outcome).toBe("incremented");
  });

  it("does not mutate its input", () => {
    const start = [line("p1", 10, 2)];
    const snapshot = JSON.stringify(start);
    addToLines(start, item("p1", 10), false);
    expect(JSON.stringify(start)).toBe(snapshot);
  });
});

describe("quantity controls", () => {
  it("increments up to 5 then reports max; a missing line is reported", () => {
    expect(incrementLine([line("p1", 10, 4)], { perfumeId: "p1", sizeMl: 10 })).toMatchObject({ outcome: "incremented" });
    expect(incrementLine([line("p1", 10, 5)], { perfumeId: "p1", sizeMl: 10 }).outcome).toBe("max");
    expect(incrementLine([], { perfumeId: "p1", sizeMl: 10 }).outcome).toBe("missing");
  });

  it("decrements by exactly one for 2 to 5, and removes the line at 1", () => {
    for (const q of [2, 3, 4, 5]) expect(decrementLine([line("p1", 10, q)], { perfumeId: "p1", sizeMl: 10 })[0]!.quantity).toBe(q - 1);
    expect(decrementLine([line("p1", 10, 1), line("p2", 10, 3)], { perfumeId: "p1", sizeMl: 10 }).map((l) => l.perfumeId)).toEqual(["p2"]);
  });

  it("removes only the named pair", () => {
    expect(removeLine([line("p1", 10), line("p1", 30)], { perfumeId: "p1", sizeMl: 10 }).map((l) => l.sizeMl)).toEqual([30]);
  });
});

describe("totalBottles and the badge", () => {
  it("sums quantities across lines", () => {
    expect(totalBottles([])).toBe(0);
    expect(totalBottles([line("a", 10, 2), line("b", 30, 5), line("c", 10, 1)])).toBe(8);
  });

  it("shows nothing at 0, the number up to 99 and 99+ above (the maximum is 100)", () => {
    expect(badgeValue(0)).toBeNull();
    expect(badgeValue(1)).toEqual({ count: 1, capped: false });
    expect(badgeValue(99)).toEqual({ count: 99, capped: false });
    expect(badgeValue(100)).toEqual({ count: 99, capped: true });
  });
});

describe("parseCart", () => {
  const stored = (lines: unknown[], savedAt = NOW) => JSON.stringify({ v: 1, savedAt, lines });

  it("round-trips a saved cart", () => {
    const lines = [line("p1", 10, 2), line("p2", 30, 5)];
    expect(parseCart(serializeCart(lines, NOW), NOW + 1000)).toEqual({ status: "ok", lines });
  });

  it("is empty when nothing is stored", () => {
    expect(parseCart(null, NOW)).toEqual({ status: "empty" });
  });

  it("expires seven days after the last save, to the millisecond", () => {
    const raw = serializeCart([line()], NOW);
    expect(parseCart(raw, NOW + CART_TTL_MS - 1).status).toBe("ok");
    expect(parseCart(raw, NOW + CART_TTL_MS).status).toBe("expired");
  });

  it("slides the expiry: a later save restarts the seven days", () => {
    const later = NOW + 6 * 24 * 3_600_000;
    expect(parseCart(serializeCart([line()], later), later + 6 * 24 * 3_600_000).status).toBe("ok");
  });

  it.each([
    ["not JSON", "{nope"],
    ["null", "null"],
    ["a number", "7"],
    ["an array", "[]"],
    ["another version", JSON.stringify({ v: 2, savedAt: NOW, lines: [] })],
    ["no savedAt", JSON.stringify({ v: 1, lines: [] })],
    ["lines not an array", JSON.stringify({ v: 1, savedAt: NOW, lines: {} })],
  ])("discards %s as corrupt", (_name, raw) => {
    expect(parseCart(raw, NOW)).toEqual({ status: "corrupt" });
  });

  it("clamps quantities to 1 to 5 and truncates fractions", () => {
    const result = parseCart(stored([{ ...line("a", 10), quantity: 9 }, { ...line("b", 10), quantity: 0 }, { ...line("c", 10), quantity: -3 }, { ...line("d", 10), quantity: 2.9 }]), NOW);
    expect(result.status === "ok" && result.lines.map((l) => l.quantity)).toEqual([5, 1, 1, 2]);
  });

  it("drops invalid lines and keeps the valid ones", () => {
    const bad = [
      null,
      "x",
      { ...line("a"), perfumeId: "" },
      { ...line("b"), name: { fa: "x" } },
      { ...line("c"), sizeMl: 0 },
      { ...line("d"), sizeMl: 1.5 },
      { ...line("e"), unitPriceToman: -1 },
      { ...line("f"), unitPriceToman: "100" },
      { ...line("g"), image: { url: "", alt: { fa: "", en: "" }, width: 1, height: 1 } },
      { ...line("h"), quantity: "2" },
      { ...line("i"), quantity: Number.NaN },
    ];
    const result = parseCart(stored([...bad, line("ok", 10, 3)]), NOW);
    expect(result).toEqual({ status: "ok", lines: [line("ok", 10, 3)] });
  });

  it("keeps the first of a duplicate pair and no more than 20 lines", () => {
    const dup = parseCart(stored([line("a", 10, 2), line("a", 10, 4)]), NOW);
    expect(dup).toEqual({ status: "ok", lines: [line("a", 10, 2)] });
    const many = parseCart(stored(Array.from({ length: 30 }, (_, i) => line(`p${i}`))), NOW);
    expect(many.status === "ok" && many.lines).toHaveLength(CART_MAX_LINES);
  });

  it("does not trust extra fields: only the known shape survives", () => {
    const result = parseCart(stored([{ ...line("a"), evil: "<script>", unitPriceToman: 5 }]), NOW);
    expect(result.status === "ok" && Object.keys(result.lines[0]!).sort()).toEqual(["image", "name", "perfumeId", "quantity", "sizeMl", "slug", "unitPriceToman"]);
  });
});
