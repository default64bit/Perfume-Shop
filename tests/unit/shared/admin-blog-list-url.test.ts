// @vitest-environment node
import { describe, expect, it } from "vitest";
import { ADMIN_NAV } from "~~/shared/constants/admin-nav";
import {
  buildAdminBlogArticlesUrlQuery,
  buildAdminBlogCategoriesUrlQuery,
  parseAdminBlogArticlesUrl,
  parseAdminBlogCategoriesUrl,
  parseAdminBlogTab,
} from "~~/shared/utils/admin-blog-list-url";

const UUID = "0b9f6a1e-3c1d-4b8e-9f0a-1a2b3c4d5e6f";

describe("admin blog nav entry", () => {
  it("registers Blog in Merchandising at order 3 behind manage-blog", () => {
    const blog = ADMIN_NAV.find((item) => item.key === "blog");
    expect(blog).toMatchObject({ group: "merchandising", order: 3, permission: "manage-blog", routeName: "admin-blog", path: "/admin/blog" });
    expect(blog?.countKey).toBeUndefined();
    expect(ADMIN_NAV.find((item) => item.key === "shop-content")?.order).toBe(2);
  });
});

describe("parseAdminBlogTab", () => {
  it("defaults to articles and accepts categories", () => {
    expect(parseAdminBlogTab({})).toBe("articles");
    expect(parseAdminBlogTab({ tab: "nope" })).toBe("articles");
    expect(parseAdminBlogTab({ tab: "categories" })).toBe("categories");
    expect(parseAdminBlogTab({ tab: ["categories", "articles"] })).toBe("categories");
  });
});

describe("articles URL state", () => {
  it("parses defaults", () => {
    expect(parseAdminBlogArticlesUrl({})).toEqual({ status: "all", page: 1 });
  });

  it("keeps valid values and drops invalid ones", () => {
    expect(parseAdminBlogArticlesUrl({ q: "  rose ", category: UUID, status: "fa_published", page: "3" })).toEqual({ q: "rose", category: UUID, status: "fa_published", page: 3 });
    expect(parseAdminBlogArticlesUrl({ category: "not-a-uuid", status: "bogus", page: "0" })).toEqual({ status: "all", page: 1 });
    expect(parseAdminBlogArticlesUrl({ page: "2.5" }).page).toBe(1);
  });

  it("builds only non-default parts and never writes the view toggle", () => {
    expect(buildAdminBlogArticlesUrlQuery({ status: "all", page: 1 })).toEqual({});
    expect(buildAdminBlogArticlesUrlQuery({ q: "rose", category: UUID, status: "draft", page: 2 })).toEqual({ q: "rose", category: UUID, status: "draft", page: "2" });
  });
});

describe("categories URL state", () => {
  it("parses and builds with the tab preserved", () => {
    expect(parseAdminBlogCategoriesUrl({ tab: "categories", q: " guides ", page: "2" })).toEqual({ q: "guides", page: 2 });
    expect(buildAdminBlogCategoriesUrlQuery({ page: 1 })).toEqual({ tab: "categories" });
    expect(buildAdminBlogCategoriesUrlQuery({ q: "guides", page: 3 })).toEqual({ tab: "categories", q: "guides", page: "3" });
  });
});
