#!/usr/bin/env node
/**
 * build-image-manifest.mjs
 * Walk public/blog-images + public/opengraph-images, hash each file,
 * and write src/lib/blogImageManifest.json mapping "/path" → "shorthash".
 * Consumed by withImageVersion() at render time to bust CDN/browser caches.
 */
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

const ROOTS = ["public/blog-images", "public/opengraph-images"];
const OUT = "src/lib/blogImageManifest.json";
const EXT = /\.(jpe?g|png|webp|avif|gif|svg)$/i;

async function walk(dir) {
  const out = [];
  let entries;
  try { entries = await fs.readdir(dir, { withFileTypes: true }); }
  catch { return out; }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...(await walk(p)));
    else if (EXT.test(e.name)) out.push(p);
  }
  return out;
}

const files = (await Promise.all(ROOTS.map(walk))).flat();
const manifest = {};
for (const f of files) {
  const buf = await fs.readFile(f);
  const hash = createHash("sha256").update(buf).digest("hex").slice(0, 10);
  const webPath = "/" + f.replace(/^public\//, "");
  manifest[webPath] = hash;
}

const sorted = Object.fromEntries(Object.entries(manifest).sort());
await fs.writeFile(OUT, JSON.stringify(sorted, null, 2) + "\n");
console.log(`✓ wrote ${OUT} with ${files.length} entries`);

 // Export counts only, without disclosing the unreleased editorial calendar.
{
  const queue = JSON.parse(await fs.readFile('publishing/journal-queue.json','utf8'));
  const ledger = await fs.readFile('src/lib/journalReleases.ts','utf8');
  const released = new Set(JSON.parse(ledger.match(/^\/\/ releases: (\[.*\])$/m)[1]).map(row => row[0]));
  const seen = new Set();
  let ready = 0;
  for (const item of queue.entries) {
    if (released.has(item.id) || seen.has(item.slug) || item.words < 2000) continue;
    try {
      const post = JSON.parse(await fs.readFile('publishing/articles/'+item.id+'.json','utf8'));
      if (post.slug !== item.slug || !post.imageAlt || !post.imageCredit || !post.body?.length || (post.faq?.length ?? 0) < 6 || !post.sources?.length || !/^\/images\/blog\/[a-z0-9-]+\.jpg$/.test(post.image)) continue;
      const bytes = await fs.readFile('public'+post.image);
      if (createHash('sha256').update(bytes).digest('hex') !== item.imageSHA256) continue;
      seen.add(item.slug);
      ready++;
    } catch { /* missing article or photo */ }
  }
  await fs.writeFile('public/editorial-stock.json',JSON.stringify({ site:'weddings.io',ready,checkedAt:new Date().toISOString() }));
}
