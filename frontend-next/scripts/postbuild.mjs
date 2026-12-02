/**
 * Runs after "next build":
 *
 * 1. Corrects file names on Windows, where Next.js exports login/__next.login/__PAGE__.txt
 *    but its own browser code asks for login/__next.login.__PAGE__.txt.
 * 2. Gives every page a Content-Security-Policy that lists the exact scripts it was built
 *    with, so an injected one can never run. (CloudFront adds the rest of the policy as a
 *    header; see terraform/cloudfront.tf.)
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const out = path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), "out");
const files = () => readdirSync(out, { recursive: true }).map((f) => f.replaceAll("\\", "/"));

let renamed = 0;
for (const file of files().filter((f) => /\/?__next\.[^/]+\//.test(f) && statSync(path.join(out, f)).isFile())) {
  const at = file.indexOf("__next.");
  renameSync(path.join(out, file), path.join(out, file.slice(0, at) + file.slice(at).replaceAll("/", ".")));
  renamed++;
}
for (const dir of files().filter((f) => /(^|\/)__next\.[^/]+$/.test(f) && statSync(path.join(out, f)).isDirectory())) rmSync(path.join(out, dir), { recursive: true });

const STRIPE = "https://js.stripe.com https://*.js.stripe.com";
const pages = files().filter((f) => f.endsWith(".html"));
for (const page of pages) {
  const file = path.join(out, page);
  const html = readFileSync(file, "utf8");
  if (html.includes("Content-Security-Policy")) throw new Error(`${page} already has a policy; run a fresh "next build" first`);
  const hashes = new Set(
    [...html.matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => `'sha256-${createHash("sha256").update(m[1]).digest("base64")}'`),
  );
  const policy = `script-src 'self' ${[...hashes].join(" ")} ${STRIPE}; object-src 'none'; base-uri 'none'`;
  const marked = html.replace("<head>", `<head><meta http-equiv="Content-Security-Policy" content="${policy}"/>`);
  if (marked === html) throw new Error(`${page} has no <head>`);
  writeFileSync(file, marked);
}
console.log(`Finished ${pages.length} pages${renamed ? `, corrected ${renamed} file names` : ""}`);
