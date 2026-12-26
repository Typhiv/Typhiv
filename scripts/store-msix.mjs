// Microsoft Store package (MSIX), from the already built application (`npm run build:fast`).
// The package is not signed: Microsoft signs it after the upload to Partner Center.
// Usage: node scripts/store-msix.mjs            → target/release/bundle/msix/Typhiv_X.Y.Z_store.msix
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

/** Number for the Store: it refuses a number starting with 0 and keeps the 4th for itself. 0.4.0 → 1.4.0.0, 1.0.0 → 2.0.0.0. */
export function storeVersion(version) {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  if (!m) throw new Error(`Numéro de version invalide : ${version}`);
  return `${Number(m[1]) + 1}.${m[2]}.${m[3]}.0`;
}

export function storeManifest(manifest, version) {
  const placeholder = 'Version="@VERSION@"';
  if (!manifest.includes(placeholder)) throw new Error("Version du manifeste Microsoft Store introuvable.");
  return manifest.replace(placeholder, `Version="${storeVersion(version)}"`);
}

function sdkTool(name) {
  const bin = join(process.env["ProgramFiles(x86)"] ?? "C:/Program Files (x86)", "Windows Kits", "10", "bin");
  const versions = existsSync(bin) ? readdirSync(bin).filter((d) => /^10\./.test(d)).sort((a, b) => a.localeCompare(b, "en", { numeric: true })).reverse() : [];
  const found = versions.map((v) => join(bin, v, "x64", name)).find((p) => existsSync(p));
  if (!found) throw new Error(`${name} introuvable : installez le « SDK Windows ».`);
  return found;
}

function build() {
  const root = resolve(import.meta.dirname, "..");
  const version = JSON.parse(readFileSync(join(root, "src-tauri/tauri.conf.json"), "utf8")).version;
  const exe = join(root, "target/release/typhiv.exe");
  const git = join(root, "src-tauri/resources/mingit");
  for (const f of [exe, join(git, "cmd/git.exe")]) if (!existsSync(f)) throw new Error(`${f} manque : lancez d'abord la construction de l'application.`);

  const out = join(root, "target/release/bundle/msix");
  const stage = join(out, "contenu");
  rmSync(stage, { recursive: true, force: true });
  mkdirSync(stage, { recursive: true });
  cpSync(join(root, "src-tauri/windows/store/Assets"), join(stage, "Assets"), { recursive: true });
  const manifest = readFileSync(join(root, "src-tauri/windows/store/AppxManifest.xml"), "utf8");
  writeFileSync(join(stage, "AppxManifest.xml"), storeManifest(manifest, version));

  // Icon index: without it, Windows puts the taskbar icon on a coloured square.
  const pri = sdkTool("makepri.exe");
  const config = join(out, "priconfig.xml");
  const quiet = { stdio: ["ignore", "ignore", "inherit"] };
  execFileSync(pri, ["createconfig", "/cf", config, "/dq", "en-US", "/o"], quiet);
  // A single index: otherwise makepri creates one per language and screen size, which only a "bundle" can read.
  writeFileSync(config, readFileSync(config, "utf8").replace(/<packaging>[\s\S]*?<\/packaging>/, ""));
  execFileSync(pri, ["new", "/pr", stage, "/cf", config, "/mn", join(stage, "AppxManifest.xml"), "/of", join(stage, "resources.pri"), "/o"], quiet);

  // Copied after the index: it must only contain the icons.
  cpSync(exe, join(stage, "typhiv.exe"));
  cpSync(git, join(stage, "resources/mingit"), { recursive: true });
  cpSync(join(root, "LICENSE"), join(stage, "LICENSE.txt"));

  const file = join(out, `Typhiv_${version}_store.msix`);
  execFileSync(sdkTool("makeappx.exe"), ["pack", "/d", stage, "/p", file, "/o"], quiet);
  console.log(`Paquet du Store (${storeVersion(version)}) : ${file}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) build();
