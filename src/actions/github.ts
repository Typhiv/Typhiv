// GitHub accounts: checking the sign-in, switching account, signing out.
// (Part of src/actions.ts: components always import from "../actions".)
import { api } from "../api";
import { accountOfProject, withProjectAccount } from "../lib/accounts";
import { t } from "../i18n";
import { toast, useStore } from "../store";
import { setPref, guard } from "./base";

/**
 * Checks in the background that GitHub still accepts the saved token. A network or GitHub failure changes
 * nothing: we stay signed in (the token never erases itself). Only an explicit refusal by GitHub signs out.
 */
export async function verifyGithub(hadAccount: boolean) {
  const u = await api.githubUser().then((x) => ({ ok: true as const, x })).catch(() => ({ ok: false as const, x: null }));
  if (!u.ok) return; // unexpected error: nothing is touched
  if (u.x) {
    useStore.setState({ user: u.x });
    void loadAccounts();
  } else if (hadAccount) {
    // The active account is refused: if another saved account still works, we switch to it instead of cutting
    // everything.
    const book = await api.githubAccounts().catch(() => null);
    const dead = book?.active ?? null;
    for (const a of book?.accounts ?? []) {
      if (dead && a.login.toLowerCase() === dead.toLowerCase()) continue;
      const ok = await api.githubSwitch(a.login).catch(() => null);
      if (ok) {
        useStore.setState({ user: ok });
        void loadAccounts();
        toast("info", t("La connexion du compte GitHub « {dead} » a expiré : Typhiv utilise maintenant « {ok} ».", { dead: dead ?? "?", ok: ok.login }),
          { label: "Se reconnecter", run: () => useStore.setState({ modal: { type: "login" } }) });
        return;
      }
    }
    if (dead) await api.githubSwitch(dead).catch(() => null); // no other one works: the original account is kept
    useStore.setState({ user: null });
    const over = !!dead && !!book?.over?.some((l) => l.toLowerCase() === dead.toLowerCase());
    toast("error", over
      ? "Votre durée maximale de connexion à GitHub est atteinte (Réglages → Général) : reconnectez-vous. Votre travail reste enregistré sur l'ordinateur."
      : "GitHub ne reconnaît plus cette connexion (jeton révoqué ou expiré) : reconnectez-vous une fois, elle sera ensuite conservée.");
  }
}

// ───────────────────────── GitHub ─────────────────────────

export async function loadAccounts() {
  const book = await api.githubAccounts().catch(() => null);
  if (book) useStore.setState({ accounts: book.accounts });
}

/** After a successful sign-in: the list of accounts changes and the new account is active. */
export async function afterLogin() {
  await loadAccounts();
  const root = useStore.getState().panes[useStore.getState().focus];
  const u = useStore.getState().user;
  // A project published or opened under this account remembers it for next time.
  if (!root || !u || accountOfProject(useStore.getState().settings.prefs, root)) return;
  // …unless another of your accounts has access to this project.
  const best = useStore.getState().accounts.length > 1 ? await api.githubBestAccount(root, u.login).catch(() => null) : null;
  if (!best || best.toLowerCase() === u.login.toLowerCase()) await rememberAccount(root, u.login);
}

/**
 * Several signed-in accounts: when opening a project, Typhiv switches on its own to the one that can modify it (or at
 * least read it), and remembers it. Without an answer from GitHub, or if no account has access, nothing changes.
 */
export async function chooseAccount(root: string) {
  const s = useStore.getState();
  const before = s.user?.login;
  if (!before || s.accounts.length < 2 || !s.online) return;
  const best = await api.githubBestAccount(root, accountOfProject(s.settings.prefs, root) ?? null).catch(() => null);
  const now = useStore.getState();
  if (!best || now.user?.login !== before || !now.panes.includes(root) || best.toLowerCase() === before.toLowerCase()) return;
  await switchAccount(best, true);
  if (useStore.getState().user?.login.toLowerCase() !== best.toLowerCase()) return;
  await rememberAccount(root, best);
  toast("info", t("Ce projet appartient à votre compte « {login} » : Typhiv l'utilise maintenant.", { login: best }));
}

export async function rememberAccount(root: string, login: string | null) {
  await setPref("projectAccounts", withProjectAccount(useStore.getState().settings.prefs, root, login));
}

export async function switchAccount(login: string, silent = false) {
  const before = useStore.getState().user?.login ?? null;
  const u = await guard(() => api.githubSwitch(login));
  if (u === undefined) return;
  // GitHub refuses this account's sign-in (expired or cancelled): we go back to the account that worked, and say
  // so.
  if (u === null && before && before.toLowerCase() !== login.toLowerCase()) {
    const back = await api.githubSwitch(before).catch(() => null);
    if (back) {
      useStore.setState({ user: back });
      await loadAccounts();
      toast("error", t("La connexion du compte GitHub « {dead} » a expiré : Typhiv reste sur « {ok} ». Pour utiliser « {dead} », reconnectez-le.", { dead: login, ok: back.login }),
        { label: "Se reconnecter", run: () => useStore.setState({ modal: { type: "login" } }) });
      return;
    }
  }
  useStore.setState({ user: u });
  await loadAccounts();
  if (u === null) toast("error", t("La connexion du compte GitHub « {dead} » a expiré : reconnectez-le.", { dead: login }), { label: "Se reconnecter", run: () => useStore.setState({ modal: { type: "login" } }) });
  else if (!silent) toast("success", `Compte GitHub : ${u.login}`);
}

/** Signs out an account (the active one by default); if another one is left, we switch to it. */
export async function githubLogout(login?: string) {
  const book = await guard(() => api.githubLogout(login));
  if (!book) return;
  const next = book.active ? await api.githubUser().catch(() => null) : null;
  useStore.setState({ user: next, accounts: book.accounts });
  toast("info", next ? `Déconnecté ; compte actif : ${next.login}` : "Déconnecté de GitHub");
}
