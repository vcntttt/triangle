import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";

const script = resolve(import.meta.dirname, "check-conventions.mjs");

function runCheck(dir) {
  return spawnSync(process.execPath, [script, dir], { encoding: "utf-8" });
}

function makeBase() {
  const dir = mkdtempSync(join(tmpdir(), "triangle-check-"));
  mkdirSync(join(dir, "src/styles"), { recursive: true });
  writeFileSync(join(dir, "LICENSE.md"), "MIT\n");
  writeFileSync(join(dir, "src/styles/globals.css"), "");
  writeFileSync(join(dir, "components.json"), JSON.stringify({ tailwind: { css: "src/styles/globals.css" } }));
  return dir;
}

test("passes on valid repo", () => {
  const dir = makeBase();
  try {
    const res = runCheck(dir);
    assert.equal(res.status, 0, res.stderr);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("rejects broken components.json css path", () => {
  const dir = makeBase();
  try {
    writeFileSync(join(dir, "components.json"), JSON.stringify({ tailwind: { css: "app/globals.css" } }));
    const res = runCheck(dir);
    assert.notEqual(res.status, 0);
    assert.match(res.stderr, /hoja CSS inexistente/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("rejects mock-data import in src/", () => {
  const dir = makeBase();
  try {
    writeFileSync(join(dir, "src/app.ts"), 'import { x } from "@/mock-data/issues";\nexport { x };\n');
    const res = runCheck(dir);
    assert.notEqual(res.status, 0);
    assert.match(res.stderr, /mock-data/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
