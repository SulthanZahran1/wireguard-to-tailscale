#!/usr/bin/env node
import { readdirSync, readFileSync } from "node:fs";
import { join, extname } from "node:path";

const ROOT = new URL("../presentation", import.meta.url).pathname;
const EXTS = new Set([".css", ".html", ".js"]);

const BANNED = [
  {
    id: "no-border-left",
    regex: /\bborder-(?:left|inline-start)\b/gi,
    reason: "border-left accent stripes are banned (use flat tonal surfaces or whitespace instead)"
  },
  {
    id: "no-brand-namedrop",
    regex: /\bmetatech\b/gi,
    reason: "do not namedrop company name in presentation assets"
  },
  {
    id: "no-em-dash",
    regex: /\u2014|&mdash;|&#8212;|&#x2014;/gi,
    reason: "em-dashes (U+2014) are banned (use plain punctuation like periods, commas, colons, or hyphens instead)"
  }
];

let failures = 0;

for (const entry of readdirSync(ROOT)) {
  if (!EXTS.has(extname(entry))) continue;
  const full = join(ROOT, entry);
  const lines = readFileSync(full, "utf8").split("\n");
  lines.forEach((line, idx) => {
    for (const rule of BANNED) {
      rule.regex.lastIndex = 0;
      if (rule.regex.test(line)) {
        console.error(`FAIL [${rule.id}] presentation/${entry}:${idx + 1}: ${rule.reason}`);
        console.error(`     ${line.trim()}`);
        failures++;
      }
    }
  });
}

if (failures > 0) {
  console.error(`\nPresentation lint failed with ${failures} violation(s).`);
  process.exit(1);
}

console.log("PASS: presentation lint (0 border-left, 0 brand leaks, 0 em-dashes).");
