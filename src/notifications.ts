// The bell: invitations, new versions, mentions, reminders; what is checked, when, and what was already said.
import { api, errMsg, type Reminder, type Team } from "./api";
import { currentLang, t } from "./i18n";
import { checkMentions, claimWho, gitPull, isMyClaim, loadClaims, loadTeams, refreshGit, requireOnline, saveSeen, seenList } from "./actions";
import { rememberSeen } from "./lib/mentions";
import { getProject, toast, useStore, type Notice } from "./store";
import { personName } from "./lib/people";
import { freshNotices, newClaims } from "./lib/notices";
import { doneForMe, dueReminders, givenToMe, reminderStillOpen, shortDate, todayIso } from "./lib/team";
import { allSpaces, topicKey, unreadTopics } from "./lib/discussions";

const POLL_MS = 2 * 60_000;
const FOCUS_MIN_GAP_MS = 20_000;
let lastPoll = 0;
const seenCommits = new Set<string>();
let timer: ReturnType<typeof setInterval> | null = null;

function push(n: Notice, announce = true): boolean {
  const cur = useStore.getState().notices;
  if (cur.some((x) => x.id === n.id)) return false;
  useStore.setState({ notices: [n, ...cur].slice(0, 50) });
  if (announce) toast("info", n.title, { label: "Voir", run: () => useStore.setState({ noticesOpen: true }) });
  return true;
}

export function dismissNotice(id: string) {
  useStore.setState((s) => ({ notices: s.notices.filter((n) => n.id !== id) }));
}

let running: Promise<number> | null = null;

/**
 * Invitations received + new versions from collaborators: run at startup, every 5 minutes, and on request
 * ("Refresh" button). On request, a result is always displayed. Returns the number of news items.
 */
export function pollNotifications(manual = false): Promise<number> {
  if (running) return running;
  running = doPoll(manual).finally(() => { running = null; });
  return running;
}

async function doPoll(manual: boolean): Promise<number> {
  lastPoll = Date.now();
  const st = useStore.getState();
  if (manual) for (const root of st.panes) await refreshGit(root); // the local state (modified files…) is read again even without a network
  if (!st.user && !st.panes.length) { if (manual) toast("info", "Rien à actualiser : connectez-vous à GitHub ou ouvrez un projet."); return 0; }
  if (!st.online || !requireOnline(!manual)) { if (manual) toast("info", "Hors ligne : impossible d'actualiser pour le moment."); return 0; }
  let fresh = 0;
  let failed = false;
  if (st.user) {
    try {
      for (const inv of await api.githubReceivedInvitations()) {
        if (push({
          id: `inv:${inv.id}`, kind: "invitation", time: inv.created_at || new Date().toISOString(),
          title: `@${inv.inviter} vous invite sur « ${inv.repo} »`,
          detail: inv.role === "read" ? "Accès en lecture" : inv.role === "admin" ? "Accès administrateur" : "Accès en écriture",
          invitation: { id: inv.id, repo: inv.repo, clone_url: inv.clone_url },
        }, !manual)) fresh++;
      }
    } catch { failed = true; /* offline or insufficient permissions: we will retry */ }
    try {
      const orgs = await api.githubOrgInvitations();
      // Accepted or withdrawn in the meantime: the announcement disappears.
      const open = new Set(orgs.map((o) => `org:${o.org}`));
      useStore.setState((s) => ({ notices: s.notices.filter((n) => n.kind !== "org-invitation" || open.has(n.id)) }));
      for (const o of orgs) {
        if (push({
          id: `org:${o.org}`, kind: "org-invitation", org: o.org, time: new Date().toISOString(),
          title: t("👥 L'équipe « {org} » vous invite", { org: o.org }),
          detail: o.role === "admin" ? t("Vous serez administrateur. L'accord se donne sur la page GitHub, puis l'équipe apparaît ici.") : t("Vous serez membre. L'accord se donne sur la page GitHub, puis l'équipe apparaît ici."),
        }, !manual)) fresh++;
      }
    } catch { failed = true; }
    // Team reminders: late, for today or for tomorrow (read again from GitHub, otherwise the last known list).
    await loadTeams(true);
    const teams = useStore.getState().teams?.teams ?? [];
    const me = st.user.login;
    fresh += tellTasks(teams, me, !manual);
    for (const { org, sub, label, reminder: r, state } of dueReminders(teams, todayIso(), me)) {
      // Already in the bell ("Emma assigned you…"): said again only once late, in place of the other announcement.
      const told = useStore.getState().notices.find((n) => n.id === `task:${org}:${r.id}`);
      if (told && state !== "late") continue;
      if (told) dismissNotice(told.id);
      const when = state === "late" ? t("En retard : c'était pour le {date}.", { date: dateIn(r.due!) }) : state === "today" ? t("Pour aujourd'hui.") : t("Pour demain.");
      const where = label ? t("Équipe {org} › {sub}", { org, sub: label }) : t("Équipe {org}", { org });
      if (push({
        id: `rem:${org}:${sub ?? ""}:${r.id}:${r.due}`, kind: "reminder", org, sub, reminderId: r.id, time: r.created || new Date().toISOString(),
        title: t("📌 {where} : {text}", { where, text: r.text }),
        detail: r.project ? `${when}\n${t("Projet « {name} »", { name: r.project })}` : when, review: reviewOf(r),
      }, !manual)) fresh++;
    }
    // Discussions: new topics and new replies since the last read (one's own do not count).
    for (const { space, topic } of unreadTopics(useStore.getState().seenTopics, allSpaces(teams))) {
      const where = space.label ? t("Équipe {org} › {sub}", { org: space.org, sub: space.label }) : t("Équipe {org}", { org: space.org });
      if (push({
        id: `topic:${topicKey(space.org, space.sub, topic.number)}:${topic.updated}`, kind: "topic", org: space.org, sub: space.sub,
        topic: { number: topic.number, updated: topic.updated }, time: topic.updated,
        title: `💬 ${topic.title}`,
        detail: topic.replies > 0 ? `${where} · ${t("{n} réponse(s)", { n: topic.replies })}` : `${where} · ${t("nouvelle discussion")}`,
      }, !manual)) fresh++;
    }
  }
  for (const root of useStore.getState().panes) {
    const g = getProject(root)?.git;
    if (!g?.is_repo || !g.has_remote) continue;
    // Who is working on which file: read again at each check; a colleague's new claim is announced.
    // "// @you : …" comments that arrived (versions pulled by automatic synchronisation, for example).
    fresh += await checkMentions(root, !manual);
    const before = useStore.getState().claims[root];
    await loadClaims(root);
    for (const [path, c] of newClaims(before, useStore.getState().claims[root] ?? {}, isMyClaim)) {
      if (push({
        id: `claim:${root}:${path}:${c.since}`, kind: "claim", root, path, time: c.since,
        title: t("✋ {who} travaille maintenant sur « {path} »", { who: claimWho(c), path }),
        detail: t("Projet « {name} » : parlez-lui avant de modifier ce fichier.", { name: getProject(root)?.name ?? root }),
      }, !manual)) fresh++;
    }
    if (g.in_merge) continue;
    try {
      const incoming = await api.gitIncoming(root);
      await refreshGit(root); // the "changes online" state is up to date after the pull
      const news = incoming.filter((c) => !seenCommits.has(c.hash));
      if (!news.length) continue;
      news.forEach((c) => seenCommits.add(c.hash));
      const prefs = useStore.getState().settings.prefs;
      const who = [...new Set(news.map((c) => personName(prefs, c.author, c.email)))];
      if (push({
        id: `commits:${root}:${news[0]!.hash}`, kind: "commits", root, time: news[0]!.date,
        title: `${who.join(", ")} ${news.length > 1 ? `a ajouté ${news.length} versions` : "a ajouté une version"} à « ${getProject(root)?.name ?? root} »`,
        detail: news.slice(0, 3).map((c) => `• ${c.subject}`).join("\n"),
      }, !manual)) fresh++;
    } catch { failed = true; /* no network or repository unreachable */ }
  }
  if (manual) {
    if (fresh > 0) toast("success", `${fresh} nouveauté(s)`, { label: "Voir", run: () => useStore.setState({ noticesOpen: true }) });
    else if (failed) toast("error", "Impossible de joindre GitHub pour le moment.");
    else toast("success", "Tout est à jour : rien de nouveau.");
  }
  return fresh;
}

const reviewOf = (r: Reminder) => (r.review && r.project ? { project: r.project, file: r.file ?? null } : undefined);

/** "26 déc." in a sentence: the sentence's full stop is enough. */
const dateIn = (due: string) => shortDate(due, currentLang()).replace(/\.$/, "");
/** What was assigned to me, and what I had assigned and has just been done: announced only once, even after a restart. */
function tellTasks(teams: Team[], me: string, announce: boolean): number {
  const prefs = useStore.getState().settings.prefs;
  const nick = (login: string) => personName(prefs, `@${login}`, null, login);
  const told = new Set(seenList());
  const now: string[] = [];
  let fresh = 0;
  const say = (n: Notice) => { now.push(n.id); if (push(n, announce)) fresh++; };
  const about = (r: Reminder) => (r.project ? `\n${t("Projet « {name} »", { name: r.project })}` : "");
  for (const { org, sub, reminder: r } of givenToMe(teams, me)) {
    const id = `task:${org}:${r.id}`;
    if (told.has(id)) continue;
    const who = nick(r.author);
    const due = r.due ? t("À faire pour le {date}.", { date: dateIn(r.due) }) : "";
    say({
      id, kind: "reminder", org, sub, reminderId: r.id, time: r.created || new Date().toISOString(), review: reviewOf(r),
      title: r.review ? t("🔎 {who} vous demande une relecture", { who }) : t("📌 {who} vous confie : {text}", { who, text: r.text }),
      detail: ([r.review ? r.text + (r.file ? `\n${r.file}` : "") : "", due].filter(Boolean).join("\n") + about(r)).trim(),
    });
  }
  for (const { org, sub, reminder: r } of doneForMe(teams, me, Date.now())) {
    const id = `task-done:${org}:${r.id}`;
    if (told.has(id)) continue;
    const who = nick(r.done_by!);
    say({
      id, kind: "task-done", org, sub, time: r.done_at!, review: reviewOf(r),
      title: r.review ? t("✓ {who} a fini la relecture", { who }) : t("✓ {who} l'a fait : {text}", { who, text: r.text }),
      detail: r.review ? `${r.text}${about(r)}\n${t("Ses corrections arrivent avec sa dernière version : elles seront dans le panneau Commentaires.")}` : about(r).trim(),
    });
  }
  if (now.length) saveSeen(rememberSeen(seenList(), now));
  return fresh;
}

export function startNotifications() {
  if (timer) return;
  // Versions already pulled (by hand, in simple mode or by automatic synchronisation): the announcement disappears.
  useStore.subscribe((s) => {
    const kept = freshNotices(
      s.notices, (root) => s.projects[root]?.git?.behind, (root) => s.claims[root],
      (org, id, sub) => reminderStillOpen(s.teams?.teams ?? null, org, id, sub),
      (org, sub, n, updated) => { const seen = s.seenTopics[topicKey(org, sub, n)]; return !!seen && seen >= updated; },
    );
    if (kept.length !== s.notices.length) useStore.setState({ notices: kept });
  });
  setTimeout(() => void pollNotifications(), 4000);
  timer = setInterval(() => void pollNotifications(), POLL_MS);
  // When coming back to the window (after working elsewhere), we check again at once rather than wait.
  window.addEventListener("focus", () => { if (Date.now() - lastPoll > FOCUS_MIN_GAP_MS) void pollNotifications(); });
}

export async function answerInvitation(n: Notice, accept: boolean) {
  if (!n.invitation) return;
  try {
    await api.githubAnswerInvitation(n.invitation.id, accept);
    dismissNotice(n.id);
    if (accept) {
      toast("success", `Invitation acceptée : vous pouvez maintenant travailler sur « ${n.invitation.repo} »`, {
        label: "Cloner sur cet ordinateur", run: () => useStore.setState({ modal: { type: "clone", url: n.invitation!.clone_url }, noticesOpen: false }),
      });
    } else {
      toast("info", "Invitation refusée");
    }
  } catch (e) { toast("error", errMsg(e)); }
}

/** Official page where one accepts (or refuses) to join a team. */
export const orgInvitationUrl = (org: string) => `https://github.com/orgs/${encodeURIComponent(org)}/invitation`;

export async function fetchNewVersions(n: Notice) {
  if (!n.root) return;
  const ok = await gitPull(n.root);
  await refreshGit(n.root);
  if (ok) dismissNotice(n.id); // offline or conflict: the announcement stays, nothing has been pulled yet
}
