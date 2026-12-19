// @vitest-environment node
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { createApp, createRouter, defineEventHandler as h3DefineEventHandler, setResponseHeader, setResponseStatus, toNodeListener } from "h3";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import apiErrorHandler from "../../server/error-handler";
import type { ResolvedSession } from "../../server/services/session.service";
import type { PermissionKey } from "../../shared/constants/permissions";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";
import { MemoryStorage } from "./support/memory-storage";

let activeSession: ResolvedSession | null = null;
let activeDb: ReturnType<typeof useCatalogFixtures>["db"];
let activeStorage: MemoryStorage;

vi.mock("../../server/utils/auth-session", () => ({
  resolveAuthSession: async () => activeSession,
}));
vi.mock("../../server/utils/db", () => ({
  useDb: () => activeDb,
}));
vi.mock("../../server/utils/object-storage", () => ({
  useObjectStorage: () => activeStorage,
}));

// Nitro auto-imports used directly by server/api/v1/admin/media*.ts
vi.stubGlobal("defineEventHandler", h3DefineEventHandler);
vi.stubGlobal("setResponseStatus", setResponseStatus);
vi.stubGlobal("setResponseHeader", setResponseHeader);
vi.stubGlobal("useDb", () => activeDb);

const mediaPostHandler = (await import("../../server/api/v1/admin/media.post")).default;
const mediaFileGetHandler = (await import("../../server/api/v1/admin/media/[id]/file.get")).default;

const jpeg = (width = 2400, height = 1200) => sharp({ create: { width, height, channels: 3, background: "royalblue" } }).jpeg().toBuffer();

dbSuite("admin blog media routes (upload & preview permissions + 1600 px cap)", () => {
  const fx = useCatalogFixtures();
  let userId: string;

  const adminSession = (permissions: PermissionKey[]): ResolvedSession => ({
    sessionId: "sess-1",
    userId,
    isAdmin: true,
    isSuper: false,
    permissions,
    givenName: "Sara",
    familyName: "Ahmadi",
  });

  let baseUrl: string;
  let server: ReturnType<typeof createServer>;

  beforeAll(async () => {
    const app = createApp({ onError: async (error, event) => void (await apiErrorHandler(error, event)) });
    const router = createRouter();
    router.post("/api/v1/admin/media", mediaPostHandler);
    router.get("/api/v1/admin/media/:id/file", mediaFileGetHandler);
    app.use(router);
    server = createServer(toNodeListener(app));
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server?.close(() => resolve()));
  });

  beforeEach(async () => {
    activeDb = fx.db;
    activeStorage = new MemoryStorage();
    userId = await fx.user();
    activeSession = null;
  });

  it("requires manage-blog on POST /api/v1/admin/media?purpose=blog and caps uploaded blog images at 1600 px", async () => {
    const bytes = new Uint8Array(await jpeg(2400, 1200));

    // Guest -> 401
    activeSession = null;
    const guestRes = await fetch(`${baseUrl}/api/v1/admin/media?purpose=blog`, { method: "POST", body: bytes });
    expect(guestRes.status).toBe(401);

    // Admin without manage-blog -> 403
    activeSession = adminSession(["manage-shop-content"]);
    const forbiddenRes = await fetch(`${baseUrl}/api/v1/admin/media?purpose=blog`, { method: "POST", body: bytes });
    expect(forbiddenRes.status).toBe(403);
    expect((await forbiddenRes.json()).data.code).toBe("forbidden");

    // Admin with manage-blog -> 201, resized to 1600x800, stored privately
    activeSession = adminSession(["manage-blog"]);
    const okRes = await fetch(`${baseUrl}/api/v1/admin/media?purpose=blog`, { method: "POST", body: bytes });
    expect(okRes.status).toBe(201);
    const uploaded = await okRes.json();
    expect(uploaded).toMatchObject({ mimeType: "image/jpeg", width: 1600, height: 800, previewUrl: `/api/v1/admin/media/${uploaded.id}/file` });
    const [row] = await fx.q("SELECT bucket, purpose FROM media_objects WHERE id = $1", [uploaded.id]);
    expect(row).toEqual({ bucket: "private", purpose: "blog" });
  });

  it("allows an admin holding only manage-blog to preview private media via GET /api/v1/admin/media/:id/file", async () => {
    activeSession = adminSession(["manage-blog"]);
    const uploadRes = await fetch(`${baseUrl}/api/v1/admin/media?purpose=blog`, { method: "POST", body: new Uint8Array(await jpeg(600, 400)) });
    expect(uploadRes.status).toBe(201);
    const { id } = (await uploadRes.json()) as { id: string };

    // Guest -> 401
    activeSession = null;
    expect((await fetch(`${baseUrl}/api/v1/admin/media/${id}/file`)).status).toBe(401);

    // Unrelated permission -> 403
    activeSession = adminSession(["view-orders"]);
    expect((await fetch(`${baseUrl}/api/v1/admin/media/${id}/file`)).status).toBe(403);

    // manage-blog -> 200 with image bytes and nosniff header
    activeSession = adminSession(["manage-blog"]);
    const previewRes = await fetch(`${baseUrl}/api/v1/admin/media/${id}/file`);
    expect(previewRes.status).toBe(200);
    expect(previewRes.headers.get("content-type")).toBe("image/jpeg");
    expect(previewRes.headers.get("x-content-type-options")).toBe("nosniff");
    const meta = await sharp(Buffer.from(await previewRes.arrayBuffer())).metadata();
    expect([meta.width, meta.height]).toEqual([600, 400]);
  });
});
