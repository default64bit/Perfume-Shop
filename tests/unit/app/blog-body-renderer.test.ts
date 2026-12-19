import { readFileSync } from "node:fs";
import { join } from "node:path";
import { mountSuspended } from "@nuxt/test-utils/runtime";
import { describe, expect, it } from "vitest";
import BlogBodyRenderer from "~/components/shop/blog/BlogBodyRenderer.vue";
import type { BlogBodyDoc } from "~~/shared/schemas/blog-body";
import type { PerfumeCard } from "~~/shared/schemas/perfume-card";

const PERFUME_LIVE = "11111111-1111-4111-8111-111111111111";
const PERFUME_ARCHIVED = "22222222-2222-4222-8222-222222222222";
const MEDIA_ID = "33333333-3333-4333-8333-333333333333";

const livePerfume: PerfumeCard = {
  id: PERFUME_LIVE,
  slug: "oud-royal",
  name: { fa: "عود رویال", en: "Oud Royal" },
  image: { url: "/_media/perfumes/oud.webp", width: 800, height: 800, alt: { fa: "عود", en: "Oud" } },
  fromPriceToman: 2_500_000,
  listFromPriceToman: 3_000_000,
  promotionPercentage: 17,
  unavailable: false,
};

describe("BlogBodyRenderer", () => {
  it("contains zero v-html directives in its template (ADR-0035)", () => {
    const source = readFileSync(
      join(__dirname, "../../../app/components/shop/blog/BlogBodyRenderer.vue"),
      "utf8",
    );
    const template = source.slice(source.indexOf("<template>"));
    expect(template).not.toContain("v-html");
  });

  it("groups adjacent identical links into a single <a>, degrades archived perfume links to plain text, and omits archived perfume cards", async () => {
    const body: BlogBodyDoc = {
      type: "doc",
      content: [
        { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Winter Scents" }] },
        {
          type: "paragraph",
          content: [
            { type: "text", text: "Try " },
            { type: "text", text: "Oud ", marks: [{ type: "link", attrs: { kind: "perfume", perfumeId: PERFUME_LIVE } }] },
            {
              type: "text",
              text: "Royal",
              marks: [{ type: "bold" }, { type: "link", attrs: { kind: "perfume", perfumeId: PERFUME_LIVE } }],
            },
            { type: "text", text: " or " },
            {
              type: "text",
              text: "Archived Scent",
              marks: [{ type: "link", attrs: { kind: "perfume", perfumeId: PERFUME_ARCHIVED } }],
            },
            { type: "text", text: " and " },
            { type: "text", text: "External", marks: [{ type: "link", attrs: { kind: "external", href: "https://example.com" } }] },
          ],
        },
        { type: "articleImage", attrs: { mediaObjectId: MEDIA_ID, alt: "Bottle photo", caption: "Warm amber bottle" } },
        { type: "perfumeCard", attrs: { perfumeId: PERFUME_ARCHIVED } },
        { type: "perfumeCard", attrs: { perfumeId: PERFUME_LIVE } },
      ],
    };

    const wrapper = await mountSuspended(BlogBodyRenderer, {
      props: {
        body,
        media: { [MEDIA_ID]: { url: "/_media/blog/pic.webp", width: 1200, height: 800 } },
        perfumes: { [PERFUME_LIVE]: livePerfume },
        locale: "en",
      },
    });

    // Single grouped <a> wrapping both "Oud " and "<strong>Royal</strong>"
    const links = wrapper.findAll("p a");
    expect(links).toHaveLength(2);
    expect(links[0]!.attributes("href")).toBe("/en/perfume/oud-royal");
    expect(links[0]!.html()).toContain("Oud <strong>Royal</strong>");

    // External link carries rel="noopener noreferrer"
    expect(links[1]!.attributes("href")).toBe("https://example.com");
    expect(links[1]!.attributes("rel")).toBe("noopener noreferrer");

    // Archived perfume link degrades to plain text with no <a>
    expect(wrapper.find("p").text()).toContain("Archived Scent");
    expect(wrapper.html()).not.toContain(PERFUME_ARCHIVED);

    // Inline image renders <figure> + <img loading="lazy"> + <figcaption>
    expect(wrapper.find("figure img").attributes("loading")).toBe("lazy");
    expect(wrapper.find("figure figcaption").text()).toBe("Warm amber bottle");

    // Live perfumeCard renders, archived perfumeCard is silently omitted
    const cards = wrapper.findAll("[data-slot='blog-perfume-card']");
    expect(cards).toHaveLength(1);
    expect(cards[0]!.find("[data-slot='blog-perfume-cta']").attributes("href")).toBe("/perfume/oud-royal");
  });
});
