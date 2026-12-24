// Met la vidéo de présentation sur la page de sa version GitHub, sans rien glisser à la main : npm run video
// La version et le nom du fichier sont lus dans VIDEO_URL (src/lib/guide.ts) ; la vidéo est prise dans le dossier video/.
// GitHub refuse les fichiers de plus de 100 Mo dans un envoi : la vidéo part en morceaux dans la branche provisoire « envoi-video » ;
// GitHub Actions recolle les morceaux, vérifie l'empreinte, ajoute le fichier à la version, puis efface la branche.
// Essai sans GitHub : node scripts/envoyer-video.mjs --vers <dépôt local>
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const BRANCH = "envoi-video";
const PART = 90 * 1024 * 1024;
const stop = (m) => { console.error(m); process.exit(1); };
const url = /VIDEO_URL = "https:\/\/github\.com\/[^/]+\/[^/]+\/releases\/download\/(v\d+\.\d+\.\d+)\/([\w-]+)\.mp4"/.exec(readFileSync("src/lib/guide.ts", "utf8"));
if (!url) stop("Adresse de la vidéo introuvable dans src/lib/guide.ts.");
const [, tag, name] = url;
const video = join("video", `${name}.mp4`);
if (!existsSync(video)) stop(`Vidéo introuvable : ${video}`);
const i = process.argv.indexOf("--vers");
const to = i > 0 ? process.argv[i + 1] : execFileSync("git", ["remote", "get-url", "origin"], { encoding: "utf8" }).trim();

const WORKFLOW = `name: Ajouter la vidéo à sa version
on:
  push:
    branches: [${BRANCH}]
permissions:
  contents: write
jobs:
  video:
    runs-on: ubuntu-latest
    env:
      GH_TOKEN: \${{ github.token }}
      GH_REPO: \${{ github.repository }}
    steps:
      - uses: actions/checkout@v5
      - run: bash ajouter.sh
`;
const ADD = `set -euo pipefail
cat morceau-* > ${name}.mp4
sha256sum -c empreintes.txt
gh release upload ${tag} ${name}.mp4 $(ls ${name}.srt 2>/dev/null || true) --clobber
gh api -X DELETE "repos/$GH_REPO/git/refs/heads/${BRANCH}"
`;

const dir = mkdtempSync(join(tmpdir(), "typhiv-video-"));
try {
  const data = readFileSync(video);
  const sha = (b) => createHash("sha256").update(b).digest("hex");
  let sums = `${sha(data)}  ${name}.mp4\n`;
  for (let n = 0; n * PART < data.length; n++) writeFileSync(join(dir, `morceau-${String(n).padStart(2, "0")}`), data.subarray(n * PART, (n + 1) * PART));
  const srt = join("video", `${name}.srt`);
  if (existsSync(srt)) { const b = readFileSync(srt); writeFileSync(join(dir, `${name}.srt`), b); sums += `${sha(b)}  ${name}.srt\n`; }
  writeFileSync(join(dir, "empreintes.txt"), sums);
  writeFileSync(join(dir, "ajouter.sh"), ADD);
  writeFileSync(join(dir, ".gitattributes"), "* -text\n");
  mkdirSync(join(dir, ".github", "workflows"), { recursive: true });
  writeFileSync(join(dir, ".github", "workflows", "video.yml"), WORKFLOW);
  const git = (...a) => execFileSync("git", ["-c", "user.name=Typhiv", "-c", "user.email=video@typhiv.invalid", "-c", "core.compression=0", ...a], { cwd: dir, stdio: "inherit" });
  git("init", "-q");
  git("add", "-A");
  git("commit", "-qm", `Vidéo ${name} pour la version ${tag}`);
  console.log(`Envoi de ${name}.mp4 (${Math.round(data.length / 1e6)} Mo) pour la version ${tag}…`);
  git("push", "--force", to, `HEAD:refs/heads/${BRANCH}`);
  console.log("Envoyé. GitHub ajoute la vidéo à la page de la version (quelques minutes).");
} finally {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
}
