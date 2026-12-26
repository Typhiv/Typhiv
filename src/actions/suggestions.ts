// Review: suggest a correction, show it in the text (red / green), accept or reject it.
// (Part of src/actions.ts: components always import from "../actions".)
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
  // A plain remark from the AI has nothing to show in the text: it is in the panel.
  addReviews(root, list.filter((s) => !isPlain(s)).map((s) => ({
    key: suggestionKey(s.id), file: s.file, search: s.before, replace: s.after, count: 1,
    by: (isAiRemark(s) ? `✨ ${t("IA")} · ${t(KIND_NAMES[s.kind])}` : isMySuggestion(s) ? t("Votre correction") : t("Correction de {who}", { who: s.author || s.login || "?" })) + (s.note ? ` — ${s.note}` : ""),
    place: (text: string) => { const at = placeSuggestion(text, s); return typeof at === "string" ? "missing" : at; },
  })));
};

/** Reads the pending corrections again (project opened, versions pulled) and announces those of others, only once. */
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

/** New remarks from the AI: kept on this computer, never sent to colleagues. */
export function showAiRemarks(root: string, add: AiRemark[]) {
  const kept = loadRemarks(root);
  saveRemarks(root, { ...kept, list: [...kept.list, ...add] });
  show(root, [...(useStore.getState().suggestions[root] ?? []), ...add]);
}
/** Forgets these remarks, without remembering them as rejected. */
export function forgetAiRemarks(root: string, ids: string[]) {
  const kept = loadRemarks(root);
  saveRemarks(root, { ...kept, list: kept.list.filter((r) => !ids.includes(r.id)) });
  show(root, (useStore.getState().suggestions[root] ?? []).filter((s) => !ids.includes(s.id)));
}
/** A file or folder moved: the AI's remarks follow it (colleagues' ones are followed by the engine). */
export function moveAiRemarks(root: string, map: (file: string) => string) {
  const kept = loadRemarks(root);
  if (kept.list.length) saveRemarks(root, { ...kept, list: kept.list.map((r) => ({ ...r, file: map(r.file) })) });
}

/** Saves a correction. It reaches the others with the next version. */
export async function suggest(root: string, s: Pick<Suggestion, "file" | "before" | "after" | "pre" | "post" | "note">): Promise<boolean> {
  if (refuseIfReadOnly(root)) return false;
  const full: Suggestion = { ...s, id: crypto.randomUUID(), author: myName(), login: useStore.getState().user?.login ?? "", date: new Date().toISOString() };
  if (!(await guard(async () => { await api.suggestionSave(root, full); return true; }))) return false;
  show(root, [...(useStore.getState().suggestions[root] ?? []), full]);
  void refreshGit(root);
  toast("success", "Correction proposée. Les autres la verront quand vous aurez enregistré et envoyé une version (panneau Git).");
  return true;
}

/** Current text of a file: what is typed, otherwise the disk. null: the file no longer exists. */
export const textOf = async (root: string, file: string): Promise<string | null> =>
  getProject(root)?.buffers[file] ?? await api.readText(root, file).catch(() => null);

/** Accept (the text changes) or reject (it does not change), from the panel. */
export async function decideSuggestion(root: string, s: Suggestion, accepted: boolean) {
  if (refuseIfReadOnly(root)) return;
  const key = suggestionKey(s.id);
  if (accepted) {
    // Displayed in the editor: it is that very place, even if the passage was edited since.
    if (getProject(root)?.active === s.file && editors[root]?.aiDecide(key, true)) return;
    const text = await textOf(root, s.file);
    const at = text === null ? "missing" : placeSuggestion(text, s);
    if (at === "missing") return toast("info", "Ce passage a trop changé depuis : la correction ne peut plus être placée toute seule. Le texte n'a pas été touché.");
    if (at !== "done") await writeRange(root, s.file, text!, at);
  }
  decide(root, key, accepted ? "ok" : "no");
}

/** Opens the file at the place of the correction. */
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

// Decision made, in the text or in the panel: the correction leaves the list. Not found: it stays there, to be looked at by hand.
setSuggestionDecider((root, key, state) => {
  if (state !== "ok" && state !== "no") return;
  const before = useStore.getState().suggestions[root] ?? [];
  const s = before.find((x) => suggestionKey(x.id) === key);
  if (!s) return;
  useStore.setState((st) => ({ suggestions: { ...st.suggestions, [root]: before.filter((x) => x !== s) } }));
  if (isAiRemark(s)) {
    const kept = loadRemarks(root);
    // Dismissed: a new review will not say it again.
    saveRemarks(root, { list: kept.list.filter((r) => r.id !== s.id), no: state === "no" ? [...kept.no, sameAs(s)] : kept.no });
    if (state === "no") toast("info", "Remarque retirée", { label: "Annuler", run: () => { saveRemarks(root, { ...loadRemarks(root), no: kept.no }); showAiRemarks(root, [s]); } });
    return;
  }
  void guard(async () => { await api.suggestionDelete(root, s.id); return true; }).then((ok) => {
    if (!ok) return void loadSuggestions(root); // not removed from disk: it is still to be decided
    void refreshGit(root);
    if (state === "no") toast("info", isMySuggestion(s) ? "Correction retirée" : "Correction refusée", { label: "Annuler", run: () => void guard(() => api.suggestionSave(root, s)).then(() => loadSuggestions(root)) });
  });
});
