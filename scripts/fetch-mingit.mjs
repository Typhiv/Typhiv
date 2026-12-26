// Downloads MinGit (Git for Windows, minimal version) into src-tauri/resources/mingit to bundle it
// in the Windows installer. Does nothing on other systems. If the download fails, the build
// continues without bundled Git (the application will then use the installed Git).
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// In production (GitHub Actions) bundled Git is required: TYPHIVE_REQUIRE_MINGIT=1 makes the build fail instead of continuing
// without it.
const required = process.env.TYPHIVE_REQUIRE_MINGIT === "1";
const here = dirname(fileURLToPath(import.meta.url));
const dest = join(here, "..", "src-tauri", "resources", "mingit");
const exe = join(dest, "cmd", "git.exe");

if (process.platform !== "win32") {
  console.log("[mingit] Pas Windows : rien à embarquer.");
  process.exit(0);
}
if (existsSync(exe)) {
  console.log("[mingit] Déjà présent :", exe);
  process.exit(0);
}

try {
  console.log("[mingit] Recherche de la dernière version…");
  const res = await fetch("https://api.github.com/repos/git-for-windows/git/releases/latest", {
    headers: { "User-Agent": "typhive-build", Accept: "application/vnd.github+json", ...(process.env.GITHUB_TOKEN ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}) },
  });
  if (!res.ok) throw new Error(`GitHub a répondu ${res.status}`);
  const release = await res.json();
  const asset = release.assets.find((a) => /^MinGit-[\d.]+-64-bit\.zip$/.test(a.name));
  if (!asset) throw new Error("Archive MinGit 64 bits introuvable dans la dernière version");
  console.log("[mingit] Téléchargement de", asset.name, `(${Math.round(asset.size / 1e6)} Mo)…`);
  const zipRes = await fetch(asset.browser_download_url, { headers: { "User-Agent": "typhive-build" } });
  if (!zipRes.ok) throw new Error(`Téléchargement refusé (${zipRes.status})`);
  const zip = join(tmpdir(), asset.name);
  const bytes = Buffer.from(await zipRes.arrayBuffer());
  // GitHub publishes the SHA-256 fingerprint of each release file ("digest"): it is checked when it exists.
  const expected = /^sha256:([0-9a-f]{64})$/i.exec(asset.digest ?? "")?.[1];
  if (expected) {
    const got = createHash("sha256").update(bytes).digest("hex");
    if (got.toLowerCase() !== expected.toLowerCase()) throw new Error(`Empreinte SHA-256 incorrecte (attendue ${expected}, obtenue ${got})`);
    console.log("[mingit] Empreinte SHA-256 vérifiée.");
  } else {
    console.warn("[mingit] Aucune empreinte publiée pour cette archive : vérification impossible.");
  }
  writeFileSync(zip, bytes);
  rmSync(join(dest, "cmd"), { recursive: true, force: true });
  mkdirSync(dest, { recursive: true });
  execFileSync("powershell", ["-NoProfile", "-Command", `Expand-Archive -LiteralPath '${zip}' -DestinationPath '${dest}' -Force`], { stdio: "inherit" });
  rmSync(zip, { force: true });
  if (!existsSync(exe)) throw new Error("git.exe absent après l'extraction");
  writeFileSync(join(dest, "VERSION.txt"), `${release.tag_name}\n${asset.name}\n`);
  console.log("[mingit] Prêt :", exe);
} catch (e) {
  console.warn("[mingit] Impossible d'embarquer Git :", e.message);
  if (required) {
    console.error("[mingit] TYPHIVE_REQUIRE_MINGIT=1 : le build s'arrête (un installateur sans Git embarqué ne doit pas être publié).");
    process.exit(1);
  }
  console.warn("[mingit] Le build continue : Typhiv utilisera le Git installé sur l'ordinateur.");
}
