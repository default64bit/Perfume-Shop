// @vitest-environment node
import { describe, expect, it } from "vitest";
import { createGate } from "../../../server/utils/decode-gate";

describe("the decode gate", () => {
  it("never runs more than the limit at once, however many are queued, and runs them all", async () => {
    const gate = createGate(4);
    let active = 0;
    let max = 0;
    const done = await Promise.all(
      Array.from({ length: 20 }, (_, index) =>
        gate.run(async () => {
          active += 1;
          max = Math.max(max, active);
          await new Promise((resolve) => setTimeout(resolve, 5));
          active -= 1;
          return index;
        }),
      ),
    );
    expect(max).toBe(4);
    expect(gate.peak).toBe(4);
    expect(done).toHaveLength(20);
  });

  it("frees its slot when work throws", async () => {
    const gate = createGate(1);
    await expect(gate.run(async () => Promise.reject(new Error("x")))).rejects.toThrow("x");
    expect(await gate.run(async () => "next")).toBe("next");
  });
});
