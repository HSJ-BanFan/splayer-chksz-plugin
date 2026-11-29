import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { bundlePlugin } from "./build.mjs";

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const [sourceArg, distArg] = process.argv.slice(2);
const sourcePath = resolve(projectRoot, sourceArg ?? "src/index.js");
const distPath = resolve(
  projectRoot,
  distArg ?? "dist/chksz.splayer-source.js",
);

try {
  const [source, dist] = await Promise.all([
    bundlePlugin(sourcePath),
    readFile(distPath),
  ]);
  if (!source.equals(dist)) {
    throw new Error(
      "Distribution artifact differs from in-memory rebundle.",
    );
  }
  process.stdout.write("Verified artifact byte parity against in-memory rebundle.\n");
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
