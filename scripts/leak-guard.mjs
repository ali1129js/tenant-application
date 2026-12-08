#!/usr/bin/env node
// Leak guard. Usage: node leak-guard.mjs <dir> [--exclude relpath]...
// Exit 1 on any hit.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
let dir = ".";
const excludes = new Set();
for (let i = 0; i < args.length; i += 1) {
  if (args[i] === "--exclude") excludes.add(path.normalize(args[++i]));
  else dir = args[i];
}

const SKIP_DIRS = new Set(["node_modules", "dist", "preview-build", "coverage", ".git", "shots"]);
const SKIP_FILES = new Set(["deny-public.txt", "deny-secrets.txt"]);
const BINARY = /\.(zip|heic|jpe?g|png|webp|avif|gif|tiff?|raw|pdf|ico|woff2?|ttf|otf)$/i;

function loadList(file) {
  return fs
    .readFileSync(file, "utf8")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"))
    .map((l) =>
      l.startsWith("re:")
        ? { label: l, re: new RegExp(l.slice(3), "gi") }
        : { label: l, re: new RegExp(l.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi") },
    );
}

const rules = [
  ...loadList(path.join(here, "deny-public.txt")),
  ...loadList(path.join(here, "deny-secrets.txt")),
];

function walk(start) {
  const out = [];
  const stack = [start];
  while (stack.length) {
    const current = stack.pop();
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      const rel = path.normalize(path.relative(start, full));
      if (excludes.has(rel)) continue;
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name) && !entry.name.startsWith(".")) stack.push(full);
        continue;
      }
      if (SKIP_FILES.has(entry.name) || BINARY.test(entry.name)) continue;
      out.push(full);
    }
  }
  return out;
}

const hits = [];
const root = path.resolve(dir);
for (const file of walk(root)) {
  const text = fs.readFileSync(file, "utf8");
  const rel = path.relative(root, file);
  for (const [index, line] of text.split(/\r?\n/).entries()) {
    for (const rule of rules) {
      rule.re.lastIndex = 0;
      if (rule.re.test(line)) hits.push(`${rel}:${index + 1}: ${rule.label}`);
    }
  }
}

if (hits.length) {
  console.error(`Leak guard failed (${hits.length} hit${hits.length === 1 ? "" : "s"}):`);
  for (const hit of hits) console.error(`  ${hit}`);
  process.exit(1);
}
console.log("Leak guard clean.");
