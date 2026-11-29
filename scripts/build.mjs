import { build } from "esbuild";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createPluginBanner } from "../src/meta.js";

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export async function bundlePlugin(entryPoint = "src/index.js") {
  const { version } = JSON.parse(await readFile(resolve(projectRoot, "package.json"), "utf8"));
  const result = await build({
    absWorkingDir: projectRoot, entryPoints: [entryPoint], bundle: true, write: false,
    format: "iife", platform: "neutral", target: "es2022", mainFields: ["module", "main"],
    banner: { js: createPluginBanner(version) }, legalComments: "none",
  });
  return Buffer.from(result.outputFiles[0].contents);
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const output = resolve(projectRoot, "dist/chksz.splayer-source.js");
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, await bundlePlugin());
  console.log("Built dist/chksz.splayer-source.js");
}
