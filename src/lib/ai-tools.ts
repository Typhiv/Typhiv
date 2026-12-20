// Outils de l'IA (voir ai-agent.ts). Aucun n'écrit dans le projet : `propose_changes` prépare des modifications que
// l'utilisateur accepte ou refuse. Seuls les fichiers permis par « Ce que l'IA peut lire » sont lisibles.
import { readChanges } from "./ai-loose";
import type { Commit, CompileOutput, CompileRequest, DocHeading, RefReport } from "../api";
import { describe as describeError, makeTrial, type Verdict } from "./ai-check";
import { FAILED, type AgentTool, type ToolResult } from "./ai-agent";
import { alreadyThere, applyEdit, cleanPath, correctEdits, locate, matchPath, parseEdits, samePath, type EditFix } from "./ai-edits";
import { isReadable } from "./ai";

export interface ToolEnv {
  root: string;
  main: string | null;
  /** Tous les fichiers du projet, et ceux que l'IA a le droit de lire. */
  files: string[];
  readable: string[];
  unsaved: Record<string, string>;
  readOnly: boolean;
  /** Texte actuel (non enregistré compris) ; null : illisible. */
  read: (file: string) => Promise<string | null>;
  compile: (r: CompileRequest) => Promise<CompileOutput>;
  pageImage: (r: CompileRequest, page: number) => Promise<[string, number]>;
  docs: (query: string) => Promise<string | null>;
  guide: (topic: string) => Promise<string>;
  /** Internet (préférence `aiWeb`) ; absent : réglage décoché ou pas de connexion, l'IA n'a pas ces outils. */
  web?: { search: (query: string) => Promise<string>; read: (url: string, part: number, allowed: boolean) => Promise<{ ask: string | null; text: string }> };
  refs: () => Promise<RefReport | undefined>;
  outline: () => Promise<DocHeading[]>;
  /**
   * Demande à l'utilisateur un accès pour cette question (`what` : phrase déjà traduite). Absent : toujours refusé.
   */
  ask?: (what: string) => Promise<boolean>;
  /** L'utilisateur a parlé lui-même d'anciennes versions : pas besoin de redemander. */
  pastAllowed?: boolean;
  versions?: (file?: string) => Promise<Commit[]>;
  fileAt?: (version: string, file: string) => Promise<string>;
  t: (fr: string, vars?: Record<string, string>) => string;
}
/** Proposition en attente : blocs au format habituel (ai-edits.ts), ajoutés à la fin de la réponse. */
export interface Proposal { blocks: string; fixes: EditFix[] }

/** Chapitres de crates/typhive-core/src/typst_guide.rs (un test vérifie que c'est la même liste). */
export const GUIDE_TOPICS = ["bases", "texte", "tableaux", "figures", "maths", "fonctions", "page", "titres", "bibliographie", "donnees", "modele"];

const MAX_READ = 24_000;
const MAX_HITS = 60;
const MAX_VIEWS = 4;
const MAX_WEB = 6;
/** Essais de compilation en tout : le premier, puis 3 corrections. Ce qui ne compile toujours pas est retiré (AiPanel). */
const MAX_FIXES = 4;

const str = (v: unknown) => (typeof v === "string" ? v : "");
const int = (v: unknown) => { const n = Math.floor(Number(v)); return Number.isFinite(n) && n > 0 ? n : undefined; };
const schema = (properties: Record<string, object>, required: string[] = []) => ({ type: "object", properties, required });
const text = (description: string) => ({ type: "string", description });
const number = (description: string) => ({ type: "integer", description });

/** Lignes demandées d'un texte, coupées si elles sont trop longues. */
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

/** Une modification → le bloc que le panneau sait afficher, accepter et annuler. */
export function toBlock(c: { file: string; old: string; new: string; why: string }): string {
  const why = c.why.replace(/\s+/g, " ").trim().slice(0, 500);
  const part = (s: string) => (s ? s.replace(/\n$/, "") + "\n" : "");
  return `${why ? `Pourquoi : ${why}\n` : ""}<<<<<<< ${c.file}\n${part(c.old)}=======\n${part(c.new)}>>>>>>>`;
}
const MARKS = /^(?:<{7}|={7}|>{7})/m;

export function makeTools(x: ToolEnv): { tools: AgentTool[]; proposal: () => Proposal | null; /** Corrections encore permises. */ left: () => number } {
  let proposal: Proposal | null = null;
  let overlay: Record<string, string> = {};
  let fails = 0, views = 0, visits = 0;
  let tryIt: ((changed: Record<string, string>) => Promise<Verdict>) | null = null;
  const request = (o: Record<string, string>): CompileRequest => ({ root: x.root, main: x.main!, overlay: { ...x.unsaved, ...o } });

  /** Accès déjà demandés pendant cette question : un refus n'est jamais redemandé. */
  const answers = new Map<string, Promise<boolean>>();
  const permit = (key: string, what: string): Promise<boolean> => {
    if (!answers.has(key)) answers.set(key, x.ask ? x.ask(what).catch(() => false) : Promise.resolve(false));
    return answers.get(key)!;
  };
  const pastOk = async () => {
    if (!x.pastAllowed && !(await permit("versions", x.t("lire les anciennes versions (Git) de ce projet")))) throw new Error("l'utilisateur a refusé l'accès aux anciennes versions. N'insiste pas : continue sans, et dis ce qui te manque.");
  };
  /** Fichier d'une ancienne version : permis, ou supprimé depuis (il n'est alors dans aucune liste). */
  const pastFile = async (raw: unknown): Promise<string> => {
    const f = cleanPath(str(raw)) ?? "";
    if (!f || !isReadable(f)) throw new Error(`« ${str(raw)} » n'est pas un fichier texte du projet.`);
    const now = matchPath(f, x.files);
    if (x.files.includes(now)) return allowed(now);
    if (!(await permit(`past ${f}`, x.t("lire « {file} », qui a été supprimé", { file: f })))) throw new Error(`l'utilisateur a refusé l'accès à « ${f} ». N'insiste pas.`);
    return f;
  };

  const allowed = async (raw: unknown): Promise<string> => {
    // L'IA cherchait longtemps un PDF joint : ses pages sont dans la discussion, ou nulle part.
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
    const ready = (s: string) => (message ? { text: s, done: message } : s);
    if (x.readOnly) throw new Error("ce projet est en lecture seule : aucune modification n'est possible. Dis-le à l'utilisateur.");
    const list = readChanges(args["changes"]);
    if (!list.length && typeof args["changes"] === "string" && args["changes"].trim()) throw new Error("`changes` est illisible : dans une valeur, écris \\\" pour chaque guillemet et \\n pour chaque retour à la ligne. Refais exactement les mêmes modifications, sans refaire l'analyse.");
    if (!list.length) throw new Error("`changes` est vide : donne au moins une modification { file, old, new, why }.");
    const changes = list.map((c) => ({ file: cleanPath(str(c["file"])) ?? "", old: str(c["old"]).replace(/\r\n/g, "\n"), new: str(c["new"]).replace(/\r\n/g, "\n"), why: str(c["why"]) }));
    const bad: string[] = [];
    changes.forEach((c, i) => {
      const say = (s: string) => bad.push(`modification ${i + 1} : ${s}`);
      if (!c.file) return say(`chemin refusé (« ${str(list[i]!["file"])} »).`);
      // Création : jamais redirigée vers un fichier du même nom rangé ailleurs.
      c.file = c.old.trim() ? matchPath(c.file, x.files) : samePath(c.file, x.files);
      if (x.files.includes(c.file) && !x.readable.includes(c.file)) return say(isReadable(c.file) ? `l'utilisateur n'a pas permis de toucher à « ${c.file} » : lis-le d'abord avec read_file, l'accès lui sera demandé.` : `« ${c.file} » n'est pas un fichier texte.`);
      if (!isReadable(c.file)) return say(`« ${c.file} » n'est pas un fichier texte.`);
      if (!x.files.includes(c.file) && c.old.trim()) return say(`« ${c.file} » n'existe pas. Pour le créer, laisse \`old\` vide.`);
      if (!c.old.trim() && !c.new.trim()) return say("`old` et `new` sont vides.");
      if (MARKS.test(c.old) || MARKS.test(c.new)) return say("une ligne ne peut pas commencer par <<<<<<<, ======= ou >>>>>>>.");
      if (c.old === c.new) say("`old` et `new` sont identiques.");
    });
    if (bad.length) throw new Error(bad.join("\n"));

    const fixed = await correctEdits(changes.map(toBlock).join("\n\n"), x.readable, x.read);
    const edits = parseEdits(fixed.content).edits;
    const texts: Record<string, string> = {};
    for (const [i, e] of edits.entries()) {
      const cur = texts[e.file] ?? (x.files.includes(e.file) ? await content(e.file) : null);
      // Un passage « à l'envers » serait ajouté à la fin du fichier : ici, on préfère que l'IA le recopie correctement.
      const reversed = fixed.fixes.some((f) => f.edit === i && f.kind === "reversed");
      const where = cur !== null && e.search.trim() ? locate(cur, e.search) : null;
      if (cur !== null && alreadyThere(cur, e)) { bad.push(`modification ${i + 1} : inutile, « ${e.file} » contient déjà ton texte \`new\`. Retire-la (la faute n'existe pas) ; s'il ne reste rien, dis que le texte est déjà correct.`); continue; }
      if (reversed || where === "missing") { bad.push(`modification ${i + 1} : \`old\` est introuvable dans « ${e.file} ». Relis le fichier et recopie le passage exactement.`); continue; }
      if (where === "ambiguous") { bad.push(`modification ${i + 1} : \`old\` est présent plusieurs fois dans « ${e.file} ». Ajoute une ligne avant ou après.`); continue; }
      const r = applyEdit(cur, e);
      if (r.ok) texts[e.file] = r.text; else bad.push(`modification ${i + 1} : impossible à placer dans « ${e.file} ».`);
    }
    if (edits.length !== changes.length) bad.push("une modification n'a pas pu être lue.");
    if (bad.length) {
      // Au bout de quelques essais, on la montre quand même : l'utilisateur verra laquelle ne peut pas être placée.
      if (++fails >= MAX_FIXES) proposal = { blocks: fixed.content, fixes: fixed.fixes };
      throw new Error(`${bad.join("\n")}\nRien n'a été proposé : rappelle propose_changes avec TOUTES les modifications.`);
    }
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
    return `${FAILED}avec ces modifications, le document ne compile plus :\n${shown}\nLis le chapitre utile de typst_guide ou la documentation de la fonction (typst_docs), corrige, et rappelle propose_changes avec TOUTES les modifications (l'appel remplace celui-ci).`;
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
      description: "Cherche un mot ou un bout de code dans les fichiers lisibles du projet (majuscules ignorées). Renvoie fichier:ligne : texte.",
      parameters: schema({ query: text("Texte cherché, tel quel") }, ["query"]),
      label: (a) => x.t("Cherche « {query} » dans le projet", { query: str(a["query"]).slice(0, 60) }),
      run: async (a) => {
        const q = str(a["query"]).trim().toLowerCase();
        if (!q) throw new Error("`query` est vide.");
        const hits: string[] = [];
        for (const f of x.readable) {
          const s = await x.read(f);
          if (s === null || !s.toLowerCase().includes(q)) continue;
          s.split("\n").forEach((l, i) => { if (l.toLowerCase().includes(q)) hits.push(`${f}:${i + 1} : ${l.trim().slice(0, 200)}`); });
          if (hits.length > MAX_HITS) return `${hits.slice(0, MAX_HITS).join("\n")}\n(et d'autres : précise la recherche)`;
        }
        return hits.length ? hits.join("\n") : "Aucun résultat dans les fichiers lisibles.";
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
      description: "Propose des modifications de fichiers à l'utilisateur, qui les accepte ou les refuse. Donne-les TOUTES dans un seul appel : un nouvel appel remplace le précédent. Le document est compilé avec elles et toute nouvelle erreur t'est renvoyée.",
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
  return { tools, proposal: () => proposal, left: () => MAX_FIXES - Math.max(1, fails) };
}

/** Réponse finale rangée dans la discussion : le texte, puis les modifications au format habituel. */
export const withProposal = (textOut: string, p: Proposal | null, fallback: string) => (p ? `${textOut || fallback}\n\n${p.blocks}` : textOut);
