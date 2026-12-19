import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { test } from "node:test";

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const mapPath = resolve(
  projectRoot,
  ".agents/skills/splayer-mcp-debug/references/feature-map.md",
);
const mapText = readFileSync(mapPath, "utf8");

test("Feature Map reference check runs offline and catches stale references", () => {
  const block = /```javascript\r?\n([\s\S]*?)\r?\n```/.exec(mapText);
  assert.ok(block, "Feature Map must embed a javascript reference check");
  const referenceCheck = block[1].replace(
    /\bfrom\s+["']\.\/([^"']+)["']/g,
    (_, relativePath) =>
      `from ${JSON.stringify(pathToFileURL(resolve(projectRoot, relativePath)).href)}`,
  );
  const result = spawnSync(process.execPath, ["--input-type=module"], {
    cwd: projectRoot,
    encoding: "utf8",
    input: referenceCheck,
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(
    result.stdout,
    /Verified 17 features, \d+ links, \d+ source symbols, \d+ test files/,
  );
  assert.match(
    result.stdout,
    /Negative controls: missing path, missing symbol, and unknown command rejected\./,
  );
});

test("Feature Map baseline version matches package.json", () => {
  const { version } = JSON.parse(
    readFileSync(resolve(projectRoot, "package.json"), "utf8"),
  );
  const baseline = /^Source baseline: v([^\s]+)\b/m.exec(mapText);
  assert.ok(baseline, "Feature Map must declare its source baseline version");
  assert.equal(baseline[1], version);
});
