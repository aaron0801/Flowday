import { execFileSync } from "node:child_process";
import {
  cp,
  mkdir,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import { resolve } from "node:path";
import { environmentByName } from "../js/config/environments.js";

const root = resolve(import.meta.dirname, "..");
const output = resolve(root, "dist");
const environment = process.argv[2] || "staging";
if (!["local", "staging"].includes(environment)) {
  throw new Error(`Unsupported build environment: ${environment}`);
}
const environmentConfig = environmentByName(environment);
const gitCommit = (
  process.env.FLOWDAY_GIT_COMMIT
  || execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" })
).trim();

const paths = [
  "index.html",
  "offline.html",
  "manifest.webmanifest",
  "service-worker.js",
  ".nojekyll",
  "css",
  "js",
  "icons",
  "data",
];

await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
for (const path of paths) {
  await cp(resolve(root, path), resolve(output, path), { recursive: true, force: true });
}

await mkdir(resolve(output, "vendor"), { recursive: true });
await cp(
  resolve(root, "node_modules/@supabase/supabase-js/dist/umd/supabase.js"),
  resolve(output, "vendor/supabase.js"),
  { force: true },
);

await writeFile(
  resolve(output, "js/config/runtime-config.js"),
  `import { environmentByName } from "./environments.js";\n`
    + `export const RUNTIME_ENVIRONMENT_NAME = ${JSON.stringify(environment)};\n`
    + "export const RUNTIME_CONFIG = environmentByName(RUNTIME_ENVIRONMENT_NAME);\n",
);

const metadataPath = resolve(output, "js/metadata.js");
const metadataSource = await readFile(metadataPath, "utf8");
await writeFile(
  metadataPath,
  metadataSource
    .replace(/gitCommit: "[^"]+"/, `gitCommit: ${JSON.stringify(gitCommit)}`)
    .replace(
      /serviceWorkerCache: "[^"]+"/,
      `serviceWorkerCache: ${JSON.stringify(environmentConfig.cacheName)}`,
    ),
);

if (environment === "staging") {
  const manifest = JSON.parse(await readFile(resolve(root, "manifest.webmanifest"), "utf8"));
  manifest.id = "/Flowday-Staging/";
  manifest.start_url = "/Flowday-Staging/#/";
  manifest.scope = "/Flowday-Staging/";
  manifest.icons = manifest.icons.map((icon) => ({
    ...icon,
    src: `/Flowday-Staging/${icon.src.replace(/^\.\//, "")}`,
  }));
  manifest.shortcuts = manifest.shortcuts.map((shortcut) => ({
    ...shortcut,
    url: `/Flowday-Staging/${shortcut.url.replace(/^\.\//, "")}`,
  }));
  await writeFile(
    resolve(output, "manifest.webmanifest"),
    `${JSON.stringify(manifest, null, 2)}\n`,
  );
}

async function listFiles(directory, relative = "") {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const childRelative = relative ? `${relative}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      files.push(...await listFiles(resolve(directory, entry.name), childRelative));
    } else {
      files.push(childRelative);
    }
  }
  return files;
}

const shellFiles = (await listFiles(output))
  .filter((path) => path !== "service-worker.js")
  .filter((path) => path !== ".nojekyll")
  .filter((path) => !path.startsWith(".git"))
  .map((path) => `./${path}`)
  .sort();
const workerSource = await readFile(resolve(root, "service-worker.js"), "utf8");
const cachePrefix = environmentConfig.cacheName.replace(/v\d+$/, "");
const builtWorker = workerSource
  .replace(/const CACHE_NAME = "[^"]+";/, `const CACHE_NAME = ${JSON.stringify(environmentConfig.cacheName)};`)
  .replace(/const CACHE_PREFIX = "[^"]+";/, `const CACHE_PREFIX = ${JSON.stringify(cachePrefix)};`)
  .replace(/const BUILD_ID = "[^"]+";/, `const BUILD_ID = ${JSON.stringify(gitCommit)};`)
  .replace(/const APP_SCOPE = "[^"]+";/, `const APP_SCOPE = ${JSON.stringify(environmentConfig.basePath)};`)
  .replace(
    /const APP_SHELL = \[[\s\S]*?\n\];/,
    `const APP_SHELL = ${JSON.stringify(["./", ...shellFiles], null, 2)};`,
  );
await writeFile(resolve(output, "service-worker.js"), builtWorker);

console.log(`Flowday ${environment} build created at ${output}`);
