// "Team" space: projects of a GitHub organisation and its sub-teams, one-click copy, creating a project
// in the team, internal reminders and discussions. `sub` = a sub-team (GitHub identifier), `null` = the whole team.
// (Part of src/actions.ts: components always import from "../actions".)
import { api, errMsg, type Message, type People, type Reminder, type ReminderOp, type Team, type TeamRepo, type Topic } from "../api";
import { t } from "../i18n";
import { allSpaces, baseline, markSeen, upsertTopic, type Seen } from "../lib/discussions";
import { cancel, enqueue, isLocalId, isTransient, newLocalId, OUTBOX_MAX, parseOutbox, supersede, type OutboxItem, type OutboxOp } from "../lib/outbox";
import { repoNameFrom } from "../lib/team";
import { dismissToast, toast, useStore } from "../store";
import { requireOnline } from "./base";
import { rememberAccount } from "./github";
import { refreshGit, repairPush } from "./git";
import { openProjectAt } from "./projects";

let loading: Promise<void> | null = null;

// ───────────── "Teams" page ─────────────

/** Opens the "Teams" page, on an organisation and a sub-team if given (otherwise: the last choice). */
export function openTeams(org?: string | null, sub: string | null = null) {
  useStore.setState((s) => ({ teamsPage: { open: true, org: org ?? s.teamsPage.org, sub: org ? sub : s.teamsPage.sub }, contactsOpen: false, trashOpen: false, noticesOpen: false }));
}

/** Opens the "My contacts" page. */
export const openContacts = () => useStore.setState((s) => ({ contactsOpen: true, trashOpen: false, teamsPage: { ...s.teamsPage, open: false }, noticesOpen: false }));

/** Opens the "Trash" page (home page). */
export const openTrash = () => useStore.setState((s) => ({ trashOpen: true, contactsOpen: false, teamsPage: { ...s.teamsPage, open: false }, noticesOpen: false }));

/** Closes the page opened over the projects ("Teams", "My contacts" or "Trash"). */
export const closePages = () => useStore.setState((s) => ({ contactsOpen: false, trashOpen: false, teamsPage: { ...s.teamsPage, open: false } }));

/** Members rarely change: read again on GitHub at most every 10 minutes (except "Refresh"). */
const PEOPLE_MS = 10 * 60_000;
const peopleAt = new Map<string, number>();

/** Members of an organisation and its sub-teams: first those kept on the computer, then GitHub's. */
export async function loadPeople(org: string, force = false) {
  const login = useStore.getState().user?.login;
  if (!login) return;
  const key = org.toLowerCase();
  const put = (p: People | null | undefined) => {
    if (p && useStore.getState().user?.login === login) useStore.setState((s) => ({ teamPeople: { ...s.teamPeople, [key]: p } }));
  };
  if (!useStore.getState().teamPeople[key]) put(await api.teamPeople(org, false).catch(() => null));
  const stamp = `${login}/${key}`;
  const last = peopleAt.get(stamp);
  if (!useStore.getState().online || (!force && last !== undefined && Date.now() - last < PEOPLE_MS)) return;
  peopleAt.set(stamp, Date.now());
  // Portraits are a bonus: if they cannot be read, the page works without them.
  put(await api.teamPeople(org, true).catch(() => { peopleAt.delete(stamp); return null; }));
}

/** Content of a sub-team opened by an administrator who is not a member. */
export async function readSubteam(org: string, sub: string) {
  const login = useStore.getState().user?.login;
  const fresh = await api.teamSubteam(org, sub).catch((e) => { toast("error", errMsg(e)); return null; });
  const cur = useStore.getState().teams;
  if (!fresh || !cur || useStore.getState().user?.login !== login) return;
  useStore.setState({
    teams: { ...cur, teams: cur.teams.map((tm) => (tm.login.toLowerCase() === org.toLowerCase() ? { ...tm, subteams: tm.subteams.map((s) => (s.slug === sub ? fresh : s)) } : tm)) },
  });
}

// ───────────── "already read" (kept on the computer, for each account) ─────────────

let seenLogin: string | null = null;
const seenStorage = (login: string) => `typhive-seen-topics:${login.toLowerCase()}`;
const outboxStorage = (login: string) => `typhive-team-outbox:${login.toLowerCase()}`;

/** Reloads the discussions already read and the outbox when the account changes. */
function syncSeenAccount() {
  const login = useStore.getState().user?.login ?? null;
  if (login === seenLogin) return;
  // The teams, members and templates displayed were those seen by the other account.
  if (seenLogin) useStore.setState({ teams: null });
  useStore.setState({ teamPeople: {}, teamTemplates: {}, teamCommons: {} });
  seenLogin = login;
  let seen: Seen = {};
  let outbox: OutboxItem[] = [];
  if (login) {
    try { seen = JSON.parse(localStorage.getItem(seenStorage(login)) ?? "{}") as Seen; } catch { seen = {}; }
    try { outbox = parseOutbox(localStorage.getItem(outboxStorage(login))); } catch { outbox = []; }
  }
  useStore.setState({ seenTopics: seen && typeof seen === "object" ? seen : {}, outbox });
}

function saveSeen(seen: Seen) {
  useStore.setState({ seenTopics: seen });
  if (!seenLogin) return;
  try { localStorage.setItem(seenStorage(seenLogin), JSON.stringify(seen)); } catch { /* storage unavailable */ }
}

/** First visit to a space: its existing discussions are not announced as new. */
function applyBaseline() {
  const teams = useStore.getState().teams?.teams;
  if (!teams) return;
  const next = baseline(useStore.getState().seenTopics, allSpaces(teams), new Date().toISOString());
  if (next) saveSeen(next);
}

/** Marks a topic as read (up to its last activity). */
export function markTopicSeen(org: string, sub: string | null, topic: Topic) {
  syncSeenAccount();
  const cur = useStore.getState().seenTopics;
  const next = markSeen(cur, org, sub, topic);
  if (next !== cur) saveSeen(next);
}

// ───────────── teams and projects ─────────────

/**
 * Reads the teams of the signed-in account. First the last known list (instant, works offline), then, if we are
 * online and `refresh` is requested, the up-to-date list on GitHub. Two calls at the same time make only one.
 */
const login = () => useStore.getState().user?.login ?? null;
let loadingFor: string | null = null;
export function loadTeams(refresh = true): Promise<void> {
  if (loading) {
    // Account changed during the read: its answer will be thrown away, we must read again for the new one.
    if (loadingFor === login()) return loading;
    return loading.then(() => loadTeams(refresh));
  }
  loadingFor = login();
  loading = (async () => {
    syncSeenAccount();
    const st = useStore.getState();
    if (!st.user) { useStore.setState({ teams: null }); return; }
    if (!st.teams) {
      const cached = await api.teamList(false).catch(() => null);
      if (cached) { useStore.setState({ teams: cached }); applyBaseline(); }
    }
    if (!refresh || !useStore.getState().online) return;
    const fresh = await api.teamList(true).catch((e) => ({ teams: useStore.getState().teams?.teams ?? [], fetched_at: useStore.getState().teams?.fetched_at ?? null, error: errMsg(e) }));
    if (fresh && useStore.getState().user?.login === st.user.login) { useStore.setState({ teams: fresh }); applyBaseline(); }
    if (fresh && !fresh.error && useStore.getState().outbox.length) void sendOutbox();
  })().finally(() => { loading = null; });
  return loading;
}

/**
 * Opens a team project: the copy already on the computer, otherwise it is first downloaded in one click
 * (into Documents\Typhiv, under a free name).
 */
export async function openTeamProject(repo: TeamRepo) {
  if (repo.local_path) {
    await openProjectAt(repo.local_path);
    return;
  }
  if (!requireOnline()) return;
  const id = toast("info", t("Téléchargement de « {name} »…", { name: repo.name }), undefined, { sticky: true });
  let root: string | undefined;
  try {
    root = await api.teamClone(repo.clone_url, repo.name);
  } catch (e) {
    toast("error", errMsg(e));
  } finally {
    dismissToast(id);
  }
  if (!root) return;
  const u = useStore.getState().user;
  if (u) await rememberAccount(root, u.login);
  markLocal(repo.full_name, root); // its permissions (read-only or not) are thus known on opening
  await openProjectAt(root);
  void loadTeams(false).then(() => markLocal(repo.full_name, root!));
}

/** Records at once that a team project is now on the computer (without waiting for GitHub). */
function markLocal(fullName: string, root: string) {
  const cur = useStore.getState().teams;
  if (!cur) return;
  useStore.setState({
    teams: { ...cur, teams: cur.teams.map((tm) => ({ ...tm, repos: tm.repos.map((r) => (r.full_name === fullName ? { ...r, local_path: root } : r)) })) },
  });
}

/**
 * Puts a project already created on the computer into a team (and, if `sub` is given, assigns it to a sub-team): the
 * repository is created in the team (private) and the project is pushed there. On failure, the project stays intact on the
 * computer.
 */
export async function publishToTeam(root: string, org: string, name: string, sub: string | null = null): Promise<boolean> {
  if (!requireOnline()) return false;
  const id = toast("info", t("Envoi dans l'équipe « {org} »…", { org }), undefined, { sticky: true });
  try {
    const r = await api.githubPublish(root, repoNameFrom(name), true, "", org, sub);
    dismissToast(id);
    toast("success", r.note ?? (sub
      ? t("Projet créé dans la sous-équipe « {sub} » de « {org} ».", { sub, org })
      : t("Projet créé dans l'équipe « {org} » : tous ses membres le voient.", { org })));
    const u = useStore.getState().user;
    if (u) await rememberAccount(root, u.login);
    await refreshGit(root);
    void loadTeams(true);
    return true;
  } catch (e) {
    dismissToast(id);
    toast(
      "error",
      `${t("Le projet est bien créé sur votre ordinateur, mais pas encore dans l'équipe « {org} ».", { org })}\n--\n${errMsg(e)}`,
      errMsg(e).includes("« Réparer l'envoi »") ? { label: "Réparer l'envoi", run: () => void repairPush(root) } : { label: "Réessayer", run: () => useStore.setState({ modal: { type: "publish", root, owner: org, ...(sub ? { sub } : {}) } }) },
      { sticky: true },
    );
    return false;
  }
}

// ───────────── spaces: reminders and discussions ─────────────

interface SpacePatch { reminders?: Reminder[]; reminders_error?: string | null; topics?: (list: Topic[]) => Topic[] }

/** Changes a space (the whole team or a sub-team) in the displayed list. */
function patchSpace(org: string, sub: string | null, p: SpacePatch) {
  const cur = useStore.getState().teams;
  if (!cur) return;
  const apply = <S extends { reminders: Reminder[]; reminders_error: string | null; topics: Topic[] }>(s: S): S => ({
    ...s,
    ...(p.reminders ? { reminders: p.reminders, reminders_error: p.reminders_error ?? null } : {}),
    ...(p.topics ? { topics: p.topics(s.topics ?? []) } : {}),
  });
  const teams = cur.teams.map((tm): Team => {
    if (tm.login.toLowerCase() !== org.toLowerCase()) return tm;
    if (!sub) return apply(tm);
    return { ...tm, subteams: (tm.subteams ?? []).map((s) => (s.slug === sub ? apply(s) : s)) };
  });
  useStore.setState({ teams: { ...cur, teams } });
}

/** Finds a topic in the displayed list. */
export function findTopic(org: string, sub: string | null, number: number): Topic | undefined {
  const tm = useStore.getState().teams?.teams.find((x) => x.login.toLowerCase() === org.toLowerCase());
  const list = sub ? tm?.subteams?.find((s) => s.slug === sub)?.topics : tm?.topics;
  return list?.find((x) => x.number === number);
}

/** Reminders or discussions of a space, as GitHub knows them (without what is waiting in the outbox). */
function spaceOf(org: string, sub: string | null) {
  const tm = useStore.getState().teams?.teams.find((x) => x.login.toLowerCase() === org.toLowerCase());
  return sub ? tm?.subteams?.find((s) => s.slug === sub) : tm;
}

// ───────────── outbox: what is written offline leaves when the internet is back ─────────────

function saveOutbox(list: OutboxItem[]) {
  useStore.setState({ outbox: list });
  if (!seenLogin) return;
  try {
    if (list.length) localStorage.setItem(outboxStorage(seenLogin), JSON.stringify(list));
    else localStorage.removeItem(outboxStorage(seenLogin));
  } catch { /* storage unavailable: the outbox stays in memory until closing */ }
}

const QUEUED_OFFLINE = "Hors ligne : c'est gardé sur l'ordinateur et partira vers l'équipe au retour d'internet.";
const QUEUED_UNREACHABLE = "GitHub ne répond pas : c'est gardé sur l'ordinateur et sera renvoyé tout seul un peu plus tard.";

/**
 * Puts an item in the outbox. `current` = the known GitHub state (ticked / open), so that a double change
 * comes back to "nothing to send". `why` = message to display (none if null). Returns false if it is not possible.
 */
function queue(org: string, sub: string | null, op: OutboxOp, current?: boolean, why: string | null = QUEUED_OFFLINE): boolean {
  syncSeenAccount();
  if (!seenLogin) { toast("error", "Connectez-vous à GitHub d'abord (panneau Partage)."); return false; }
  const cur = useStore.getState().outbox;
  if (cur.length >= OUTBOX_MAX) {
    toast("error", t("Déjà {n} envois en attente pour l'équipe : attendez le retour d'internet avant d'en ajouter.", { n: cur.length }));
    return false;
  }
  saveOutbox(enqueue(cur, { id: newLocalId(), org, sub, created: new Date().toISOString(), op }, current));
  if (why && !useStore.getState().toasts.some((x) => x.text === why)) toast("info", why);
  return true;
}

/**
 * Performs a team action: at once if we are online and nothing is waiting before it; otherwise it goes through the
 * outbox (in order). If GitHub does not answer, it is kept there for later. Returns GitHub's result,
 * "queued" if kept for later, or null if refused (message already displayed).
 */
async function act<T>(org: string, sub: string | null, op: OutboxOp, run: () => Promise<T>, current?: boolean): Promise<T | "queued" | null> {
  syncSeenAccount();
  if (!useStore.getState().online) return queue(org, sub, op, current) ? "queued" : null;
  if (useStore.getState().outbox.some((x) => !x.error)) {
    if (!queue(org, sub, op, current, null)) return null;
    void sendOutbox();
    return "queued";
  }
  try {
    const r = await run();
    const left = supersede(useStore.getState().outbox, org, sub, op);
    if (left.length !== useStore.getState().outbox.length) saveOutbox(left);
    return r;
  } catch (e) {
    const msg = errMsg(e);
    if (isTransient(msg)) return queue(org, sub, op, current, QUEUED_UNREACHABLE) ? "queued" : null;
    toast("error", msg);
    return null;
  }
}

/** Performs one item of the outbox and updates the display with GitHub's answer. */
async function deliver(it: OutboxItem) {
  const { org, sub, op } = it;
  switch (op.kind) {
    case "reminder": patchSpace(org, sub, { reminders: await api.teamReminder(org, sub, op.op) }); return;
    case "topic": { const tp = await api.teamTopicNew(org, sub, op.title, op.body); patchSpace(org, sub, { topics: (l) => upsertTopic(l, tp) }); markTopicSeen(org, sub, tp); return; }
    case "reply": { const r = await api.teamReply(org, sub, op.number, op.body); patchSpace(org, sub, { topics: (l) => upsertTopic(l, r.topic) }); markTopicSeen(org, sub, r.topic); return; }
    case "topic_open": { const tp = await api.teamTopicOpen(org, sub, op.number, op.open); patchSpace(org, sub, { topics: (l) => upsertTopic(l, tp) }); markTopicSeen(org, sub, tp); return; }
  }
}

function whatOf(op: OutboxOp): string {
  switch (op.kind) {
    case "reminder": return op.op.kind === "add" ? t("le rappel « {text} »", { text: op.op.text }) : op.op.kind === "delete" ? t("la suppression d'un rappel") : t("la coche d'un rappel");
    case "topic": return t("la discussion « {title} »", { title: op.title });
    case "reply": return t("une réponse dans une discussion");
    case "topic_open": return op.open ? t("la réouverture d'une discussion") : t("la clôture d'une discussion");
  }
}

let sending: Promise<number> | null = null;

/**
 * Sends the outbox, in order. Stops as soon as GitHub does not answer (we will retry: internet back,
 * every minute, after each refresh). A refusal by GitHub (permissions…) is reported and the item stays in the outbox,
 * marked ⚠, without blocking the following ones: the user chooses "Try again" or "Cancel". Returns the number of items sent.
 */
export function sendOutbox(): Promise<number> {
  if (sending) return sending;
  sending = (async () => {
    syncSeenAccount();
    const login = seenLogin;
    let sent = 0;
    while (login) {
      const st = useStore.getState();
      if (!st.online || st.user?.login !== login) break;
      const it = st.outbox.find((x) => !x.error);
      if (!it) break;
      try {
        await deliver(it);
        sent++;
        if (seenLogin === login) saveOutbox(cancel(useStore.getState().outbox, it.id));
      } catch (e) {
        const msg = errMsg(e);
        if (isTransient(msg)) break;
        if (seenLogin === login) saveOutbox(useStore.getState().outbox.map((x) => (x.id === it.id ? { ...x, error: msg } : x)));
        toast("error", `${t("Pas envoyé à l'équipe « {org} » : {what}. GitHub a refusé ; vous pouvez réessayer ou annuler depuis la page d'accueil.", { org: it.org, what: whatOf(it.op) })}\n--\n${msg}`);
      }
    }
    if (sent) toast("success", t("{n} envoi(s) gardé(s) hors ligne sont partis vers l'équipe.", { n: sent }));
    return sent;
  })().finally(() => { sending = null; });
  return sending;
}

/** "Cancel": the pending item is forgotten (nothing goes to GitHub). */
export function cancelOutbox(id: string) {
  syncSeenAccount();
  saveOutbox(cancel(useStore.getState().outbox, id));
}

/** "Try again" an item refused by GitHub. */
export async function retryOutbox(id: string) {
  syncSeenAccount();
  saveOutbox(useStore.getState().outbox.map((x) => (x.id === id ? { ...x, error: null } : x)));
  if (!requireOnline()) return;
  await sendOutbox();
}

/**
 * Adds, ticks, unticks or deletes a reminder. Offline (or GitHub unreachable), the change is kept and leaves
 * later. Returns true if done or kept.
 */
export async function changeReminder(org: string, sub: string | null, op: ReminderOp): Promise<boolean> {
  // Reminder added offline, not sent yet: deleting it = cancelling its addition.
  if (op.kind !== "add" && isLocalId(op.id)) {
    if (op.kind === "delete") cancelOutbox(op.id);
    return op.kind === "delete";
  }
  const known = op.kind === "set_done" ? spaceOf(org, sub)?.reminders.find((r) => r.id === op.id) : undefined;
  const r = await act(org, sub, { kind: "reminder", op }, () => api.teamReminder(org, sub, op), known ? !!known.done_by : undefined);
  if (r === null) return false;
  if (r !== "queued") patchSpace(org, sub, { reminders: r });
  return true;
}

/**
 * Opens a discussion. Returns the topic created (already marked as read), "queued" if kept for later
 * (offline), or null.
 */
export async function startTopic(org: string, sub: string | null, title: string, body: string): Promise<Topic | "queued" | null> {
  const topic = await act(org, sub, { kind: "topic", title, body }, () => api.teamTopicNew(org, sub, title, body));
  if (topic === null || topic === "queued") return topic;
  patchSpace(org, sub, { topics: (l) => upsertTopic(l, topic) });
  markTopicSeen(org, sub, topic);
  return topic;
}

/**
 * Replies of a topic: `refresh` = read again on GitHub (otherwise those kept on the computer). Throws an error if
 * GitHub does not answer and nothing is kept.
 */
export function topicMessages(org: string, sub: string | null, number: number, refresh: boolean): Promise<Message[]> {
  return api.teamMessages(org, sub, number, refresh && useStore.getState().online);
}

/**
 * Replies in a topic. Returns the message sent, "queued" if kept for later (offline), or null.
 * One's own reply is not announced as new.
 */
export async function replyTopic(org: string, sub: string | null, number: number, body: string): Promise<Message | "queued" | null> {
  const r = await act(org, sub, { kind: "reply", number, body }, () => api.teamReply(org, sub, number, body));
  if (r === null || r === "queued") return r;
  patchSpace(org, sub, { topics: (l) => upsertTopic(l, r.topic) });
  markTopicSeen(org, sub, r.topic);
  return r.message;
}

/** Closes (open = false) or reopens a discussion; offline, it is kept and leaves later. */
export async function setTopicOpen(org: string, sub: string | null, number: number, open: boolean): Promise<boolean> {
  const known = spaceOf(org, sub)?.topics?.find((x) => x.number === number);
  const topic = await act(org, sub, { kind: "topic_open", number, open }, () => api.teamTopicOpen(org, sub, number, open), known?.open);
  if (topic === null) return false;
  if (topic === "queued") return true;
  patchSpace(org, sub, { topics: (l) => upsertTopic(l, topic) });
  markTopicSeen(org, sub, topic);
  return true;
}
