import { createServer } from "node:http";
import { readFileSync } from "node:fs";

const behavior = readFileSync("/etc/stub-behavior", "utf8").trim();
createServer((req, res) => {
  if (req.url === "/api/health/ready" && behavior === "unready") {
    res.writeHead(503).end("not ready");
    return;
  }
  res.writeHead(200, { "content-type": "text/plain" }).end("ok");
}).listen(3000, "0.0.0.0");
