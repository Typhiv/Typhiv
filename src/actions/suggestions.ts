// Relecture : proposer une correction, la montrer dans le texte (rouge / vert), l'accepter ou la refuser.
// (Partie de src/actions.ts : les composants importent toujours depuis « ../actions ».)
import { api, type Suggestion } from "../api";
import { t } from "../i18n";
import { addReviews, decide, hasReview, keepReviews, setSuggestionDecider } from "../lib/ai-review";
import { editors } from "../lib/bridge";
import { isReadOnly } from "../lib/readonly";
import { isAiRemark, isPlain, KIND_NAMES, loadRemarks, sameAs, saveRemarks, type AiRemark } from "../lib/ai-remarks";
import { isMine, placeSuggestion, REVIEW_PREFIX, suggestionKey } from "../lib/suggestions";
import { rememberSeen } from "../lib/mentions";
import { getProject, toast, useStore } from "../store";
import { refuseIfReadOnly } from "./access";
import { guard } from "./base";
import { myName } from "./claims";
import { openFile, writeRange } from "./files";
import { refreshGit } from "./git";
import { pushNotice, saveSeen, seenList } from "./mentions";

export const isMySuggestion = (s: Suggestion) => !isAiRemark(s) && isMine(s, { name: myName(), login: useStore.getState().user?.login });

const show = (root: string, list: Suggestion[]) => {
  useStore.setState((s) => ({ suggestions: { ...s.suggestions, [root]: list } }));
  if (isReadOnly(root)) return;
  keepReviews(root, (key) => !key.startsWith(REVIEW_PREFIX) || list.some((s) => suggestionKey(s.id) === key));
  // Une simple remarque de l'IA n'a rien à montrer dans le texte : elle est dans le panneau.
  addReviews(root, list.filter((s) => !isPlain(s)).map((s) => ({
    key: suggestionKey(s.id), file: s.file, search: s.before, replace: s.after, count: 1,
    by: (isAiRemark(s) ? `✨ ${t("IA")} · ${t(KIND_NAMES[s.kind])}` : isMySuggestion(s) ? t("Votre correction") : t("Correction de {who}", { who: s.author || s.login || "?" })) + (s.note ? ` — ${s.note}` : ""),
    place: (text: string) => { const at = placeSuggestion(text, s); return typeof at === "string" ? "missing" : at; },
  })));
};

/** Relit les corrections en attente (ouverture du projet, versions récupérées) et annonce celles des autres, une seule fois. */
export async function loadSuggestions(root: string) {
  const list = await api.suggestionsList(root).catch(() => null);
  if (!Array.isArray(list) || !getProject(root)) return;
  show(root, [...list, ...loadRemarks(root).list]);
  const key = (s: Suggestion) => `relecture:${root}:${s.id}`;
  const fresh = list.filter((s) => !isMySuggestion(s) && !seenList().includes(key(s)));
  if (!fresh.length || isReadOnly(root)) return;
  saveSeen(rememberSeen(seenList(), fresh.map(key)));
  pushNotice({
    id: `${key(fresh[0]!)}:${fresh.length}`, kind: "mention", root, time: new Date().toISOString(),
    title: t("✎ {n} correction(s) proposée(s) dans « {project} »", { n: fresh.length, project: getProject(root)!.name }),
    detail: fresh.slice(0, 3).map((s) => `• ${s.author || s.login} — ${s.file}${s.note ? ` — ${s.note}` : ""}`).join("\n"),
  }, true);
}

/** Nouvelles remarques de l'IA : gardées sur cet ordinateur, jamais envoyées aux collègues. */
export function showAiRemarks(root: string, add: AiRemark[]) {
  const kept = loadRemarks(root);
  saveRemarks(root, { ...kept, list: [...kept.list, ...add] });
  show(root, [...(useStore.getState().suggestions[root] ?? []), ...add]);
}
/** Oublie ces remarques, sans les retenir comme refusées. */
export function forgetAiRemarks(root: string, ids: string[]) {
  const kept = loadRemarks(root);
  saveRemarks(root, { ...kept, list: kept.list.filter((r) => !ids.includes(r.id)) });
  show(root, (useStore.getState().suggestions[root] ?? []).filter((s) => !ids.includes(s.id)));
}
/** Un fichier ou un dossier a changé de place : les remarques de l'IA le suivent (celles des collègues sont suivies par le moteur). */
export function moveAiRemarks(root: string, map: (file: string) => string) {
  const kept = loadRemarks(root);
  if (kept.list.length) saveRemarks(root, { ...kept, list: kept.list.map((r) => ({ ...r, file: map(r.file) })) });
}

/** Enregistre une correction. Elle part chez les autres avec la prochaine version. */
export async function suggest(root: string, s: Pick<Suggestion, "file" | "before" | "after" | "pre" | "post" | "note">): Promise<boolean> {
  if (refuseIfReadOnly(root)) return false;
  const full: Suggestion = { ...s, id: crypto.randomUUID(), author: myName(), login: useStore.getState().user?.login ?? "", date: new Date().toISOString() };
  if (!(await guard(async () => { await api.suggestionSave(root, full); return true; }))) return false;
  show(root, [...(useStore.getState().suggestions[root] ?? []), full]);
  void refreshGit(root);
  toast("success", "Correction proposée. Les autres la verront quand vous aurez enregistré et envoyé une version (panneau Git).");
  return true;
}

/** Texte actuel d'un fichier : ce qui est tapé, sinon le disque. null : le fichier n'existe plus. */
export const textOf = async (root: string, file: string): Promise<string | null> =>
  getProject(root)?.buffers[file] ?? await api.readText(root, file).catch(() => null);

/** Accepter (le texte change) ou refuser (il ne change pas), depuis le panneau. */
export async function decideSuggestion(root: string, s: Suggestion, accepted: boolean) {
  if (refuseIfReadOnly(root)) return;
  const key = suggestionKey(s.id);
  if (accepted) {
    // Affichée dans l'éditeur : c'est cet endroit-là, même si on a retouché le passage depuis.
    if (getProject(root)?.active === s.file && editors[root]?.aiDecide(key, true)) return;
    const text = await textOf(root, s.file);
    const at = text === null ? "missing" : placeSuggestion(text, s);
    if (at === "missing") return toast("info", "Ce passage a trop changé depuis : la correction ne peut plus être placée toute seule. Le texte n'a pas été touché.");
    if (at !== "done") await writeRange(root, s.file, text!, at);
  }
  decide(root, key, accepted ? "ok" : "no");
}

/** Ouvre le fichier à l'endroit de la correction. */
export async function showSuggestion(root: string, s: Suggestion) {
  if ((await textOf(root, s.file)) === null) return toast("info", t("Le fichier « {file} » n'existe plus dans le projet.", { file: s.file }));
  await openFile(root, s.file);
  for (let i = 0; i < 10; i++) {
    const h = editors[root];
    if (getProject(root)?.active === s.file && h && h.getText() === getProject(root)?.buffers[s.file]) {
      if (hasReview(root, suggestionKey(s.id)) && h.aiReveal(suggestionKey(s.id))) return;
      const at = placeSuggestion(h.getText(), s);
      if (typeof at !== "string") h.goToOffset(at.from);
      return;
    }
    await new Promise((r) => setTimeout(r, 60));
  }
}

// Décision prise, dans le texte ou dans le panneau : la correction quitte la liste. Introuvable : elle y reste, à voir à la main.
setSuggestionDecider((root, key, state) => {
  if (state !== "ok" && state !== "no") return;
  const before = useStore.getState().suggestions[root] ?? [];
  const s = before.find((x) => suggestionKey(x.id) === key);
  if (!s) return;
  useStore.setState((st) => ({ suggestions: { ...st.suggestions, [root]: before.filter((x) => x !== s) } }));
  if (isAiRemark(s)) {
    const kept = loadRemarks(root);
    // Écartée : une nouvelle relecture ne la redira pas.
    saveRemarks(root, { list: kept.list.filter((r) => r.id !== s.id), no: state === "no" ? [...kept.no, sameAs(s)] : kept.no });
    if (state === "no") toast("info", "Remarque retirée", { label: "Annuler", run: () => { saveRemarks(root, { ...loadRemarks(root), no: kept.no }); showAiRemarks(root, [s]); } });
    return;
  }
  void guard(async () => { await api.suggestionDelete(root, s.id); return true; }).then((ok) => {
    if (!ok) return void loadSuggestions(root); // pas retirée du disque : elle reste à décider
    void refreshGit(root);
    if (state === "no") toast("info", isMySuggestion(s) ? "Correction retirée" : "Correction refusée", { label: "Annuler", run: () => void guard(() => api.suggestionSave(root, s)).then(() => loadSuggestions(root)) });
  });
});
