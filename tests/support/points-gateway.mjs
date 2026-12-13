// Supabase mounts PostgREST under /rest/v1. Forward that prefix to the
// disposable container without mocking reads, authentication or mutations.
import { createServer, request } from "node:http";

createServer((req, res) => {
  if (req.url === "/health") return res.end("ready");
  if (!req.url.startsWith("/rest/v1/")) return res.writeHead(404).end();
  const upstream = request({
    hostname: "127.0.0.1", port: 3117, method: req.method, headers: req.headers,
    path: req.url.slice("/rest/v1".length)
  }, (result) => {
    res.writeHead(result.statusCode, result.headers);
    result.pipe(res);
  });
  upstream.on("error", () => res.writeHead(502).end());
  req.pipe(upstream);
}).listen(3118, "127.0.0.1");
