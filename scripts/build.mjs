import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const output = resolve(root, "dist");
const environment = process.argv[2] || "staging";
if (!["local", "staging"].includes(environment)) {
  throw new Error(`Unsupported build environment: ${environment}`);
}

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

console.log(`Flowday ${environment} build created at ${output}`);
