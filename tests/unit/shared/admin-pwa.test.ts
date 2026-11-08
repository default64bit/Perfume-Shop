// @vitest-environment node
import { describe, expect, it } from "vitest";
import { adminPwaPaths, badgeAction, buildAdminManifest, decideInstallState, isIosDevice } from "../../../shared/utils/admin-pwa";

describe("per-locale addresses", () => {
  it("names each locale's manifest, worker and scope without a trailing slash", () => {
    expect(adminPwaPaths("fa")).toEqual({ scope: "/admin", manifest: "/admin/manifest.webmanifest", worker: "/admin/sw.js" });
    expect(adminPwaPaths("en")).toEqual({ scope: "/en/admin", manifest: "/en/admin/manifest.webmanifest", worker: "/en/admin/sw.js" });
  });
});

describe("manifest", () => {
  it("is Persian and RTL under /admin", () => {
    expect(buildAdminManifest("fa")).toMatchObject({
      id: "/admin",
      scope: "/admin",
      start_url: "/admin",
      name: "مدیریت پیدا",
      short_name: "پیدا",
      lang: "fa",
      dir: "rtl",
      display: "standalone",
      background_color: "#F6F0E9",
      theme_color: "#F6F0E9",
    });
  });

  it("is English and LTR under /en/admin", () => {
    expect(buildAdminManifest("en")).toMatchObject({ id: "/en/admin", scope: "/en/admin", start_url: "/en/admin", name: "Peyda Admin", short_name: "Peyda", lang: "en", dir: "ltr" });
  });

  it("uses the public icon set: 192 and 512 any, 512 maskable", () => {
    expect(buildAdminManifest("en").icons).toEqual([
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ]);
  });
});

describe("install state", () => {
  const base = { standalone: false, ios: false, installSupported: true, promptAvailable: false };
  it.each([
    ["the prompt fired", { promptAvailable: true }, "prompt"],
    ["no prompt yet in an installable browser", {}, "hint"],
    ["running as the installed app", { standalone: true, promptAvailable: true }, "installed"],
    ["iOS", { ios: true, promptAvailable: true }, "hidden"],
    ["a browser that cannot install", { installSupported: false }, "hidden"],
  ])("%s", (_name, over, expected) => {
    expect(decideInstallState({ ...base, ...over })).toBe(expected);
  });
});

describe("app badge", () => {
  it("sets the unread count and clears at zero or garbage", () => {
    expect(badgeAction(3)).toEqual({ kind: "set", count: 3 });
    expect(badgeAction(0)).toEqual({ kind: "clear" });
    expect(badgeAction(-2)).toEqual({ kind: "clear" });
    expect(badgeAction(Number.NaN)).toEqual({ kind: "clear" });
  });
});

describe("iOS detection", () => {
  it("covers iPhone and iPadOS posing as a Mac, not desktop Chrome", () => {
    expect(isIosDevice({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)" })).toBe(true);
    expect(isIosDevice({ userAgent: "Mozilla/5.0 (Macintosh)", platform: "MacIntel", maxTouchPoints: 5 })).toBe(true);
    expect(isIosDevice({ userAgent: "Mozilla/5.0 (X11; Linux x86_64) Chrome/130", platform: "Linux x86_64", maxTouchPoints: 0 })).toBe(false);
    expect(isIosDevice({ userAgent: "Mozilla/5.0 (Macintosh)", platform: "MacIntel", maxTouchPoints: 0 })).toBe(false);
  });
});
