import assert from "node:assert/strict";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { bundlePlugin } from "../scripts/build.mjs";

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const sourcePath = resolve(projectRoot, "src", "index.js");
const distPath = resolve(projectRoot, "dist", "chksz.splayer-source.js");
const parityScript = resolve(projectRoot, "scripts", "check-dist.mjs");
const artifactScript = resolve(projectRoot, "scripts", "check-artifact.mjs");
const workflowPath = resolve(projectRoot, ".github", "workflows", "ci.yml");

const runScript = (script, ...args) =>
  spawnSync(process.execPath, [script, ...args], {
    cwd: projectRoot,
    encoding: "utf8",
  });

test("parity check accepts rebundled bytes and rejects a stale artifact", async () => {
  const tempRoot = mkdtempSync(resolve(tmpdir(), "splayer-release-seam-"));
  const tempSourcePath = resolve(tempRoot, "src.js");
  const tempDistPath = resolve(tempRoot, "dist.js");

  try {
    const sourceText = await bundlePlugin();
    writeFileSync(tempDistPath, sourceText);

    const matching = runScript(parityScript, sourcePath, tempDistPath);
    assert.equal(matching.status, 0, matching.stderr);

    writeFileSync(tempDistPath, Buffer.concat([sourceText, Buffer.from("\n")]));
    const stale = runScript(parityScript, sourcePath, tempDistPath);
    assert.notEqual(stale.status, 0);
    assert.match(stale.stderr, /differs/i);
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
});

for (const autocrlf of [true, false]) {
  test(`fresh Git checkout preserves artifact byte parity with core.autocrlf=${autocrlf}`, async () => {
    const tempRoot = mkdtempSync(resolve(tmpdir(), "splayer-checkout-"));
    const checkedOutDist = resolve(tempRoot, "dist/chksz.splayer-source.js");
    const runGit = (...args) => {
      const result = spawnSync("git", [
        "-c", `core.autocrlf=${autocrlf}`,
        "-c", "user.name=Checkout test",
        "-c", "user.email=checkout@example.test",
        "-c", "commit.gpgsign=false",
        "-c", `core.hooksPath=${resolve(tempRoot, "hooks")}`,
        ...args,
      ], { cwd: tempRoot, encoding: "utf8" });
      assert.equal(result.status, 0, result.stderr || result.error?.message);
    };

    try {
      runGit("init", "--quiet");
      mkdirSync(dirname(checkedOutDist));
      const bundled = await bundlePlugin();
      writeFileSync(checkedOutDist, bundled);
      const attributesPath = resolve(projectRoot, ".gitattributes");
      if (existsSync(attributesPath)) {
        copyFileSync(attributesPath, resolve(tempRoot, ".gitattributes"));
      }
      runGit("add", ".");
      runGit("commit", "--quiet", "-m", "Checkout fixture");
      unlinkSync(checkedOutDist);
      runGit("checkout", "--", "dist/chksz.splayer-source.js");

      const matching = runScript(parityScript, sourcePath, checkedOutDist);
      assert.equal(matching.status, 0, matching.stderr);
      assert.ok(readFileSync(checkedOutDist).equals(bundled));

      for (const drift of [
        Buffer.concat([bundled, Buffer.from("\n")]),
        Buffer.concat([Buffer.from(" "), bundled.subarray(1)]),
      ]) {
        writeFileSync(checkedOutDist, drift);
        const stale = runScript(parityScript, sourcePath, checkedOutDist);
        assert.equal(stale.status, 1, stale.stderr);
        assert.match(stale.stderr, /Distribution artifact differs/);
        assert.ok(readFileSync(checkedOutDist).equals(drift));
      }
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });
}

test("CI guards the tracked distribution artifact after build", () => {
  const workflow = readFileSync(workflowPath, "utf8").replaceAll("\r\n", "\n");
  const steps = [
    "run: npm run build",
    "run: git diff --exit-code -- dist/chksz.splayer-source.js",
    "run: npm run check:dist",
    "run: npm run check:artifact",
    "run: npm test",
    "run: npm run check",
  ].map((step) => workflow.indexOf(`        ${step}\n`));

  assert.ok(steps.every((index) => index >= 0));
  assert.ok(steps.every((index, position) => position === 0 || steps[position - 1] < index));
});

test("artifact check loads the built distribution through the shared VM host", () => {
  const result = runScript(artifactScript, distPath);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /artifact/i);
});
