// Outbox of the "Team" space: what is written offline (reminders, discussions, replies, close / reopen)
// is kept on the computer, displayed at once with "⏳ waiting to be sent", then sent in order when the
// internet is back (see src/actions/team.ts). Here: the pure logic, without GitHub or storage, hence easy to test.
import type { Reminder, ReminderOp, Topic } from "../api";

export type OutboxOp =
  | { kind: "reminder"; op: ReminderOp }
  | { kind: "topic"; title: string; body: string }
  | { kind: "reply"; number: number; body: string }
  | { kind: "topic_open"; number: number; open: boolean };

export interface OutboxItem {
  /** Local identifier ("local:…"): also used as the identifier of a reminder added offline. */
  id: string;
  org: string;
  sub: string | null;
  /** Date of writing (ISO): displayed on pending replies and topics. */
  created: string;
  op: OutboxOp;
  /** Refusal by GitHub (permissions, project deleted…): we no longer retry on our own, the user chooses. */
  error?: string | null;
}

/** Maximum number of items kept (beyond this, we refuse rather than grow endlessly). */
export const OUTBOX_MAX = 300;

export const LOCAL_PREFIX = "local:";
export const isLocalId = (id: string) => id.startsWith(LOCAL_PREFIX);
let counter = 0;
export const newLocalId = () => `${LOCAL_PREFIX}${Date.now().toString(36)}-${(counter++).toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

const sameSpace = (it: OutboxItem, org: string, sub: string | null) => it.org.toLowerCase() === org.toLowerCase() && (it.sub ?? null) === (sub ?? null);

/**
 * Adds an item to the queue, merging what cancels or replaces something:
 * - ticking / unticking (or closing / reopening) the same element several times: only the last choice counts, and if it
 *   comes back
 *   to the known GitHub state (`current`), there is nothing left to send;
 * - deleting a reminder added offline: its addition is simply removed;
 * - deleting a reminder: pending ticks on that reminder no longer make sense.
 */
export function enqueue(list: OutboxItem[], item: OutboxItem, current?: boolean): OutboxItem[] {
  const op = item.op;
  if (op.kind === "reminder") {
    const r = op.op;
    if (r.kind === "delete" && isLocalId(r.id)) return list.filter((x) => x.id !== r.id);
    if (r.kind === "set_done" && isLocalId(r.id)) return list; // a reminder not sent yet cannot be ticked
    if (r.kind === "set_done" || r.kind === "delete") {
      const rest = list.filter((x) => !(sameSpace(x, item.org, item.sub) && x.op.kind === "reminder" && x.op.op.kind === "set_done" && x.op.op.id === r.id));
      if (r.kind === "set_done" && current === r.done) return rest;
      if (r.kind === "delete" && rest.some((x) => sameSpace(x, item.org, item.sub) && x.op.kind === "reminder" && x.op.op.kind === "delete" && x.op.op.id === r.id)) return rest;
      return [...rest, item];
    }
  }
  if (op.kind === "topic_open") {
    const rest = list.filter((x) => !(sameSpace(x, item.org, item.sub) && x.op.kind === "topic_open" && x.op.number === op.number));
    return current === op.open ? rest : [...rest, item];
  }
  return [...list, item];
}

/**
 * An action done directly online replaces what was still waiting for the same reminder or discussion
 * (for example a tick refused earlier): otherwise, an old choice could leave later and overwrite it.
 */
export function supersede(list: OutboxItem[], org: string, sub: string | null, op: OutboxOp): OutboxItem[] {
  const target = (o: OutboxOp) =>
    o.kind === "reminder" && o.op.kind !== "add" ? `r:${o.op.id}` : o.kind === "topic_open" ? `t:${o.number}` : null;
  const key = target(op);
  if (!key) return list;
  return list.filter((x) => !(sameSpace(x, org, sub) && target(x.op) === key));
}

/** Removes an item ("Cancel"). */
export const cancel = (list: OutboxItem[], id: string) => list.filter((x) => x.id !== id);

/**
 * Temporary error (no internet, GitHub overloaded, sign-in to redo, file modified at the same time by a colleague):
 * the item is kept and we will retry later. Otherwise it is a refusal (permissions, data refused): retrying would be useless.
 */
export function isTransient(msg: string): boolean {
  return /^Erreur réseau/.test(msg)
    || /^Erreur GitHub : HTTP (5\d\d|429)/.test(msg)
    || msg.includes("limite atteinte")
    || msg.includes("reconnectez-vous")
    || msg.includes("Connectez-vous à GitHub")
    || msg.includes("changent beaucoup en ce moment")
    || /connexion internet|Pas de connexion|timed out|délai/i.test(msg);
}

/** Reads the queue kept on the computer; any malformed element is discarded (never an error). */
export function parseOutbox(raw: string | null): OutboxItem[] {
  if (!raw) return [];
  let v: unknown;
  try { v = JSON.parse(raw); } catch { return []; }
  if (!Array.isArray(v)) return [];
  return v.filter((x): x is OutboxItem => {
    if (!x || typeof x !== "object") return false;
    const it = x as Partial<OutboxItem>;
    const op = it.op as Partial<OutboxOp> | undefined;
    if (typeof it.id !== "string" || typeof it.org !== "string" || typeof it.created !== "string" || !op) return false;
    if (it.sub !== null && typeof it.sub !== "string") return false;
    switch (op.kind) {
      case "reminder": {
        const r = (op as { op?: Partial<ReminderOp> }).op;
        return !!r && (r.kind === "add" ? typeof (r as { text?: unknown }).text === "string" : (r.kind === "set_done" || r.kind === "delete") && typeof (r as { id?: unknown }).id === "string");
      }
      case "topic": return typeof (op as { title?: unknown }).title === "string" && typeof (op as { body?: unknown }).body === "string";
      case "reply": return typeof (op as { number?: unknown }).number === "number" && typeof (op as { body?: unknown }).body === "string";
      case "topic_open": return typeof (op as { number?: unknown }).number === "number" && typeof (op as { open?: unknown }).open === "boolean";
      default: return false;
    }
  });
}

// ───────────── display: what the user sees while waiting for the sending ─────────────

export interface PendingInfo { pending?: { id: string; error: string | null; what: "add" | "done" | "delete" } }
export type ShownReminder = Reminder & PendingInfo;

/** Reminders of a space as they will be after sending: pending additions, ticks and deletions are already visible. */
export function applyReminders(list: Reminder[], items: OutboxItem[], org: string, sub: string | null, me: string): ShownReminder[] {
  let out: ShownReminder[] = list.map((r) => ({ ...r }));
  for (const it of items) {
    if (!sameSpace(it, org, sub) || it.op.kind !== "reminder") continue;
    const r = it.op.op;
    const pending = (what: "add" | "done" | "delete") => ({ id: it.id, error: it.error ?? null, what });
    if (r.kind === "add") {
      out.push({ id: it.id, text: r.text, due: r.due, project: r.project, author: me, created: it.created, done_by: null, done_at: null, assignee: r.assignee ?? null, file: r.file ?? null, review: !!r.review, pending: pending("add") });
    } else if (r.kind === "set_done") {
      out = out.map((x) => (x.id === r.id ? { ...x, done_by: r.done ? me : null, done_at: r.done ? it.created : null, pending: pending("done") } : x));
    } else {
      out = out.map((x) => (x.id === r.id ? { ...x, pending: pending("delete") } : x));
    }
  }
  return out;
}

export type ShownTopic = Topic & { pendingOpen?: { id: string; error: string | null } };

/** Discussions of a space with the pending "close / reopen" already applied. */
export function applyTopics(list: Topic[], items: OutboxItem[], org: string, sub: string | null): ShownTopic[] {
  return list.map((tp) => {
    const it = items.find((x) => sameSpace(x, org, sub) && x.op.kind === "topic_open" && x.op.number === tp.number);
    return it && it.op.kind === "topic_open" ? { ...tp, open: it.op.open, pendingOpen: { id: it.id, error: it.error ?? null } } : tp;
  });
}

/** Discussions started offline, not sent yet. */
export const pendingTopics = (items: OutboxItem[], org: string, sub: string | null) =>
  items.filter((x): x is OutboxItem & { op: { kind: "topic"; title: string; body: string } } => sameSpace(x, org, sub) && x.op.kind === "topic");

/** Replies written offline in a topic, not sent yet. */
export const pendingReplies = (items: OutboxItem[], org: string, sub: string | null, number: number) =>
  items.filter((x): x is OutboxItem & { op: { kind: "reply"; number: number; body: string } } => sameSpace(x, org, sub) && x.op.kind === "reply" && x.op.number === number);
