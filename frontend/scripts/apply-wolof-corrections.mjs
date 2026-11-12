#!/usr/bin/env node
/**
 * Apply Wolof corrections from docs/WOLOF_REVIEW.md into frontend/src/lib/i18n.tsx.
 *
 * The reviewer edits the `Wolof` column and marks the `Status` column with
 * `fix` for strings that must be updated. Run:
 *
 *   npm run i18n:apply-corrections          # apply rows marked `fix`
 *   npm run i18n:apply-corrections -- --all # apply every changed row
 */

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));

const WO_BLOCK = /^  wo: \{$/;
const ENTRY = /^(\s*)"([^"]+)":\s*"((?:[^"\\]|\\.)*)",\s*$/;

/**
 * Parse the review table into entries. Returns { key, wolof, status } for
 * every data row; header and separator rows are skipped.
 */
export function parseReviewTable(mdText) {
  const entries = [];
  for (const line of mdText.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("|")) continue;
    const cells = trimmed
      .slice(1, -1)
      .split("|")
      .map((c) => c.trim());
    if (cells.length < 4) continue;
    const [key, , wolof, status] = cells;
    if (!key || key === "Key" || key.startsWith(":")) continue;
    entries.push({ key, wolof, status });
  }
  return entries;
}

function findWoBlock(lines) {
  let start = -1;
  for (let i = 0; i < lines.length; i += 1) {
    if (WO_BLOCK.test(lines[i])) {
      start = i + 1;
      break;
    }
  }
  if (start === -1) return null;
  let end = start;
  while (end < lines.length && lines[end].trim() !== "},") end += 1;
  return end < lines.length ? { start, end } : null;
}

/**
 * Apply corrections to the i18n source. Entries whose status is not `only`
 * (default `fix`) are skipped. Returns { source, changed, unknown }.
 */
export function applyCorrections(i18nSource, entries, { only = "fix" } = {}) {
  const lines = i18nSource.split("\n");
  const block = findWoBlock(lines);
  if (!block) throw new Error("wo: { block not found in i18n.tsx");

  const byKey = new Map();
  for (let i = block.start; i < block.end; i += 1) {
    const match = ENTRY.exec(lines[i]);
    if (match) byKey.set(match[2], { lineIndex: i, indent: match[1], value: match[3] });
  }

  const changed = [];
  const unknown = [];
  for (const { key, wolof, status } of entries) {
    if (status !== only && only !== "all") continue;
    const entry = byKey.get(key);
    if (!entry) {
      unknown.push(key);
      continue;
    }
    if (entry.value === wolof) continue;
    lines[entry.lineIndex] = `${entry.indent}"${key}": "${wolof}",`;
    changed.push({ key, from: entry.value, to: wolof });
  }

  return { source: lines.join("\n"), changed, unknown };
}

function main(argv) {
  const all = argv.includes("--all");
  const reviewPath = resolve(__dirname, "..", "docs", "WOLOF_REVIEW.md");
  const i18nPath = resolve(__dirname, "src", "lib", "i18n.tsx");

  const entries = parseReviewTable(readFileSync(reviewPath, "utf8"));
  const { source, changed, unknown } = applyCorrections(
    readFileSync(i18nPath, "utf8"),
    entries,
    { only: all ? "all" : "fix" },
  );

  if (changed.length > 0) {
    writeFileSync(i18nPath, source, "utf8");
  }
  for (const { key, from, to } of changed) {
    console.log(`applied ${key}: ${from} -> ${to}`);
  }
  for (const key of unknown) {
    console.warn(`unknown key: ${key}`);
  }
  console.log(changed.length === 0 ? "no corrections to apply" : `${changed.length} correction(s) applied`);
  process.exitCode = unknown.length > 0 ? 1 : 0;
}

if (process.argv[1] && process.argv[1].endsWith("apply-wolof-corrections.mjs")) {
  main(process.argv.slice(2));
}
