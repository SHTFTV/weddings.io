// Standalone HTML is copied by Vite without the React root layout.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const credit = '<div data-iam-credit="true" style="padding:16px;text-align:center;font-size:12px;line-height:1.5">Powered by <a href="https://www.industryarmymarketing.com/" rel="nofollow" style="color:inherit;text-decoration:underline">Industry Army Marketing</a></div>';
let changed = 0;
function visit(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!['tests', 'templates', '__l5e'].includes(entry.name)) visit(path);
      continue;
    }
    if (!entry.isFile() || !entry.name.endsWith('.html') || entry.name.startsWith('_')) continue;
    const html = readFileSync(path, 'utf8');
    if (!/<body\b/i.test(html) || !/<\/footer>/i.test(html)) continue;
    const result = html.replace(/<footer\b[^>]*>[\s\S]*?<\/footer>/i, footer => {
      if (footer.includes('data-iam-credit="true"') || /Powered by\s*(?:<a\b[^>]*>\s*)?Industry Army Marketing/i.test(footer)) {
        return footer.replace(/<a\b[^>]*href="https:\/\/(?:www\.)?industryarmymarketing\.com\/?"[^>]*>(?:Powered by )?Industry Army Marketing<\/a>/gi, link => {
          const normalized = link.replace(/href="[^"]*"/i, 'href="https://www.industryarmymarketing.com/"');
          if (!/\srel=/i.test(normalized)) return normalized.replace('<a ', '<a rel="nofollow" ');
          return normalized.replace(/rel="([^"]*)"/i, (match, tokens) =>
            /\b(?:nofollow|sponsored)\b/i.test(tokens) ? match : 'rel="' + tokens + ' nofollow"');
        });
      }
      return footer.replace(/<\/footer>/i, credit + '</footer>');
    });
    if (result !== html) {
      writeFileSync(path, result);
      changed++;
    }
  }
}
visit('public');
console.log('Standalone wedding page credits updated:', changed);
