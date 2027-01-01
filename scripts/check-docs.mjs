#!/usr/bin/env node
/**
 * Verifies that Akiba's documentation is complete and internally consistent:
 * required files exist and every relative link in the Markdown files
 * resolves to a real file (or an anchor heading).
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const ROOT = resolve(dirname(new URL(import.meta.url).pathname), '..');

const REQUIRED = [
  'README.md',
  'LICENSE',
  '.env.example',
  'docs/architecture.md',
  'docs/api.md',
  'docs/deployment.md',
  'docs/assets/dashboard.svg',
];

const failures = [];

for (const rel of REQUIRED) {
  if (!existsSync(join(ROOT, rel))) failures.push(`Missing required file: ${rel}`);
}

function slugify(heading) {
  return heading
    .toLowerCase()
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-');
}

function checkMarkdown(relPath) {
  const abs = join(ROOT, relPath);
  const text = readFileSync(abs, 'utf8');

  const headings = new Set(
    [...text.matchAll(/^#{1,6}\s+(.*)$/gm)].map((m) => slugify(m[1].trim())),
  );

  const linkRe = /\[[^\]]*\]\(([^)\s]+)\)/g;
  for (const match of text.matchAll(linkRe)) {
    const target = match[1];
    if (/^(https?:|mailto:|#)/.test(target)) {
      if (target.startsWith('#')) {
        const anchor = target.slice(1);
        if (anchor && !headings.has(anchor)) {
          failures.push(`${relPath}: broken anchor ${target}`);
        }
      }
      continue;
    }
    const [filePart, anchorPart] = target.split('#');
    const resolved = resolve(dirname(abs), filePart);
    if (!existsSync(resolved)) {
      failures.push(`${relPath}: broken link -> ${target}`);
      continue;
    }
    if (anchorPart && resolved.endsWith('.md')) {
      const targetText = readFileSync(resolved, 'utf8');
      const targetHeadings = new Set(
        [...targetText.matchAll(/^#{1,6}\s+(.*)$/gm)].map((m) => slugify(m[1].trim())),
      );
      if (!targetHeadings.has(anchorPart)) {
        failures.push(`${relPath}: broken anchor ${target}`);
      }
    }
  }
}

function collectMarkdown(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const abs = join(dir, entry);
    if (statSync(abs).isDirectory()) {
      if (entry !== 'node_modules' && entry !== '.git') out.push(...collectMarkdown(abs));
    } else if (entry.endsWith('.md')) {
      out.push(abs.slice(ROOT.length + 1));
    }
  }
  return out;
}

for (const md of collectMarkdown(ROOT)) checkMarkdown(md);

if (failures.length) {
  console.error(`✗ Documentation check failed (${failures.length} problem${failures.length === 1 ? '' : 's'}):`);
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}
console.log('✓ Documentation OK — all required files present and links resolve.');
