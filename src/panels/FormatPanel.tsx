// Format panel: everything that can be inserted or laid out without knowing Typst.
import { explainSlides, formatCurrent, insertItem, itemTitle, setPref, settleCursor } from "../actions";
import { t } from "../i18n";
import { editors } from "../lib/bridge";
import { pretty } from "../lib/keymap";
import { SLASH_ITEMS } from "../lib/slash-menu";
import { MergePanel } from "../components/MergePanel";
import { SlideAlert } from "../components/SlideAlert";
import { cx } from "../components/ui";
import { looksLikeSlides } from "../lib/export-memory";
import { EFFECTS, transitionsOf } from "../lib/transitions";
import { getProject, toast, useStore, type Project } from "../store";

type Item = { label: string; sample: string; hint: string; title?: () => string; style?: string; run: (h: NonNullable<(typeof editors)[string]>, root: string) => void };

const wrap = (b: string, a: string, p: string) => (h: NonNullable<(typeof editors)[string]>) => h.wrap(b, a, p);

/** Everything the "/" menu offers that does not already have its button higher up: a single list, the two cannot diverge. */
const fromSlash = (group: "insert" | "slides"): Item[] =>
  SLASH_ITEMS.filter((i) => i.group === group).map((i) => ({ label: i.label, sample: i.sample!, hint: i.hint!, title: () => itemTitle(i), run: (_h, root) => insertItem(root, i.id) }));

/** German word too long for a button ("Durchgestrichen"): full width, rather than cut in the middle. */
const longWord = (label: string) => label.split(/\s/).some((w) => w.length > 14);

const GROUPS: { title: string; items: Item[] }[] = [
  {
    title: "Texte",
    items: [
      { label: "Gras", sample: "B", style: "font-weight:700", hint: "Met le texte sélectionné en gras", run: wrap("*", "*", "texte en gras") },
      { label: "Italique", sample: "I", style: "font-style:italic", hint: "Penche le texte", run: wrap("_", "_", "texte en italique") },
      { label: "Souligné", sample: "S", style: "text-decoration:underline", hint: "Souligne le texte", run: wrap("#underline[", "]", "texte souligné") },
      { label: "Barré", sample: "B", style: "text-decoration:line-through", hint: "Barre le texte", run: wrap("#strike[", "]", "texte barré") },
      { label: "Surligné", sample: "A", style: "background:#ffe066;color:#222;padding:0 3px", hint: "Surligne en jaune", run: wrap("#highlight[", "]", "texte surligné") },
      { label: "Exposant", sample: "x²", hint: "Petit texte en haut (m², 1er)", run: wrap("#super[", "]", "2") },
      { label: "Indice", sample: "x₂", hint: "Petit texte en bas (H₂O)", run: wrap("#sub[", "]", "2") },
      { label: "Couleur", sample: "A", style: "color:#e5484d;font-weight:700", hint: "Change la couleur du texte (red, blue, green…)", run: wrap("#text(fill: red)[", "]", "texte en couleur") },
      { label: "Code", sample: "</>", hint: "Texte à chasse fixe, pour du code", run: wrap("`", "`", "code") },
    ],
  },
  {
    title: "Titres",
    items: [1, 2, 3, 4].map((n) => ({
      label: `Titre ${n}`, sample: `H${n}`, style: "font-weight:700",
      hint: n === 1 ? "Grand titre de chapitre (= Titre)" : `Sous-titre de niveau ${n} (${"=".repeat(n)} Titre)`,
      run: (h) => h.linePrefix("=".repeat(n) + " "),
    })),
  },
  {
    title: "Listes et blocs",
    items: [
      { label: "Liste à puces", sample: "•", hint: "Chaque ligne sélectionnée devient une puce", run: (h) => h.linePrefix("- ") },
      { label: "Liste numérotée", sample: "1.", hint: "Chaque ligne sélectionnée est numérotée", run: (h) => h.linePrefix("+ ") },
      { label: "Citation", sample: "❝", hint: "Bloc de citation", run: wrap("#quote(block: true)[", "]", "texte cité") },
      { label: "Centrer", sample: "≡", hint: "Centre le texte", run: wrap("#align(center)[", "]", "texte centré") },
      { label: "Note de bas de page", sample: "¹", hint: "Petite note en bas de la page", run: wrap("#footnote[", "]", "texte de la note") },
      { label: "Ligne de séparation", sample: "―", hint: "Trait horizontal", run: (h) => h.insert("\n#line(length: 100%)\n") },
      { label: "Saut de page", sample: "⏎", hint: "Passe à la page suivante", run: (h) => h.insert("\n#pagebreak()\n") },
    ],
  },
  {
    title: "Insérer",
    items: [
      { label: "Lien", sample: "🔗", hint: "Lien cliquable vers un site", run: (h) => h.wrap('#link("https://")[', "]", "texte du lien") },
      ...fromSlash("insert"),
    ],
  },
  {
    title: "Présentation",
    items: fromSlash("slides"),
  },
];

/** What concerns the whole presentation, not the place of the cursor. */
function DeckTools({ root }: { root: string }) {
  const prefs = useStore((s) => s.settings.prefs), effects = transitionsOf(prefs);
  const open = (type: "slide-sorter" | "theme-picker") => {
    if (!looksLikeSlides(getProject(root)?.compile.pages ?? [])) return void explainSlides(root);
    useStore.setState({ modal: { type, root } });
  };
  return (
    <div className="mt-1 space-y-1">
      <div className="grid grid-cols-2 gap-1">
        <button className="flex items-center gap-1.5 rounded bg-raise px-1.5 py-1.5 text-left hover:bg-line" data-testid="open-themes" title={t("Couleurs, police, titres et bas de page de toute la présentation, avec l'aperçu avant de choisir")} onClick={() => open("theme-picker")}>
          <span className="grid h-6 w-7 shrink-0 place-items-center rounded bg-pane text-[13px]" data-no-i18n>🎨</span><span className="text-[12px] leading-tight">Thème</span></button>
        <button className="flex items-center gap-1.5 rounded bg-raise px-1.5 py-1.5 text-left hover:bg-line" data-testid="open-sorter" title={t("Toutes les diapositives en miniature : les déplacer, les copier, les cacher")} onClick={() => open("slide-sorter")}>
          <span className="grid h-6 w-7 shrink-0 place-items-center rounded bg-pane text-[13px]" data-no-i18n>▦</span><span className="min-w-0 break-words text-[12px] leading-tight">Trier les diapos</span></button>
      </div>
      {([["slideEffect", effects.slide, "Entre les diapositives", "Effet joué quand on passe d'une diapositive à l'autre, pendant la présentation et dans l'export web"],
        ["stepEffect", effects.step, "Points qui apparaissent", "Effet joué quand un point apparaît : le reste de la diapositive ne bouge pas"]] as const).map(([pref, value, label, hint]) => (
        <label key={pref} className="flex flex-wrap items-center justify-between gap-1.5 text-[12px]" title={t(hint)}><span>{t(label)}</span>
          <select className="w-32 px-1.5 py-1" value={value} data-testid={pref} onChange={(e) => void setPref(pref, e.target.value)}>{EFFECTS.map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}</select></label>
      ))}
      <SlideAlert root={root} className="block text-[12px]" />
    </div>
  );
}

/** Panel for beginners: formatting without knowing the Typst syntax. */
export function FormatPanel({ project }: { project: Project }) {
  const root = project.root;
  const slash = useStore((s) => s.settings.prefs["slashMenu"] !== false);
  const go = (it: Item) => {
    const h = editors[root];
    if (!h) return toast("info", "Ouvrez d'abord un fichier .typ pour mettre en forme.");
    if (!it.title) settleCursor(root); // the others do it themselves
    it.run(h, root);
  };
  return (
    <div className="space-y-4 px-3 pb-4">
      <MergePanel root={root} />
      <p className="text-[11px] text-dim">Sélectionnez du texte dans l'éditeur, puis cliquez. Sans sélection, un exemple est inséré : remplacez-le simplement.</p>
      {GROUPS.map((g) => (
        <div key={g.title}>
          <div className="mb-1 text-[11px] font-semibold uppercase text-dim">{g.title}</div>
          {g.title === "Insérer" && slash && <p className="mb-1 text-[11px] text-dim">Au clavier : tapez « / » dans le texte, tout y est aussi.</p>}
          <div className="grid grid-flow-row-dense grid-cols-2 gap-1">
            {g.items.map((it) => (
              <button key={it.label} title={it.title?.() ?? it.hint} onMouseDown={(e) => e.preventDefault()} onClick={() => go(it)} className={cx("flex items-center gap-1.5 rounded bg-raise px-1.5 py-1.5 text-left hover:bg-line", longWord(t(it.label)) && "col-span-2")}>
                <span className="grid h-6 w-7 shrink-0 place-items-center rounded bg-pane text-[13px]" style={it.style ? Object.fromEntries(it.style.split(";").map((d) => d.split(":") as [string, string])) : undefined} data-no-i18n>{it.sample}</span>
                <span className="min-w-0 break-words text-[12px] leading-tight">{it.label}</span>
              </button>
            ))}
          </div>
          {g.title === "Présentation" && <DeckTools root={root} />}
        </div>
      ))}
      <div>
        <div className="mb-1 text-[11px] font-semibold uppercase text-dim">Code</div>
        <button className="w-full rounded bg-raise px-2 py-1.5 text-left text-[12px] hover:bg-line" onClick={() => void formatCurrent()} title="Remet l'indentation et les espaces au propre (Ctrl+Alt+L)">Mettre le code au propre <span className="text-dim">{pretty("Ctrl+Alt+L")}</span></button>
      </div>
    </div>
  );
}
