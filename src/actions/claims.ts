// "✋ I am working on this file" claims, shared without touching the work in progress.
// (Part of src/actions.ts: components always import from "../actions".)
import { api } from "../api";
import { personName } from "../lib/people";
import { t } from "../i18n";
import { askConfirm, getProject, toast, useStore } from "../store";
import { refuseIfReadOnly } from "./access";
import { guard } from "./base";

// ───────────────────────── soft file claims ─────────────────────────

export const myName = () => {
  const st = useStore.getState();
  return (st.user?.name?.trim() || st.user?.login || (st.settings.prefs["myName"] as string | undefined) || "Moi");
};

type ClaimInfo = { who: string; since: string; login?: string };
/** Is the claim mine? By GitHub login when known, otherwise by name (old claims). */
export const isMyClaim = (c: ClaimInfo | undefined): boolean => {
  if (!c) return false;
  const login = useStore.getState().user?.login;
  if (c.login && login) return c.login.toLowerCase() === login.toLowerCase();
  return c.who === myName();
};
/** Name to display for the author of a claim: the contact's nickname if there is one. */
export const claimWho = (c: ClaimInfo): string => personName(useStore.getState().settings.prefs, c.who, null, c.login);

/** Reads the claims again (online if possible): they come from a separate branch, not from the project files. */
export async function loadClaims(root: string) {
  try {
    const claims = await api.claimsLoad(root);
    useStore.setState((s) => ({ claims: { ...s.claims, [root]: claims } }));
  } catch { /* the last known claims are kept */ }
}

/**
 * Sets or removes "I am working on this file". The claim is shared at once with the others,
 * without a commit or pushing the work in progress (technical branch `typhive-claims`).
 */
export async function toggleClaim(root: string, path: string) {
  if (refuseIfReadOnly(root)) return;
  if (!getProject(root)?.git?.is_repo) return toast("info", "Activez l'historique (Git) du projet pour partager vos réservations avec vos collègues.");
  // Fast: we start from the claims already known (read again every 2 minutes) instead of reading GitHub first.
  // If they changed in the meantime, GitHub refuses the push and Typhiv reads again then retries; another
  // person's claim is never overwritten without asking (keepOthers).
  const before = useStore.getState().claims[root] ?? {};
  const me = myName();
  const mine = isMyClaim(before[path]);
  const show = (m: Record<string, ClaimInfo>) => useStore.setState((s) => ({ claims: { ...s.claims, [root]: m } }));
  const askTake = (other: ClaimInfo) => askConfirm({ title: "Fichier déjà réservé", message: t("{who} a indiqué travailler sur « {path} ». Le réserver quand même à votre nom ?", { who: claimWho(other), path }), confirm: "Réserver" });
  let force = false;
  if (before[path] && !mine) {
    if (!(await askTake(before[path]))) return;
    force = true;
  }
  const claim = mine ? null : { who: me, since: new Date().toISOString(), login: useStore.getState().user?.login ?? "" };
  // Displayed at once; the push to GitHub happens meanwhile (a few seconds).
  const optimistic = { ...before };
  if (claim) optimistic[path] = claim;
  else delete optimistic[path];
  show(optimistic);
  let next = await guard(() => api.claimsSet(root, path, claim, me, !force && !mine));
  if (next && claim && next[path] && !isMyClaim(next[path])) {
    // Someone else claimed it just before us.
    show(next);
    if (!(await askTake(next[path]))) return;
    next = await guard(() => api.claimsSet(root, path, claim, me, false));
  }
  // Failure: what was displayed in advance is removed at once, then the real state is read again (if reachable).
  if (!next) { show(before); void loadClaims(root); return; }
  show(next);
  const shared = !!getProject(root)?.git?.has_remote;
  toast("success", mine ? "Réservation retirée" : shared ? "Réservé : vos collègues le voient dès leur prochaine vérification (2 minutes au plus)" : "Réservé (ce projet n'est pas encore sur GitHub : personne d'autre ne le voit)");
}
