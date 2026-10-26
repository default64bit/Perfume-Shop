// @vitest-environment node
import { describe, expect, it } from "vitest";
import { categoryMatchFor } from "~~/shared/utils/catalog-categories";

describe("categoryMatchFor", () => {
  it("matches a category when the query is a prefix of one of its names, in both languages", () => {
    expect(categoryMatchFor("women")).toEqual({ genders: ["women", "both"], temperatures: [] });
    expect(categoryMatchFor("زنان")).toEqual({ genders: ["women", "both"], temperatures: [] });
    expect(categoryMatchFor("cold")).toEqual({ genders: [], temperatures: ["cold"] });
    expect(categoryMatchFor("سرد")).toEqual({ genders: [], temperatures: ["cold"] });
    expect(categoryMatchFor("warm")).toEqual({ genders: [], temperatures: ["warm"] });
  });

  it("never matches men as a prefix of women", () => {
    expect(categoryMatchFor("men")).toEqual({ genders: ["men", "both"], temperatures: [] });
  });

  it("combines every category the query is a prefix of", () => {
    const match = categoryMatchFor("w");
    expect([...match.genders].sort()).toEqual(["both", "women"]);
    expect(match.temperatures).toEqual(["warm"]);
  });

  it("matches nothing for text that is not a category prefix", () => {
    expect(categoryMatchFor("oud")).toEqual({ genders: [], temperatures: [] });
    expect(categoryMatchFor("")).toEqual({ genders: [], temperatures: [] });
  });
});
