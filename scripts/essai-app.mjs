// Automatic trial of the REAL application (requested by the user on 31 Dec 2026): opens Typhiv, clicks, types and exports like a
// person, then says what works. Windows only (its display, WebView2, can be driven; those of Mac and Linux cannot).
//
//   npm run essai                      tries target/release/typhiv.exe
//   npm run essai -- <typhiv.exe>      tries this one
//
// Everything happens in an empty temporary folder (TYPHIVE_ESSAI, see `trial` in src-tauri/src/lib.rs): neither the projects,
// nor the settings, nor the accounts of the person are touched, and their own Typhiv may stay open. Only the program started
// here is closed at the end. Pictures of each step and result: target/essai/.
import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const exe = resolve(process.argv[2] ?? join(here, "target", "release", "typhiv.exe"));
const shots = join(here, "target", "essai");
if (process.platform !== "win32") { console.log("Essai de l'application : seulement sur Windows."); process.exit(0); }
if (!existsSync(exe)) { console.error(`Application introuvable : ${exe}\nConstruisez-la d'abord : npm.cmd run build:fast`); process.exit(1); }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, f, ms = 20000) => {
  const end = Date.now() + ms;
  for (;;) {
    let v; try { v = await f(); } catch { v = null; }
    if (v) return v;
    if (Date.now() > end) throw new Error(`Attendu en vain (${ms / 1000} s) : ${what}`);
    await sleep(120);
  }
};

// ───────────── empty computer: settings, projects, Git name ─────────────
rmSync(shots, { recursive: true, force: true });
mkdirSync(shots, { recursive: true });
const home = mkdtempSync(join(tmpdir(), "typhiv-essai-"));
for (const d of ["reglages", "Projets", "web", "sorties"]) mkdirSync(join(home, d));
writeFileSync(join(home, "reglages", "settings.json"), JSON.stringify({ autosave: true, prefs: { uiLang: "fr", tourDone: true, autoUpdate: false } }));
writeFileSync(join(home, "gitconfig"), "[user]\n\tname = Essai\n\temail = essai@example.org\n");
/** Answer to the next "Open" or "Save" window. */
const answer = (path) => { writeFileSync(join(home, "reponse.txt"), path); return path; };
const project = (name, files) => {
  const root = join(home, "Projets", name);
  mkdirSync(root, { recursive: true });
  for (const [f, text] of Object.entries(files)) writeFileSync(join(root, f), text);
  return root;
};

const port = await new Promise((ok) => { const s = createServer().listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => ok(port)); }); });
const app = spawn(exe, [], {
  stdio: "ignore",
  env: { ...process.env, TYPHIVE_ESSAI: home, GIT_CONFIG_GLOBAL: join(home, "gitconfig"), TYPHIVE_ESSAI_PORT: String(port), WEBVIEW2_USER_DATA_FOLDER: join(home, "web") },
});
let gone = false, code = null;
const left = new Promise((r) => { app.on("exit", (c) => { gone = true; code = c; r(); }); app.on("error", (e) => { gone = true; code = e.message; r(); }); });

// ───────────── driving the window ─────────────
const waiting = new Map(), faults = [];
let ws, id = 0;
const send = (method, params = {}) => new Promise((ok, no) => {
  const n = ++id;
  const stop = setTimeout(() => { waiting.delete(n); no(new Error(`Pas de réponse à ${method}`)); }, 15000);
  waiting.set(n, (m) => { clearTimeout(stop); m.error ? no(new Error(m.error.message)) : ok(m.result); });
  ws.send(JSON.stringify({ id: n, method, params }));
});
const js = async (code) => {
  const r = await send("Runtime.evaluate", { expression: code, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
};
/** Center of what is visible of the element (a long text goes beyond the screen: its own center may be below it, seen on GitHub's small screen on 1 Jan 2027): CSS selector, or [selector, text it contains]. The most precise one wins. */
const at = (what) => {
  const [css, text] = Array.isArray(what) ? what : [what, ""];
  return js(`(() => {
    const all = [...document.querySelectorAll(${JSON.stringify(css)})].filter((e) => e.textContent.includes(${JSON.stringify(text)}) && !e.disabled);
    for (const e of all.sort((a, b) => a.textContent.length - b.textContent.length)) {
      e.scrollIntoView({ block: "nearest" });
      const r = e.getBoundingClientRect();
      let [left, top0, right, bottom] = [Math.max(r.left, 0), Math.max(r.top, 0), Math.min(r.right, innerWidth), Math.min(r.bottom, innerHeight)];
      // What is "fixed" (a sheet made bigger) is not cut by the window it comes from.
      for (let p = e; p && getComputedStyle(p).position !== "fixed"; ) {
        p = p.parentElement;
        if (!p || getComputedStyle(p).overflow === "visible") continue;
        const q = p.getBoundingClientRect();
        [left, top0, right, bottom] = [Math.max(left, q.left), Math.max(top0, q.top), Math.min(right, q.right), Math.min(bottom, q.bottom)];
      }
      if (right <= left || bottom <= top0) continue;
      const x = (left + right) / 2, y = (top0 + bottom) / 2;
      const top = document.elementFromPoint(x, y);
      if (r.width && r.height && top && (e.contains(top) || top.contains(e))) return { x, y };
    }
    return null;
  })()`);
};
const see = (what, ms) => until(`voir ${JSON.stringify(what)}`, () => at(what), ms);
const click = async (what, ms) => {
  // The target must have stopped moving (a list being loaded makes a window grow): otherwise the click falls beside it.
  let p = await see(what, ms), before = null;
  for (let k = 0; k < 40 && !(before && p && before.x === p.x && before.y === p.y); k++) { before = p; await sleep(100); p = await at(what); }
  if (!p) p = await see(what, ms);
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", ...p });
  for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, ...p, button: "left", clickCount: 1 });
};
/** Mouse pressed on one element, released on another. */
const drag = async (a, b) => {
  const p = await see(a), q = await see(b);
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", ...p });
  await send("Input.dispatchMouseEvent", { type: "mousePressed", ...p, button: "left", clickCount: 1 });
  for (let k = 1; k <= 5; k++) await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: p.x + ((q.x - p.x) * k) / 5, y: p.y + ((q.y - p.y) * k) / 5, button: "left", buttons: 1 });
  await send("Input.dispatchMouseEvent", { type: "mouseReleased", ...q, button: "left", clickCount: 1 });
};
const type = (text) => send("Input.insertText", { text });
const KEYS = { Enter: 13, Escape: 27, F5: 116, ArrowRight: 39, End: 35, Backspace: 8 };
const key = async (name, ctrl = false, shift = false) => {
  const letter = name.length === 1;
  const p = { key: name, code: letter ? `Key${name.toUpperCase()}` : name, windowsVirtualKeyCode: letter ? name.toUpperCase().charCodeAt(0) : KEYS[name], modifiers: (ctrl ? 2 : 0) + (shift ? 8 : 0) };
  await send("Input.dispatchKeyEvent", { type: "rawKeyDown", ...p, ...(name === "Enter" ? { type: "keyDown", text: "\r" } : {}) });
  await send("Input.dispatchKeyEvent", { type: "keyUp", ...p });
};
/** Command palette: reaches what has no button on the screen. */
const palette = async (label) => { await key("k", true); await sleep(250); await type(label); await sleep(250); await key("Enter"); };
const text = () => js("document.body.innerText");
const says = (s, ms) => until(`lire « ${s} »`, async () => (await text()).includes(s), ms);
const preview = () => js(`document.querySelectorAll('[data-page]').length`);
let shot = 0;
const photo = async (name) => {
  const r = await send("Page.captureScreenshot", { format: "jpeg", quality: 60 }).catch(() => null);
  if (r) writeFileSync(join(shots, `${String(++shot).padStart(2, "0")}-${name.replace(/[^\p{L}\d]+/gu, "-")}.jpg`), Buffer.from(r.data, "base64"));
  return r?.data;
};
const head = (file, bytes) => until(`le fichier ${file}`, () => existsSync(file) && statSync(file).size > 800 && readFileSync(file).subarray(0, bytes.length).toString("latin1") === bytes, 60000);
const same = (a, b, what) => { if (a !== b) throw new Error(`${what} : ${a} au lieu de ${b}`); };
/** Item of the "Export" menu. The menu closes when the mouse leaves it, and the real mouse of the computer may move at that moment: it is then opened
 *  again, twice at most, and this is said (a button that really does nothing is still a failure). */
const exportItem = async (item, done) => {
  for (let k = 1; ; k++) {
    await click(["button", "Exporter"]);
    let ok = true;
    try { await click(item, 3000); await until(`l'effet de ${item}`, done, 5000); } catch (e) { ok = false; if (k === 3) throw e; }
    if (ok) return;
    console.log(`  (menu « Exporter » refermé avant le clic, essai ${k + 1})`);
    if (await at(item)) await click(["button", "Exporter"]); // still open: closed first
  }
};
/** The "Save as" window was opened: it took the answer. */
const asked = () => !existsSync(join(home, "reponse.txt"));
/** Office export done: a report if something could not be converted, otherwise the window closes by itself. */
const finished = async () => {
  await until("la fin de l'export", async () => !(await at("[role=dialog]")) || at("[data-testid=export-report]"));
  if (await at("[role=dialog]")) await click(["[role=dialog] button", "Fermer"]);
};
const openFolder = async (root) => { answer(root); await key("o", true); };

// ───────────── what is tried ─────────────
const essai = join(home, "Projets", "Essai");
const main = () => readFileSync(join(essai, "main.typ"), "utf8");
const steps = [
  ["Ouverture sur l'accueil", async () => {
    await says("Nouveau projet", 60000);
    // A numbered version (GitHub) first shows its news, over the home page; a copy built here (0.1.0) has none.
    const news = ["[role=dialog] button", "Compris"];
    if (await until("les nouveautés", () => at(news), 4000).catch(() => null)) { await photo("bienvenue"); await click(news); }
    await see(["button", "Nouveau projet"]);
  }],
  ["Nouveau projet", async () => {
    await click(["button", "Nouveau projet"]);
    await see("[role=dialog] input");
    await type("Essai");
    await click(["[role=dialog] button[type=submit]", "Créer"]);
    await see(".cm-content", 30000);
    await until("l'aperçu", preview, 60000);
  }],
  ["Écrire : l'aperçu suit et le fichier est enregistré", async () => {
    await click(".cm-content");
    await key("End", true);
    await type("\n= Un titre essayé\n\nPhrase écrite par le programme.\n");
    await until("le texte dans le fichier", () => main().includes("Phrase écrite par le programme."));
    await see(["button", "Exporter"]);
  }],
  ["Erreur montrée, puis disparue une fois corrigée", async () => {
    await type("#inconnu");
    await see(".cm-lintRange-error", 20000);
    for (let k = 0; k < 8; k++) await key("Backspace");
    await until("plus d'erreur", async () => !(await js("!!document.querySelector('.cm-lintRange-error')")), 20000);
  }],
  ["Fermer tous les fichiers, puis les rouvrir", async () => {
    const tabs = () => js("document.querySelectorAll('[aria-label^=\"Fermer \"][class*=px-1]').length");
    await click(["span, button, div", ".gitignore"]);
    await until("deux fichiers ouverts", async () => (await tabs()) === 2);
    await click("[data-testid=close-all]");
    await until("plus aucun fichier ouvert", async () => (await tabs()) === 0);
    await click(["button", "Rouvrir"]);
    await until("les deux fichiers revenus", async () => (await tabs()) === 2);
    await click(["button[title]", "main.typ"]); // the next steps write in it
    await see(".cm-content");
  }],
  ["Export PDF", async () => {
    const file = answer(join(home, "sorties", "essai.pdf"));
    await exportItem(["button", "PDF — en"], asked);
    await head(file, "%PDF");
  }],
  ["Export Word", async () => {
    const file = answer(join(home, "sorties", "essai.docx"));
    await exportItem("[data-testid=export-office]", () => at(["[role=dialog] [role=radio]", "Word"]));
    await click(["[role=dialog] [role=radio]", "Word"]);
    await click(["[role=dialog] button", "Enregistrer sous"]);
    await head(file, "PK");
    await finished();
  }],
  ["Enregistrer une version", async () => {
    await key("g", true, true);
    await until("le panneau Git", async () => (await at(["button", "Activer l'historique"])) || at("input[placeholder^=Titre]"));
    if (await at(["button", "Activer l'historique"])) await click(["button", "Activer l'historique"]);
    await click("input[placeholder^=Titre]", 30000);
    await type("Première version");
    await key("Enter");
    await says("version actuelle", 30000);
  }],
  ["Comparer deux versions en images", async () => {
    await click(".cm-content");
    await key("End", true);
    await type("Une phrase ajoutée ensuite.\n");
    await until("le texte dans le fichier", () => main().includes("ajoutée ensuite"));
    await click(["button", "Première version"]);
    await click(["button", "Comparer en images"]);
    await says("1 page modifiée", 30000);
    await until("les deux pages dessinées", () => js("document.querySelectorAll('[data-testid=old-page] img, [data-testid=new-page] img').length === 2"));
    same(await js("document.querySelectorAll('[data-testid=new-page] span').length"), 1, "zones vertes");
    same(await js("document.querySelectorAll('[data-testid=old-page] span').length"), 0, "zones rouges");
    same(await js("/Première version/.test(document.querySelector('[data-testid=visual-diff] select').selectedOptions[0]?.textContent)"), true, "version choisie dans la liste « Avant »");
    await photo("comparaison");
    await click(["[role=dialog] button", "Fermer"]);
  }],
  ["Graphique : suit le fichier CSV enregistré de nouveau", async () => {
    const csv = answer(join(home, "sorties", "ventes.csv")), copy = join(essai, "donnees", "ventes.csv");
    writeFileSync(csv, "Ventes de la classe;;;\nVille;2024;2025;Note\nParis;10;12;a\nLyon;7;8;b\nBulle;3;4;c\n");
    await click(".cm-content");
    await key("End", true);
    await type("\n/graphique");
    await sleep(600);
    await key("Enter");
    await click("[data-testid=chart-file]");
    // The part of the sheet, with the mouse: A2 to C4 (not "Bulle", nor the notes).
    await click("[data-testid=sheet-big]");
    await sleep(300);
    await drag("[data-cell=A2]", "[data-cell=C4]");
    await photo("zone-en-grand");
    await key("Escape");
    await until("la feuille de nouveau petite, la fenêtre toujours là", async () => js("!!document.querySelector('[data-testid=sheet-grid]:not([data-big])')"));
    await until("la zone lue", async () => (await js("document.querySelector('[data-testid=zone-r1]')?.value + document.querySelector('[data-testid=zone-c2]')?.value")) === "2C");
    await sleep(1500);
    await photo("zone-excel");
    await click(["[role=dialog] button", "Insérer le graphique"], 30000);
    await until("les données dans le projet", () => existsSync(copy) && readFileSync(copy, "utf8").includes("12"));
    same(readFileSync(copy, "utf8").includes("Bulle"), false, "ligne hors de la zone");
    await sleep(3500); // the original is looked at once
    writeFileSync(csv, "Ventes de la classe;;;\nVille;2024;2025;Note\nParis;10;47;a\nLyon;7;8;b\nBulle;3;4;c\n");
    await until("les nouveaux chiffres dans le projet", () => readFileSync(copy, "utf8").includes("47"));
    await says("Données mises à jour");
  }],
  ["Tableau lié : suit son fichier", async () => {
    const csv = answer(join(home, "sorties", "prix.csv")), copy = join(essai, "donnees", "prix.csv");
    writeFileSync(csv, "Produit;Prix\nVis;12,50 €\nÉcrou;3,00 €\n");
    await type("\n/excel");
    await sleep(600);
    await key("Enter");
    await click("[data-testid=linked-file]");
    await see("[data-testid=linked-caption]");
    await sleep(1500);
    await photo("tableau-lie");
    await click("[data-testid=linked-insert]:not(:disabled)", 30000);
    await until("le tableau dans le projet", () => existsSync(copy) && main().includes("csv(\"/donnees/prix.csv\")"));
    await sleep(3500);
    writeFileSync(csv, "Produit;Prix\nVis;99,00 €\nÉcrou;3,00 €\n");
    await until("le nouveau prix dans le projet", () => readFileSync(copy, "utf8").includes("99,00 €"));
    await sleep(1200);
  }],
  ["Document Word du projet : proposé dans Word", async () => {
    copyFileSync(join(home, "sorties", "essai.docx"), join(essai, "lettre.docx"));
    await click(["span, button, div", "lettre.docx"]);
    await see("[data-testid=office-open]"); // not clicked: it would open Word
    await says("Ouvrir dans Word");
    await click(["[role=dialog] button", "Fermer"]);
    // From the Files panel: in a tab.
    await click(["button", "Fichiers"]);
    await sleep(600);
    await click(["span, button, div", "lettre.docx"]);
    await see("[data-testid=office-open]");
    await photo("word-onglet");
    same(await js("!!document.querySelector('[role=dialog]')"), false, "fenêtre ouverte");
  }],
  ["Diapositive pas à pas : tout reste sur une seule page", async () => {
    const root = project("Etapes", { "main.typ": '#import "diapo.typ": *\n#set page(paper: "presentation-16-9")\n#set text(size: 24pt)\n\n= Des points\nUne phrase au-dessus.\n#pas-a-pas[\n- Un\n#apparait(2)[- Deux]\n#apparait(3)[- Trois]\n]\n' });
    copyFileSync(join(here, "crates", "typhive-core", "src", "diapo.typ"), join(root, "diapo.typ"));
    await openFolder(root);
    await until("le titre et la phrase dans le bloc", () => { const s = readFileSync(join(root, "main.typ"), "utf8"); return s.indexOf("#pas-a-pas[") < s.indexOf("= Des points") && s.indexOf("= Des points") < s.indexOf("Une phrase"); }, 60000);
    await until("une seule page dans l'aperçu", async () => (await preview()) === 1);
  }],
  ["Présenter : les points arrivent un par un", async () => {
    await click(["button", "Présenter"]);
    await sleep(1500);
    const seen = [];
    for (let k = 0; k < 3; k++) { await says(`${k + 1}/3`); seen.push(await photo(`presentation-${k + 1}`)); await key("ArrowRight"); await sleep(700); }
    same(new Set(seen).size, 3, "images différentes pendant la présentation");
    await key("Escape");
    await see(["button", "Exporter"], 15000);
  }],
  ["Export PDF de la présentation : une page par diapositive", async () => {
    const file = answer(join(home, "sorties", "etapes.pdf"));
    await exportItem(["button", "PDF — en"], asked);
    await head(file, "%PDF");
    same((readFileSync(file, "latin1").match(/\/Type\s*\/Page\b/g) ?? []).length, 1, "pages du PDF");
  }],
  ["Export PowerPoint", async () => {
    const file = answer(join(home, "sorties", "etapes.pptx"));
    await exportItem("[data-testid=export-office]", () => at(["[role=dialog] [role=radio]", "Word"]));
    await click(["[role=dialog] [role=radio]", "PowerPoint"]);
    await click(["[role=dialog] button", "Enregistrer sous"]);
    await head(file, "PK");
    await finished();
  }],
  ["Modèle HES : créé, puis compilé", async () => {
    await click(["button", "Accueil"]);
    await click(["[role=dialog] button", "Quitter"]);
    await click(["button", "Nouveau projet"]);
    await see("[role=dialog] input");
    await type("Rapport essai");
    await click(["[role=dialog] [role=radio]", "HES-SO"]);
    await photo("modele-hes");
    await click(["[role=dialog] button[type=submit]", "Créer"]);
    await see(".cm-content", 30000);
    await until("l'aperçu", preview, 60000);
    await says("Aucune erreur", 20000);
    await sleep(800);
  }],
  ["Accueil : un dossier épinglé montre sa première page", async () => {
    await click(["button", "Accueil"]);
    await click(["[role=dialog] button", "Fermer sans rien faire"]);
    answer(essai);
    await click('button[title="Choisir un dossier à garder sous la main"]');
    await see("[data-testid=pinned-covers] img, [data-testid=pinned-covers] svg");
    await sleep(800);
  }],
];

/** The window cannot be reached: everything that may explain it, with a picture of the screen. */
const why = () => {
  const script = `
$ErrorActionPreference = 'Continue'
"administrateur : " + ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
"WebView2 : " + ((Get-ItemProperty 'HKLM:/SOFTWARE/WOW6432Node/Microsoft/EdgeUpdate/Clients/{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}' -ErrorAction SilentlyContinue).pv)
"fenetre : " + (Get-Process -Id ${app.pid} -ErrorAction SilentlyContinue).MainWindowTitle
Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe'" | Where-Object { $_.CommandLine -like '*typhiv*' } | ForEach-Object { "affichage : " + $_.CommandLine.Substring(0, [Math]::Min(500, $_.CommandLine.Length)) }
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$b = [System.Windows.Forms.SystemInformation]::VirtualScreen
$i = New-Object System.Drawing.Bitmap $b.Width, $b.Height
[System.Drawing.Graphics]::FromImage($i).CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size)
$i.Save('${join(shots, "ecran.png")}')`;
  // The screen is only photographed on GitHub's computers, never on a person's.
  const lines = process.env.GITHUB_ACTIONS ? script : script.split("Add-Type")[0];
  const r = spawnSync("powershell.exe", ["-NoProfile", "-Command", lines], { encoding: "utf8", timeout: 30000 });
  return `${gone ? `Typhiv s'est fermé (code ${code})` : "Typhiv tourne"}\n${r.stdout}${r.stderr}`.trim();
};

const results = [];
try {
  const page = await until("la fenêtre de Typhiv", async () => {
    if (gone) return "fermé";
    return (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === "page" && t.webSocketDebuggerUrl);
  }, 60000);
  if (gone) throw new Error(`Typhiv s'est fermé tout de suite (code ${code})`);
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error("Impossible de piloter la fenêtre")); });
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id) { waiting.get(m.id)?.(m); waiting.delete(m.id); }
    else if (m.method === "Runtime.exceptionThrown") faults.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
  };
  await send("Runtime.enable");
  await send("Page.enable");
  // "1024x768": the small screen of GitHub's machines, to find here what only fails there.
  const size = /^(\d+)x(\d+)$/.exec(process.env.TYPHIVE_ESSAI_TAILLE ?? "");
  if (size) await send("Emulation.setDeviceMetricsOverride", { width: Number(size[1]), height: Number(size[2]), deviceScaleFactor: 1, mobile: false });
  for (const [name, f] of steps) {
    const t = Date.now();
    try {
      await f();
      results.push({ name, ok: true });
      console.log(`✓ ${name} (${((Date.now() - t) / 1000).toFixed(1)} s)`);
      await photo(name);
    } catch (e) {
      results.push({ name, ok: false, error: e.message });
      console.log(`✗ ${name}\n    ${e.message}`);
      await photo("ECHEC " + name);
      break; // the next steps start from this one
    }
  }
  results.push({ name: "Aucune erreur interne", ok: !faults.length, error: faults.join("\n") });
  if (faults.length) console.log("✗ Erreurs internes :\n" + faults.join("\n"));
  if (results.every((r) => r.ok)) {
    spawn("taskkill", ["/PID", String(app.pid)], { stdio: "ignore" }); // without /F: asks to close, like the cross of the window
    await Promise.race([left, sleep(15000)]);
    if (!gone) await photo("ECHEC Fermeture");
    results.push({ name: "Fermeture", ok: gone, error: gone ? "" : "Typhiv est resté ouvert" });
    console.log(gone ? "✓ Fermeture" : "✗ Fermeture : Typhiv est resté ouvert");
  }
} catch (e) {
  const more = `${e.message}\n${why()}`;
  results.push({ name: "Démarrage", ok: false, error: more });
  console.log(`✗ Démarrage\n    ${more}`);
} finally {
  if (!gone) { app.kill(); await Promise.race([left, sleep(5000)]); }
  const log = join(home, "reglages", "typhive.log");
  if (existsSync(log)) copyFileSync(log, join(shots, "typhive.log"));
  for (let k = 0; k < 10 && existsSync(home); k++) { try { rmSync(home, { recursive: true, force: true }); } catch { await sleep(500); } } // the display closes a little later
}
const ok = results.every((r) => r.ok) && results.length > steps.length;
writeFileSync(join(shots, "resultat.json"), JSON.stringify(results, null, 2));
console.log(ok ? `\nTout marche (${results.length} contrôles).` : "\nL'essai a trouvé un problème : voir les images dans target/essai.");
// Shown on the page of the GitHub build, without having to open the log.
if (!ok && process.env.GITHUB_ACTIONS) for (const r of results.filter((r) => !r.ok)) console.log(`::error title=Essai de Typhiv : ${r.name.replace(/[:,]/g, " ")}::${String(r.error).replace(/%/g, "%25").replace(/\r?\n/g, "%0A")}`);
process.exit(ok ? 0 : 1);
