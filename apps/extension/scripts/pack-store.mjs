// Builds the zip for the Chrome Web Store from the PRODUCTION build (never the e2e build, which
// has host access up front), checks it against what the store listing says, and writes
//   apps/extension/store/ez-factcheck-extension-<version>.zip     (manifest.json at the zip root)
// Run: pnpm --filter @ez-factcheck/extension pack:store
// It uploads nothing and needs no account.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { readZip, zipFiles } from "./zip.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(root, "dist");

/** The permission list the store listing justifies (docs/chrome-store-submission.md). A change must be deliberate. */
export const EXPECTED_PERMISSIONS = [
  "activeTab",
  "scripting",
  "sidePanel",
  "contextMenus",
  "storage",
];
const EXCLUDE = (name) => name.endsWith(".map") || name === ".DS_Store" || name === "version.json";

/** Throws with every problem found, so the listing and the package cannot drift apart silently. */
export function checkManifest(manifest, files, version) {
  const problems = [];
  if (manifest.manifest_version !== 3) problems.push("manifest_version must be 3");
  if (manifest.version !== version)
    problems.push(`manifest version ${manifest.version} != ${version}`);
  if (!/^\d{1,5}(\.\d{1,5}){0,3}$/.test(String(manifest.version)))
    problems.push("version must be 1 to 4 dot-separated integers (Chrome rule)");
  if ("host_permissions" in manifest)
    problems.push("host_permissions present: this looks like the e2e build");
  if (JSON.stringify(manifest).includes("<all_urls>"))
    problems.push("<all_urls> found in the manifest");
  const perms = [...(manifest.permissions ?? [])].sort().join(",");
  if (perms !== [...EXPECTED_PERMISSIONS].sort().join(","))
    problems.push(`permissions differ from the listing: ${perms}`);
  const need = [
    manifest.background?.service_worker,
    manifest.side_panel?.default_path,
    ...Object.values(manifest.icons ?? {}),
    ...Object.values(manifest.action?.default_icon ?? {}),
  ].filter(Boolean);
  for (const f of need)
    if (!files.includes(f)) problems.push(`missing file named in the manifest: ${f}`);
  for (const f of files)
    if (/(^|\/)(e2e|test)/.test(f) || f.endsWith(".ts") || f.endsWith(".tsx"))
      problems.push(`unexpected file in the package: ${f}`);
  if (problems.length) throw new Error("Store package check failed:\n - " + problems.join("\n - "));
}

function listFiles(dir) {
  const out = [];
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...listFiles(p));
    else if (!EXCLUDE(name)) out.push(p);
  }
  return out;
}

export function packStore({ build = true } = {}) {
  if (build) {
    const env = { ...process.env };
    delete env.E2E; // the production build, whatever the shell says
    const r = spawnSync("pnpm", ["build"], { cwd: root, env, stdio: "inherit" });
    if (r.status !== 0) throw new Error("build failed");
  }
  if (!existsSync(join(dist, "manifest.json")))
    throw new Error("dist/manifest.json missing: build first");
  const version = JSON.parse(readFileSync(join(root, "public/version.json"), "utf8")).version;
  const paths = listFiles(dist);
  const names = paths.map((p) => relative(dist, p).split("\\").join("/"));
  const manifest = JSON.parse(readFileSync(join(dist, "manifest.json"), "utf8"));
  checkManifest(manifest, names, version);

  const zip = zipFiles(paths.map((p, i) => ({ name: names[i], data: readFileSync(p) })));
  // Read it back: the file the store receives is the file we checked.
  const back = readZip(zip);
  const inZip = back.find((e) => e.name === "manifest.json");
  if (!inZip) throw new Error("manifest.json is not at the zip root");
  if (!inZip.data.equals(readFileSync(join(dist, "manifest.json"))))
    throw new Error("manifest in the zip differs from dist");
  checkManifest(
    JSON.parse(inZip.data.toString("utf8")),
    back.map((e) => e.name),
    version,
  );

  mkdirSync(join(root, "store"), { recursive: true });
  const out = join(root, "store", `ez-factcheck-extension-${version}.zip`);
  writeFileSync(out, zip);
  return {
    out,
    version,
    files: names.length,
    bytes: zip.length,
    sha256: createHash("sha256").update(zip).digest("hex"),
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const r = packStore({ build: !process.argv.includes("--no-build") });
  console.log(
    `\n${r.out}\n  version ${r.version}, ${r.files} files, ${r.bytes} bytes\n  sha256 ${r.sha256}`,
  );
}
