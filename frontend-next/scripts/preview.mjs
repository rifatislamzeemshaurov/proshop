/**
 * Serves the production build the way AWS does: the real CloudFront function decides
 * what each address means, files come from out/ (S3), and the backend's paths go to
 * Django and the advisor (the load balancer).
 *
 *   npm run build && npm start        http://localhost:3000
 */
import http from "node:http";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { brotliCompressSync, constants } from "node:zlib";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const out = path.join(root, "out");
const port = Number(process.env.PORT ?? 3000);
const api = new URL(process.env.API_PROXY ?? "http://127.0.0.1:8000");
const advisor = new URL(process.env.ADVISOR_PROXY ?? "http://127.0.0.1:8001");

if (!existsSync(out)) throw new Error('Nothing to serve yet. Run "npm run build" first.');

export function pagesOf(dir) {
  const files = readdirSync(dir, { recursive: true }).map((f) => f.replaceAll("\\", "/"));
  return Object.fromEntries(files.filter((f) => /^[^_].*\.html$/.test(f) && !/(^404|\/_)\.html$/.test(f) && f !== "index.html").map((f) => [`/${f.slice(0, -5)}`, 1]));
}

const source = readFileSync(path.join(root, "../terraform/viewer-request.js"), "utf8")
  .replace("__HOST__", process.env.SITE_HOST ?? "")
  .replace("__PAGES__", JSON.stringify(pagesOf(out)));
const handler = new Function(`${source}; return handler;`)();

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".txt": "text/plain", ".webp": "image/webp", ".woff2": "font/woff2", ".ico": "image/x-icon", ".json": "application/json" };
// The same headers terraform/cloudfront.tf sends.
const HEADERS = {
  "Content-Security-Policy": "default-src 'self'; script-src 'self' 'unsafe-inline' https://js.stripe.com https://*.js.stripe.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self' https://api.stripe.com; frame-src https://js.stripe.com https://*.js.stripe.com https://hooks.stripe.com; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY", "Referrer-Policy": "strict-origin-when-cross-origin",
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://localhost");
  const querystring = {};
  for (const [k, v] of new URLSearchParams(url.search)) querystring[k] = { value: encodeURIComponent(v) };
  const result = handler({ request: { method: req.method, uri: url.pathname, querystring, headers: { host: { value: req.headers.host } } } });

  if (result.statusCode) {
    const headers = Object.fromEntries(Object.entries(result.headers).map(([k, v]) => [k, v.value]));
    return res.writeHead(result.statusCode, { ...HEADERS, ...headers }).end(result.body);
  }

  if (/^\/(api|django-admin|static|images)\//.test(url.pathname)) {
    const target = url.pathname === "/api/chat" ? advisor : api;
    const proxied = http.request({ hostname: target.hostname, port: target.port, path: req.url, method: req.method, headers: { ...req.headers, host: target.host, "x-viewer-proto": "https" } },
      (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
    proxied.on("error", () => res.writeHead(502).end());
    return req.pipe(proxied);
  }

  const file = path.join(out, path.normalize(decodeURIComponent(result.uri)));
  if (!file.startsWith(out) || !existsSync(file) || !statSync(file).isFile())
    return res.writeHead(404, { "Content-Type": "application/xml" }).end("<Error><Code>NoSuchKey</Code></Error>");
  const forever = /^\/(_next\/static|img)\//.test(result.uri);
  let body = readFileSync(file);
  const compress = /\.(html|js|css|txt|json)$/.test(file) && (req.headers["accept-encoding"] ?? "").includes("br");
  if (compress) body = brotliCompressSync(body, { params: { [constants.BROTLI_PARAM_QUALITY]: 5 } });
  res.writeHead(200, {
    ...HEADERS, "Content-Type": TYPES[path.extname(file)] ?? "application/octet-stream",
    ...(compress && { "Content-Encoding": "br" }),
    "Cache-Control": forever ? "public, max-age=31536000, immutable" : "public, max-age=0, must-revalidate",
  }).end(body);
});
server.listen(port, () => console.log(`Production preview on http://localhost:${port}`));
