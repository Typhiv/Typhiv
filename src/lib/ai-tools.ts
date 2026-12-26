// Tools of the AI (see ai-agent.ts). None writes in the project: `propose_changes` prepares changes that
// the user accepts or rejects. Only the files allowed by "What the AI can read" are readable.
import { readChanges } from "./ai-loose";
import type { Commit, CompileOutput, CompileRequest, DocHeading, RefReport } from "../api";
import { describe as describeError, makeTrial, type Verdict } from "./ai-check";
import { BREAKS, FAILED, type AgentTool, type ToolResult } from "./ai-agent";
import { alreadyThere, applyEdit, cleanPath, closest, correctEdits, locate, matchPath, parseEdits, removeEdits, samePath, type EditFix } from "./ai-edits";
import { isReadable } from "./ai";

export interface ToolEnv {
  /** May the AI ask a question? Not if the user has just answered the previous one. */
  mayAsk?: boolean;
  root: string;
  main: string | null;
  /** All the project files, and those the AI is allowed to read. */
  files: string[];
  readable: string[];
  unsaved: Record<string, string>;
  readOnly: boolean;
  /** Current text (unsaved included); null: unreadable. */
  read: (file: string) => Promise<string | null>;
  compile: (r: CompileRequest) => Promise<CompileOutput>;
  pageImage: (r: CompileRequest, page: number) => Promise<[string, number]>;
  docs: (query: string) => Promise<string | null>;
  guide: (topic: string) => Promise<string>;
  /** Internet (preference `aiWeb`); absent: setting unticked or no connection, the AI does not have these tools. */
  web?: { search: (query: string) => Promise<string>; read: (url: string, part: number, allowed: boolean) => Promise<{ ask: string | null; text: string }> };
  refs: () => Promise<RefReport | undefined>;
  outline: () => Promise<DocHeading[]>;
  /**
   * Asks the user for an access for this question (`what`: sentence already translated). Absent: always refused.
   */
  ask?: (what: string) => Promise<boolean>;
  /** The user mentioned old versions themselves: no need to ask again. */
  pastAllowed?: boolean;
  versions?: (file?: string) => Promise<Commit[]>;
  fileAt?: (version: string, file: string) => Promise<string>;
  t: (fr: string, vars?: Record<string, string>) => string;
}
/** Pending suggestion: blocks in the usual format (ai-edits.ts), added at the end of the answer. */
export interface Proposal { blocks: string; fixes: EditFix[] }

/** Chapters of crates/typhive-core/src/typst_guide.rs (a test checks that it is the same list). */
export const GUIDE_TOPICS = ["bases", "texte", "tableaux", "figures", "maths", "fonctions", "page", "titres", "bibliographie", "donnees", "modele"];

const MAX_READ = 24_000;
const MAX_HITS = 60;
/** Few results: shown with their neighbouring lines, in full, so that the AI does not have to open the file afterwards. */
const FULL_HITS = 8, AROUND = 3, MAX_FULL = 8_000;
const MAX_VIEWS = 4;
const MAX_WEB = 6;
/** Compilation trials in all: the first, then 3 corrections. What still does not compile is removed (AiPanel). */
const MAX_FIXES = 4;

const str = (v: unknown) => (typeof v === "string" ? v : "");
const int = (v: unknown) => { const n = Math.floor(Number(v)); return Number.isFinite(n) && n > 0 ? n : undefined; };
const schema = (properties: Record<string, object>, required: string[] = []) => ({ type: "object", properties, required });
const text = (description: string) => ({ type: "string", description });
const number = (description: string) => ({ type: "integer", description });

/** Requested lines of a text, cut if they are too long. */
function slice(name: string, whole: string, a: Record<string, unknown>): string {
  const lines = whole.split("\n");
  const from = int(a["from"]) ?? 1, to = Math.min(int(a["to"]) ?? lines.length, lines.length);
  let s = lines.slice(from - 1, to).join("\n");
  if (s.length > MAX_READ) {
    s = s.slice(0, MAX_READ);
    return `${name}, lignes ${from} à ${from + s.split("\n").length - 1} sur ${lines.length} (coupé : lis la suite avec from) :\n${s}`;
  }
  return `${name}${from > 1 || to < lines.length ? `, lignes ${from} à ${to} sur ${lines.length}` : ""} :\n${s}`;
}

/** A change → the block the panel can display, accept and undo. */
export function toBlock(c: { file: string; old: string; new: string; why: string }): string {
  const why = c.why.replace(/\s+/g, " ").trim().slice(0, 500);
  const part = (s: string) => (s ? s.replace(/\n$/, "") + "\n" : "");
  return `${why ? `Pourquoi : ${why}\n` : ""}<<<<<<< ${c.file}\n${part(c.old)}=======\n${part(c.new)}>>>>>>>`;
}
export interface Question { text: string; choices: string[] }
interface Change { file: string; old: string; new: string; why: string }
const MARKS = /^(?:<{7}|={7}|>{7})/m;

/** What the AI must send again after a refusal. */
const again = (kept: number) => (kept
  ? `Les ${kept} autre(s) modification(s) sont gardées telles quelles : rappelle propose_changes avec SEULEMENT celles qui sont en cause, corrigées, et ta réponse complète dans \`message\`.`
  : "Rien n'est gardé : rappelle propose_changes avec TOUTES les modifications.");

export function makeTools(x: ToolEnv): { tools: AgentTool[]; proposal: () => Proposal | null; /** Corrections still allowed. */ left: () => number; /** Question asked to the user, with its suggested answers. */ question: () => Question | null } {
  let proposal: Proposal | null = null;
  let overlay: Record<string, string> = {};
  let question: Question | null = null;
  let fails = 0, views = 0, visits = 0;
  /** Flawless changes of a refused call: the AI only sends the others again (rewriting everything took up to a minute). */
  let kept: Change[] = [];
  let tryIt: ((changed: Record<string, string>) => Promise<Verdict>) | null = null;
  const request = (o: Record<string, string>): CompileRequest => ({ root: x.root, main: x.main!, overlay: { ...x.unsaved, ...o } });

  /** Accesses already requested during this question: a refusal is never asked again. */
  const answers = new Map<string, Promise<boolean>>();
  const permit = (key: string, what: string): Promise<boolean> => {
    if (!answers.has(key)) answers.set(key, x.ask ? x.ask(what).catch(() => false) : Promise.resolve(false));
    return answers.get(key)!;
  };
  const pastOk = async () => {
    if (!x.pastAllowed && !(await permit("versions", x.t("lire les anciennes versions (Git) de ce projet")))) throw new Error("l'utilisateur a refusé l'accès aux anciennes versions. N'insiste pas : continue sans, et dis ce qui te manque.");
  };
  /** File of an old version: allowed, or deleted since (it is then in no list). */
  const pastFile = async (raw: unknown): Promise<string> => {
    const f = cleanPath(str(raw)) ?? "";
    if (!f || !isReadable(f)) throw new Error(`« ${str(raw)} » n'est pas un fichier texte du projet.`);
    const now = matchPath(f, x.files);
    if (x.files.includes(now)) return allowed(now);
    if (!(await permit(`past ${f}`, x.t("lire « {file} », qui a été supprimé", { file: f })))) throw new Error(`l'utilisateur a refusé l'accès à « ${f} ». N'insiste pas.`);
    return f;
  };

  const allowed = async (raw: unknown): Promise<string> => {
    // The AI searched a long time for an attached PDF: its pages are in the discussion, or nowhere.
    if (/\.(?:pdf|png|jpe?g|webp|gif)$/i.test(str(raw).trim())) {
      throw new Error(`« ${str(raw)} » n'est pas un fichier texte : aucun outil ne le lit. Une pièce jointe est déjà dans la question, avec ses commentaires : utilise-la. Si tu ne la vois pas, ne la cherche pas dans le projet : dis tout de suite à l'utilisateur de la joindre avec 📎.`);
    }
    const f = matchPath(cleanPath(str(raw)) ?? "", x.files);
    if (!f || !x.files.includes(f)) throw new Error(`le fichier « ${str(raw)} » n'existe pas. Fichiers lisibles : ${x.readable.slice(0, 80).join(", ")}`);
    if (!x.readable.includes(f)) {
      if (!isReadable(f)) throw new Error(`« ${f} » n'est pas un fichier texte.`);
      if (!(await permit(f, x.t("lire et modifier « {file} »", { file: f })))) throw new Error(`l'utilisateur n'a pas permis de lire « ${f} ». N'insiste pas : continue sans, et dis-lui ce qui te manque (il peut le cocher en bas du panneau).`);
      if (!x.readable.includes(f)) x.readable.push(f);
    }
    return f;
  };
  const content = async (f: string) => {
    const s = await x.read(f);
    if (s === null) throw new Error(`« ${f} » est illisible.`);
    return s;
  };

  async function propose(args: Record<string, unknown>): Promise<string | ToolResult> {
    const message = str(args["message"]).trim();
    // Its answer would mention a removed correction: it writes another one, without redoing anything.
    const ready = (s: string) => (useless.length ? `${s}\n${useless.map(nth).join(", ")} : retirée(s), le fichier contient déjà ce texte (la faute n'existe pas). Ne rappelle pas propose_changes : réponds maintenant à l'utilisateur en une à trois phrases, sans parler de ces corrections retirées.`
      : message ? { text: s, done: message } : s);
    if (x.readOnly) throw new Error("ce projet est en lecture seule : aucune modification n'est possible. Dis-le à l'utilisateur.");
    const list = readChanges(args["changes"]);
    if (!list.length && typeof args["changes"] === "string" && args["changes"].trim()) throw new Error("`changes` est illisible : dans une valeur, écris \\\" pour chaque guillemet et \\n pour chaque retour à la ligne. Refais exactement les mêmes modifications, sans refaire l'analyse.");
    if (!list.length) throw new Error("`changes` est vide : donne au moins une modification { file, old, new, why }.");
    const fresh: Change[] = list.map((c) => ({ file: cleanPath(str(c["file"])) ?? "", old: str(c["old"]).replace(/\r\n/g, "\n"), new: str(c["new"]).replace(/\r\n/g, "\n"), why: str(c["why"]) }));
    const waiting = kept;
    kept = [];
    const bad: string[] = [], wrong = new Set<Change>();
    /** Refusal: what is good is kept, and the AI knows what to send again. */
    const refuse = (all: Change[]): never => {
      kept = all.filter((c) => !wrong.has(c));
      throw new Error(`${bad.join("\n")}\n${again(kept.length)}`);
    };
    fresh.forEach((c, i) => {
      const say = (s: string) => { wrong.add(c); bad.push(`modification ${i + 1} : ${s}`); };
      if (!c.file) return say(`chemin refusé (« ${str(list[i]!["file"])} »).`);
      // Creation: never redirected to a file of the same name stored elsewhere.
      c.file = c.old.trim() ? matchPath(c.file, x.files) : samePath(c.file, x.files);
      if (x.files.includes(c.file) && !x.readable.includes(c.file)) return say(isReadable(c.file) ? `l'utilisateur n'a pas permis de toucher à « ${c.file} » : lis-le d'abord avec read_file, l'accès lui sera demandé.` : `« ${c.file} » n'est pas un fichier texte.`);
      if (!isReadable(c.file)) return say(`« ${c.file} » n'est pas un fichier texte.`);
      if (!x.files.includes(c.file) && c.old.trim()) return say(`« ${c.file} » n'existe pas. Pour le créer, laisse \`old\` vide.`);
      if (!c.old.trim() && !c.new.trim()) return say("`old` et `new` sont vides.");
      if (MARKS.test(c.old) || MARKS.test(c.new)) return say("une ligne ne peut pas commencer par <<<<<<<, ======= ou >>>>>>>.");
      if (c.old === c.new) say("`old` et `new` sont identiques.");
    });
    if (bad.length) refuse([...waiting, ...fresh]);

    // A change sent again replaces the one that was kept at the same place.
    const spot = async (c: Change) => { const s = c.old.trim() && x.files.includes(c.file) ? locate(await content(c.file), c.old) : "missing"; return typeof s === "string" ? null : s; };
    const spots = await Promise.all(fresh.map(spot));
    const still: Change[] = [];
    for (const k of waiting) {
      const a = await spot(k);
      if (!fresh.some((c, i) => c.file === k.file && (c.old === k.old || (!!a && !!spots[i] && a.from < spots[i]!.to && spots[i]!.from < a.to)))) still.push(k);
    }
    const changes = [...still, ...fresh];
    const nth = (i: number) => (i < still.length ? `modification gardée de « ${changes[i]!.file} »` : `modification ${i - still.length + 1}`);

    const fixed = await correctEdits(changes.map(toBlock).join("\n\n"), x.readable, x.read);
    let edits = parseEdits(fixed.content).edits;
    if (edits.length !== changes.length) throw new Error(`une modification n'a pas pu être lue.\n${again(0)}`);
    const texts: Record<string, string> = {};
    const useless: number[] = [];
    const no = (i: number, s: string) => { wrong.add(changes[i]!); bad.push(`${nth(i)} : ${s}`); };
    for (const [i, e] of edits.entries()) {
      const cur = texts[e.file] ?? (x.files.includes(e.file) ? await content(e.file) : null);
      // A "backwards" passage would be added at the end of the file: here, we prefer the AI to copy it correctly.
      const reversed = fixed.fixes.some((f) => f.edit === i && f.kind === "reversed");
      const where = cur !== null && e.search.trim() ? locate(cur, e.search) : null;
      if (cur !== null && alreadyThere(cur, e)) { useless.push(i); wrong.add(changes[i]!); continue; }
      if (reversed || where === "missing") {
        const near = cur === null ? null : closest(cur, e.search);
        no(i, `\`old\` est introuvable dans « ${e.file} ». ${near ? `Voici le texte exact à cet endroit, recopie \`old\` depuis lui sans relire le fichier :\n${near}\n` : "Relis le fichier et recopie le passage exactement."}`);
        continue;
      }
      if (where === "ambiguous") { no(i, `\`old\` est présent plusieurs fois dans « ${e.file} ». Ajoute une ligne avant ou après.`); continue; }
      const r = applyEdit(cur, e);
      if (r.ok) texts[e.file] = r.text; else no(i, `impossible à placer dans « ${e.file} ».`);
    }
    if (!bad.length && useless.length === edits.length) throw new Error("inutile : ces fichiers contiennent déjà ton texte `new`. Ces fautes n'existent pas : ne propose rien pour elles, et dis que le texte est déjà correct.");
    if (bad.length) {
      // After a few attempts, it is shown anyway: the user will see which one cannot be placed.
      if (++fails >= MAX_FIXES) proposal = { blocks: fixed.content, fixes: fixed.fixes };
      refuse(changes);
    }
    // Made-up mistakes: removed, without having the other changes redone.
    if (useless.length) {
      fixed.content = removeEdits(fixed.content, useless);
      fixed.fixes = fixed.fixes.filter((f) => !useless.includes(f.edit)).map((f) => ({ ...f, edit: f.edit - useless.filter((u) => u < f.edit).length }));
    }
    const live = changes.filter((_, i) => !useless.includes(i));
    edits = edits.filter((_, i) => !useless.includes(i));
    proposal = { blocks: fixed.content, fixes: fixed.fixes };
    overlay = texts;
    const ok = `${edits.length} modification(s) prête(s) : l'utilisateur les verra avec ta réponse et décidera.`;
    if (!x.main) return ready(ok);
    tryIt ??= makeTrial({ root: x.root, main: x.main, unsaved: x.unsaved, compile: x.compile });
    const v = await tryIt(texts);
    const errs = v.errors;
    if (!errs.length) {
      if (v.sure) return ready(`${ok} Le document compile avec elles.`);
      if (!v.old.length) return ready(`${ok} Mais rien dans le document n'utilise encore un de ces fichiers : la compilation ne prouve rien pour lui. Ne dis pas que tout compile.`);
      return `${ok} Mais le document avait déjà une erreur, toujours là, et il ne compile donc pas :\n${v.old.slice(0, 6).map((d) => describeError(d, x.main!)).join("\n")}\nSi la demande s'y rapporte, corrige-la aussi (rappelle propose_changes avec TOUTES les modifications) ; sinon, signale-la à l'utilisateur.`;
    }
    const shown = errs.slice(0, 6).map((d) => describeError(d, x.main!) + (d.hints.length ? ` (${d.hints.join(" ; ")})` : "")).join("\n");
    if (++fails >= MAX_FIXES) return `${ok} Mais il reste une erreur de compilation :\n${shown}\nLes modifications qui empêchent de compiler ne seront PAS montrées à l'utilisateur. N'essaie plus : réponds en disant clairement à l'utilisateur ce qui ne marche pas.`;
    // All the errors are in the text of certain changes: the others do not have to be sent again.
    const guilty = new Set<number>();
    const placed = errs.every((d) => {
      const f = d.file ?? x.main!;
      const at = edits.flatMap((e, i) => {
        const p = e.file === f && e.replace.trim() ? locate(texts[f]!, e.replace) : "missing";
        if (typeof p === "string") return [];
        const from = texts[f]!.slice(0, p.from).split("\n").length;
        return d.line >= from && d.line <= from + texts[f]!.slice(p.from, p.to).split("\n").length - 1 ? [i] : [];
      });
      at.forEach((i) => guilty.add(i));
      return at.length > 0;
    });
    kept = placed ? live.filter((_, i) => !guilty.has(i)) : [];
    const which = kept.length ? `\nEn cause : ${[...guilty].map((i) => `celle de « ${edits[i]!.file} » qui commence par « ${edits[i]!.replace.trim().split("\n")[0]!.slice(0, 60)} »`).join(" ; ")}.` : "";
    return `${FAILED}${BREAKS} :\n${shown}${which}\nSi la cause n'est pas évidente, lis le chapitre utile de typst_guide ou la documentation de la fonction (typst_docs). ${again(kept.length)}`;
  }

  const visit = (): NonNullable<ToolEnv["web"]> => {
    if (++visits > MAX_WEB) throw new Error("tu as assez cherché sur internet pour cette question : réponds avec ce que tu sais.");
    return x.web!;
  };
  const web: AgentTool[] = [
    {
      name: "web_search",
      description: "Cherche sur internet dans les guides officiels de Typst et le « Typst Examples Book » (des centaines d'exemples). Pour une méthode que typst_guide et typst_docs ne donnent pas, ou avant de dire qu'une chose est impossible.",
      parameters: schema({ query: text("Deux à quatre mots en anglais, sans rien de personnel ni du projet") }, ["query"]),
      label: (a) => x.t("Cherche sur internet : {query}", { query: str(a["query"]).slice(0, 60) }),
      run: async (a) => visit().search(str(a["query"])),
    },
    {
      name: "web_read",
      description: "Lit une page internet. Sans demander : https://typst.app/docs/ (documentation officielle), https://typst.app/universe/package/NOM/ (mode d'emploi d'un paquet), https://sitandr.github.io/typst-examples-book/book/ (exemples), https://forum.typst.app/t/… Tout autre site : l'utilisateur doit accepter, seulement si c'est nécessaire.",
      parameters: schema({ url: text("Adresse complète, en https"), part: number("Partie de la page, si elle est coupée (facultatif)") }, ["url"]),
      label: (a) => x.t("Lit une page internet : {url}", { url: str(a["url"]).slice(0, 80) }),
      run: async (a) => {
        const go = visit().read, part = int(a["part"]) ?? 1;
        const r = await go(str(a["url"]), part, false);
        if (!r.ask) return r.text;
        if (!(await permit(`web ${r.ask}`, x.t("lire la page internet « {url} »", { url: r.ask })))) throw new Error(`l'utilisateur a refusé la page « ${r.ask} ». N'insiste pas : continue sans.`);
        return (await go(r.ask, part, true)).text;
      },
    },
  ];

  const tools: AgentTool[] = [
    ...(x.web ? web : []),
    {
      name: "read_file",
      description: "Lit un fichier texte du projet (version actuelle, même non enregistrée). Les fichiers déjà donnés dans les consignes sont inutiles à relire.",
      parameters: schema({ path: text("Chemin depuis la racine du projet"), from: number("Première ligne (facultatif)"), to: number("Dernière ligne (facultatif)") }, ["path"]),
      label: (a) => x.t("Lit « {file} »", { file: str(a["path"]) }),
      run: async (a) => {
        const f = await allowed(a["path"]);
        return slice(f, await content(f), a);
      },
    },
    {
      name: "search_project",
      description: "Cherche un mot ou un bout de code dans les fichiers lisibles du projet (majuscules ignorées). Peu de résultats : ils sont donnés avec les lignes autour, en texte exact (inutile d'ouvrir le fichier ensuite). Plusieurs mots en une fois : sépare-les par |.",
      parameters: schema({ query: text("Texte cherché, tel quel ; ou plusieurs, séparés par |") }, ["query"]),
      label: (a) => x.t("Cherche « {query} » dans le projet", { query: str(a["query"]).slice(0, 60) }),
      run: async (a) => {
        const q = str(a["query"]).trim().toLowerCase();
        if (!q) throw new Error("`query` est vide.");
        const find = async (all: string[]) => {
          const hits: { f: string; i: number; lines: string[] }[] = [];
          for (const f of x.readable) {
            const s = await x.read(f);
            if (s === null || !all.some((w) => s.toLowerCase().includes(w))) continue;
            const lines = s.replace(/\r/g, "").split("\n");
            lines.forEach((l, i) => { if (all.some((w) => l.toLowerCase().includes(w))) hits.push({ f, i, lines }); });
            if (hits.length > MAX_HITS) break;
          }
          return hits;
        };
        // As is first: "|" may be part of the code searched for.
        let hits = await find([q]);
        const parts = q.split("|").map((w) => w.trim()).filter(Boolean);
        if (!hits.length && parts.length > 1) hits = await find(parts);
        if (!hits.length) return "Aucun résultat dans les fichiers lisibles.";
        if (hits.length <= FULL_HITS) {
          const blocks: { f: string; from: number; to: number; lines: string[] }[] = [];
          for (const h of hits) {
            const from = Math.max(0, h.i - AROUND), to = Math.min(h.lines.length, h.i + AROUND + 1), b = blocks.at(-1);
            if (b && b.f === h.f && from <= b.to) b.to = to; else blocks.push({ f: h.f, from, to, lines: h.lines });
          }
          const full = `${hits.length} résultat(s) : ${hits.map((h) => `${h.f}:${h.i + 1}`).join(", ")}\n${blocks.map((b) => `\n${b.f}, lignes ${b.from + 1} à ${b.to} sur ${b.lines.length} (texte exact) :\n${b.lines.slice(b.from, b.to).join("\n")}`).join("\n")}`;
          if (full.length <= MAX_FULL) return full;
        }
        const list = hits.slice(0, MAX_HITS).map((h) => `${h.f}:${h.i + 1} : ${h.lines[h.i]!.trim().slice(0, 200)}`).join("\n");
        return hits.length > MAX_HITS ? `${list}\n(et d'autres : précise la recherche)` : list;
      },
    },
    {
      name: "list_versions",
      description: "Anciennes versions enregistrées du projet (Git), de la plus récente à la plus ancienne : numéro, date, auteur, titre. Avec path : seulement celles qui ont changé ce fichier (même supprimé depuis). Seulement si la demande parle du passé.",
      parameters: schema({ path: text("Chemin du fichier (facultatif)") }),
      label: () => x.t("Regarde les anciennes versions"),
      run: async (a) => {
        if (!x.versions) throw new Error("ce projet n'a pas d'anciennes versions.");
        await pastOk();
        const f = str(a["path"]).trim() ? await pastFile(a["path"]) : undefined;
        const l = await x.versions(f).catch(() => [] as Commit[]);
        return l.length ? l.slice(0, 40).map((c) => `${c.short} | ${c.date} | ${c.author} | ${c.subject}`).join("\n") : `Aucune version enregistrée${f ? ` de « ${f} »` : ""}.`;
      },
    },
    {
      name: "read_version",
      description: "Lit un fichier tel qu'il était dans une ancienne version (numéro donné par list_versions). Pour remettre un ancien passage, propose-le ensuite avec propose_changes.",
      parameters: schema({ path: text("Chemin depuis la racine du projet"), version: text("Numéro de la version"), from: number("Première ligne (facultatif)"), to: number("Dernière ligne (facultatif)") }, ["path", "version"]),
      label: (a) => x.t("Lit une ancienne version de « {file} »", { file: str(a["path"]) }),
      run: async (a) => {
        const v = str(a["version"]).trim();
        if (!/^[0-9a-f]{4,40}$/i.test(v)) throw new Error("`version` doit être un numéro donné par list_versions.");
        if (!x.fileAt) throw new Error("ce projet n'a pas d'anciennes versions.");
        await pastOk();
        const f = await pastFile(a["path"]);
        const old = await x.fileAt(v, f).catch(() => { throw new Error(`« ${f} » n'existe pas dans la version ${v} : regarde list_versions avec ce fichier.`); });
        return slice(`${f} (ANCIENNE version ${v}, pas le texte actuel)`, old.replace(/\r\n/g, "\n"), a);
      },
    },
    {
      name: "typst_guide",
      description: "Comment coder en Typst : règles et exemples qui compilent, par sujet. À lire AVANT d'écrire du code sur ce sujet.",
      parameters: schema({ topic: { type: "string", enum: GUIDE_TOPICS, description: "Chapitre" } }, ["topic"]),
      label: (a) => x.t("Lit le guide Typst : {topic}", { topic: str(a["topic"]).slice(0, 40) }),
      run: (a) => x.guide(str(a["topic"])),
    },
    {
      name: "typst_docs",
      description: "Documentation officielle de la version de Typst installée : donne un nom exact (« table », « table.cell », « calc.max »), ou des mots en anglais pour chercher.",
      parameters: schema({ query: text("Nom de fonction, ou mots en anglais") }, ["query"]),
      label: (a) => x.t("Consulte la documentation de Typst : {query}", { query: str(a["query"]).slice(0, 60) }),
      run: async (a) => (await x.docs(str(a["query"]))) ?? "Rien trouvé : essaie un autre nom, ou des mots en anglais.",
    },
    {
      name: "get_outline",
      description: "Plan du document : titres avec leur fichier et leur ligne.",
      parameters: schema({}),
      label: () => x.t("Regarde le plan du document"),
      run: async () => {
        const l = (await x.outline()).filter((h) => x.readable.includes(h.file));
        return l.length ? l.slice(0, 200).map((h) => `${"=".repeat(h.level)} ${h.title} (${h.file}:${h.line})`).join("\n") : "Aucun titre.";
      },
    },
    {
      name: "list_references",
      description: "Sources de la bibliographie (@clé) et étiquettes (<nom>) qui existent vraiment dans le projet.",
      parameters: schema({}),
      label: () => x.t("Regarde les sources et les étiquettes du projet"),
      run: async () => {
        const r = await x.refs();
        const entries = (r?.entries ?? []).filter((e) => x.readable.includes(e.file)).slice(0, 200).map((e) => `@${e.key} : ${e.title}${e.authors ? `, ${e.authors}` : ""}${e.year ? ` (${e.year})` : ""}`);
        const labels = (r?.labels ?? []).filter(([, f]) => x.readable.includes(f)).slice(0, 200).map(([n, f, l]) => `<${n}> (${f}:${l})`);
        return `Sources :\n${entries.join("\n") || "aucune"}\n\nÉtiquettes :\n${labels.join("\n") || "aucune"}`;
      },
    },
    {
      name: "propose_changes",
      description: "Propose des modifications de fichiers à l'utilisateur, qui les accepte ou les refuse. Donne-les TOUTES dans un seul appel. Après un refus, ne renvoie que ce qui t'est demandé ; après une réussite, un nouvel appel remplace tout. Le document est compilé avec elles et toute nouvelle erreur t'est renvoyée.",
      parameters: schema({ changes: { type: "array", description: "Les modifications", items: schema({
        file: text("Chemin depuis la racine du projet"),
        old: text("Passage actuel, recopié exactement, présent une seule fois (vide : ajoute à la fin du fichier, ou crée le fichier)"),
        new: text("Texte qui le remplace (vide : supprime le passage)"),
        why: text("Pourquoi, en une phrase simple pour l'utilisateur"),
      }, ["file", "old", "new", "why"]) },
        message: text("Ta réponse à l'utilisateur, en une à trois phrases. Si tout compile, elle est envoyée et la question est terminée (vide : tu dois encore vérifier quelque chose)") }, ["changes", "message"]),
      label: () => x.t("Prépare ses modifications et les essaie"),
      run: propose,
    },
    {
      name: "view_page",
      description: "Image d'une page du document compilé. proposal: true montre la page avec tes modifications proposées.",
      parameters: schema({ page: number("Numéro de page, à partir de 1"), proposal: { type: "boolean", description: "Avec les modifications proposées" } }, ["page"]),
      label: (a) => x.t("Regarde la page {n}", { n: String(int(a["page"]) ?? 1) }),
      run: async (a) => {
        if (!x.main) throw new Error("aucun fichier principal : rien à afficher.");
        if (views >= MAX_VIEWS) throw new Error("tu as déjà regardé assez de pages pour cette question.");
        const page = int(a["page"]) ?? 1, changed = a["proposal"] === true && !!proposal;
        const [png, total] = await x.pageImage(request(changed ? overlay : {}), page);
        views++;
        return { text: `Page ${page} sur ${total}${changed ? ", avec tes modifications" : ""} : image jointe après les résultats.`, images: [png] };
      },
    },
  ];
  // They have just answered a question: the AI works, instead of asking another.
  if (x.mayAsk) tools.unshift({
    name: "ask_user",
    description: "Pose UNE question courte à l'utilisateur, avec 2 à 4 réponses toutes prêtes qu'il choisit d'un clic. Termine ton tour : il répond, puis tu fais le travail. À appeler en premier, avant de lire ou de chercher, quand la demande est vague ou peut vouloir dire des choses très différentes. Jamais pour une demande claire, ni pour demander la permission.",
    parameters: schema({
      question: text("La question, une phrase simple, sans jargon"),
      choices: { type: "array", items: { type: "string" }, description: "2 à 4 réponses courtes et concrètes, bien différentes ; la meilleure à ton avis en premier" },
    }, ["question", "choices"]),
    label: () => x.t("Vous demande une précision"),
    run: async (a) => {
      if (proposal) throw new Error("tes modifications sont déjà prêtes : réponds à l'utilisateur au lieu de poser une question.");
      const q = str(a["question"]).trim().slice(0, 400);
      const list = Array.isArray(a["choices"]) ? a["choices"] : [];
      const choices = [...new Set(list.filter((c): c is string => typeof c === "string").map((c) => c.replace(/\s+/g, " ").trim().slice(0, 120)).filter(Boolean))].slice(0, 4);
      if (!q) throw new Error("`question` est vide.");
      if (choices.length < 2) throw new Error("`choices` doit contenir 2 à 4 réponses différentes.");
      question = { text: q, choices };
      return { text: "Question posée.", done: q };
    },
  });
  return { tools, question: () => question, proposal: () => proposal, left: () => MAX_FIXES - Math.max(1, fails) };
}

/** Final answer stored in the discussion: the text, then the changes in the usual format. */
export const withProposal = (textOut: string, p: Proposal | null, fallback: string) => (p ? `${textOut || fallback}\n\n${p.blocks}` : textOut);
