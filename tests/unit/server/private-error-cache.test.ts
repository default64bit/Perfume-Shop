// @vitest-environment node
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { createApp, createError, eventHandler, send, setResponseHeader, setResponseStatus, toNodeListener } from "h3";
import { afterAll, describe, expect, it } from "vitest";
import errorChain from "../../../server/error-handler";

// Nitro's error chain: this project's handler is first; the framework's HTML renderer comes after and
// (for every 404) writes `cache-control: no-cache` last. Simulated here by a second link in the chain.
const servers: ReturnType<typeof createServer>[] = [];
afterAll(() => Promise.all(servers.map((server) => new Promise((resolve) => server.close(resolve)))));

// A real Node HTTP server (as in production): the response head is written through `writeHead`.
async function get(status: number, path: string) {
  const app = createApp({
    onError: async (error, event) => {
      await errorChain(error, event);
      if (event.handled) return;
      setResponseStatus(event, status);
      setResponseHeader(event, "cache-control", "no-cache");
      await send(event, "<html><h1>Not found</h1></html>", "text/html");
    },
  });
  app.use(eventHandler(() => {
    throw createError({ statusCode: status });
  }));
  const server = createServer(toNodeListener(app));
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`);
}

describe("private pages keep private, no-store on error responses", () => {
  it.each(["/admin", "/en/admin", "/Admin/", "/EN/ADMIN/products", "/cart", "/en/profile/orders", "/sign-in"])("%s", async (path) => {
    const res = await get(404, path);
    expect(res.status).toBe(404);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
  });

  it("also for a server error on a private page", async () => {
    expect((await get(500, "/en/profile")).headers.get("cache-control")).toBe("private, no-store");
  });

  it("leaves other pages' error responses to the framework", async () => {
    expect((await get(404, "/en/this-page-does-not-exist")).headers.get("cache-control")).toBe("no-cache");
    expect((await get(404, "/en")).headers.get("cache-control")).toBe("no-cache");
  });
});
