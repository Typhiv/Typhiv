// Checks whether Typst (crates.io) or Git for Windows (MinGit) have a new version.
//   node scripts/check-upstream.mjs            → displays the result
//   node scripts/check-upstream.mjs --apply    → updates Cargo.toml (Typst) and upstream-state.json
// Also writes the GITHUB_OUTPUT outputs: typst_new, typst_version, git_new, git_version.
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";

const CARGO = "crates/typhive-core/Cargo.toml";
const LIB = "crates/typhive-core/src/lib.rs"; // contains TYPST_VERSION, displayed in the application
const STATE = "upstream-state.json";
const CRATES = ["typst", "typst-kit", "typst-pdf", "typst-layout", "typst-svg", "typst-ide", "typst-syntax", "typst-render"];
const apply = process.argv.includes("--apply");
const H = { "user-agent": "typhive-upstream-watch (github.com)" };

const cmp = (a, b) => { const x = a.split(".").map(Number), y = b.split(".").map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); return 0; };
const get = async (url) => { const r = await fetch(url, { headers: H }); if (!r.ok) throw new Error(`${url} → ${r.status}`); return r.json(); };

const cargo = readFileSync(CARGO, "utf8");
const current = /^typst = "(\d+\.\d+\.\d+)"/m.exec(cargo)?.[1];
if (!current) throw new Error("Version de Typst introuvable dans " + CARGO);

let typstNew = false, typstVersion = current;
const latest = (await get("https://crates.io/api/v1/crates/typst")).crate.max_stable_version;
if (cmp(latest, current) > 0) {
  // all the building blocks must exist in this version, otherwise we wait
  const ready = (await Promise.all(CRATES.map(async (c) => { try { await get(`https://crates.io/api/v1/crates/${c}/${latest}`); return true; } catch { return false; } }))).every(Boolean);
  if (ready) { typstNew = true; typstVersion = latest; }
}

const state = existsSync(STATE) ? JSON.parse(readFileSync(STATE, "utf8")) : { git: "" };
let gitTag = state.git;
try { gitTag = (await get("https://api.github.com/repos/git-for-windows/git/releases/latest")).tag_name; } catch (e) { console.warn("Git for Windows : vérification impossible (" + e.message + ")"); }
const gitNew = gitTag !== state.git;

console.log(`Typst : ${current} → ${latest}${typstNew ? "  (NOUVEAU, prêt)" : cmp(latest, current) > 0 ? "  (publié, briques incomplètes : on attend)" : "  (à jour)"}`);
console.log(`Git for Windows : ${state.git || "(jamais enregistré)"} → ${gitTag}${gitNew ? "  (NOUVEAU)" : "  (à jour)"}`);

if (apply) {
  if (typstNew) {
    writeFileSync(CARGO, cargo.replace(new RegExp(`"${current.replaceAll(".", "\\.")}"`, "g"), `"${typstVersion}"`));
    // Without this, the application would permanently display "Typst update available" after the version bump.
    const lib = readFileSync(LIB, "utf8");
    const next = lib.replace(/(pub const TYPST_VERSION: &str = ")[^"]+(";)/, `$1${typstVersion}$2`);
    if (next === lib && !lib.includes(`"${typstVersion}"`)) throw new Error("TYPST_VERSION introuvable dans " + LIB);
    writeFileSync(LIB, next);
  }
  if (gitNew) writeFileSync(STATE, JSON.stringify({ ...state, git: gitTag }, null, 2) + "\n");
}
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `typst_new=${typstNew}\ntypst_version=${typstVersion}\ngit_new=${gitNew}\ngit_version=${gitTag}\n`);
