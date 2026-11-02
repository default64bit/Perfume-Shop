// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { landingFeedSchema } from "../../../shared/schemas/landing";
import { getLandingFeed, type LandingSectionBuilders } from "../../../server/services/landing-feed.service";

const ok = (): LandingSectionBuilders => ({
  hero: async () => ({ slides: [] }),
  offers: async () => ({ ticker: [], banners: [] }),
  popular: async () => ({ items: [] }),
  notes: async () => ({ fa: [], en: [] }),
  faq: async () => ({ entries: [] }),
});

describe("getLandingFeed", () => {
  it("returns every section as ok and matches the published schema", async () => {
    const feed = await getLandingFeed({ builders: ok(), log: vi.fn() });
    expect(landingFeedSchema.parse(feed)).toEqual({
      hero: { status: "ok", data: { slides: [] } },
      offers: { status: "ok", data: { ticker: [], banners: [] } },
      popular: { status: "ok", data: { items: [] } },
      notes: { status: "ok", data: { fa: [], en: [] } },
      faq: { status: "ok", data: { entries: [] } },
    });
  });

  it("flags a rejecting section as failed and keeps the others intact", async () => {
    const log = vi.fn();
    const builders = { ...ok(), notes: async () => Promise.reject(new Error("notes query exploded")) };
    const feed = await getLandingFeed({ builders, log });
    expect(feed.notes).toEqual({ status: "failed" });
    expect(feed.hero.status).toBe("ok");
    expect(feed.popular.status).toBe("ok");
    expect(feed.faq.status).toBe("ok");
    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith("landing section failed", expect.objectContaining({ section: "notes", error: "notes query exploded" }));
  });

  it("treats a builder that throws synchronously like a rejection", async () => {
    const builders = {
      ...ok(),
      faq: (() => {
        throw new Error("boom");
      }) as LandingSectionBuilders["faq"],
    };
    const feed = await getLandingFeed({ builders, log: vi.fn() });
    expect(feed.faq).toEqual({ status: "failed" });
    expect(feed.hero.status).toBe("ok");
  });

  it("never leaks the error detail into the response", async () => {
    const builders = { ...ok(), hero: async () => Promise.reject(new Error("secret connection string")) };
    const feed = await getLandingFeed({ builders, log: vi.fn() });
    expect(JSON.stringify(feed)).not.toContain("secret");
  });
});
