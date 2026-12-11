#!/usr/bin/env node
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";

const repoRoot = resolve(process.argv[2] ?? join(import.meta.dirname, ".."));
const errors = [];

// 1. LICENSE.md must remain intact
if (!existsSync(join(repoRoot, "LICENSE.md"))) {
  errors.push("falta LICENSE.md en la raíz");
}

// 2. components.json tailwind.css must point to an existing stylesheet
const compJsonPath = join(repoRoot, "components.json");
if (existsSync(compJsonPath)) {
  const cfg = JSON.parse(readFileSync(compJsonPath, "utf-8"));
  const cssPath = cfg?.tailwind?.css;
  if (cssPath && !existsSync(join(repoRoot, cssPath))) {
    errors.push(`components.json apunta a hoja CSS inexistente: ${cssPath}`);
  }
}

// 3. No imports from mock-data/* in src/
const srcRoot = join(repoRoot, "src");
if (existsSync(srcRoot)) {
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile() && /\.(ts|tsx|js|jsx)$/.test(entry.name) && !entry.name.includes(".test.")) {
        const text = readFileSync(full, "utf-8");
        if (/from\s+["'][^"']*mock-data\//.test(text)) {
          errors.push(`import prohibido desde mock-data/: ${relative(repoRoot, full)}`);
        }
      }
    }
  };
  walk(srcRoot);
}

if (errors.length > 0) {
  for (const e of errors) console.error(`check-conventions: ${e}`);
  process.exit(1);
}
console.log("check-conventions: ok");
