// Directory of the people who can be mentioned with "@" in a comment: the address book (nickname or
// login), the members of your teams, and the real Git names of the project's authors. An "@word" matching
// nobody is just a word: it does not appear as a person. Rules without side effects, tested alone.
import { loginFromEmail, type Contact } from "./people";

export interface KnownPerson {
  /** Displayed name: the contact's nickname, otherwise the real name, otherwise the GitHub login. */
  label: string;
  login: string | null;
  /** This is you. */
  me: boolean;
  /**
   * What is written after "@" to mention them (without a space): their first name if they are the only one with
   * it, otherwise the full name.
   */
  handle: string;
}

export interface Directory {
  people: KnownPerson[];
  /** The person mentioned by "@name", or `null` if this name is nobody's. */
  find: (name: string) => KnownPerson | null;
}

/** Comparable form of a name: without accents, capitals, spaces or punctuation ("Léa Martin" = "lea-martin" = "@LeaMartin"). */
export const nameKey = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const firstWord = (s: string) => s.trim().split(/\s+/)[0] ?? "";

export interface DirectorySources {
  contacts: Contact[];
  /** Your GitHub accounts, and your other names ("My nicknames"). */
  me: { accounts: { login: string; name?: string | null }[]; nicknames: string[] };
  /** GitHub logins of the members of your teams and of the people with access. */
  logins: string[];
  /** Authors of the project's versions, as Git names them. */
  authors: { name: string; email?: string | null }[];
}

interface Draft { login: string | null; nick: string | null; names: string[]; me: boolean }

export function buildDirectory(src: DirectorySources): Directory {
  const list: Draft[] = [];
  const same = (a: string | null, b: string | null) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
  const byLogin = (login: string) => {
    let p = list.find((x) => same(x.login, login));
    if (!p) { p = { login, nick: null, names: [], me: false }; list.push(p); }
    return p;
  };
  const addName = (p: Draft, n: string | null | undefined) => { const v = n?.trim(); if (v && nameKey(v) && !p.names.some((x) => nameKey(x) === nameKey(v))) p.names.push(v); };

  // You first: if two people have the same name, a message aimed at you is never missed.
  let self: Draft | null = null;
  for (const a of src.me.accounts) { const p = byLogin(a.login); p.me = true; addName(p, a.name); self ??= p; }
  if (src.me.nicknames.length) {
    if (!self) { self = { login: null, nick: null, names: [], me: true }; list.push(self); }
    for (const n of src.me.nicknames) addName(self, n);
  }
  for (const c of src.contacts) { const login = c.login.trim(); if (!login) continue; const p = byLogin(login); if (c.nick?.trim()) p.nick = c.nick.trim(); }
  for (const l of src.logins) if (l.trim()) byLogin(l.trim());
  for (const a of src.authors) {
    const name = a.name?.trim();
    if (!name || !nameKey(name)) continue;
    const login = loginFromEmail(a.email);
    const k = nameKey(name);
    const known = (login && list.find((x) => same(x.login, login))) || list.find((x) => [x.login, x.nick, ...x.names].some((n) => n && nameKey(n) === k));
    if (known) addName(known, name);
    else list.push({ login, nick: null, names: [name], me: false });
  }

  // Full names first (first come, first served), then first names, only when a single person has it.
  const index = new Map<string, number>();
  const all = (p: Draft) => [p.login, p.nick, ...p.names].filter((x): x is string => !!x);
  list.forEach((p, i) => { for (const n of all(p)) { const k = nameKey(n); if (k && !index.has(k)) index.set(k, i); } });
  const firsts = new Map<string, Set<number>>();
  list.forEach((p, i) => { for (const n of [p.nick, ...p.names]) if (n && /\s/.test(n.trim())) { const k = nameKey(firstWord(n)); if (k.length >= 2) (firsts.get(k) ?? firsts.set(k, new Set()).get(k)!).add(i); } });
  for (const [k, who] of firsts) if (who.size === 1 && !index.has(k)) index.set(k, [...who][0]!);

  const people = list.map((p, i): KnownPerson => {
    const label = p.nick ?? p.names[0] ?? p.login!;
    const short = firstWord(label);
    const writable = (s: string) => s.replace(/\s+/g, "-").replace(/[^\p{L}\p{N}_.-]/gu, "").replace(/^[^\p{L}\p{N}]+|[._-]+$/gu, "");
    const handle = [short, label, p.login ?? ""].map(writable).find((h) => h && index.get(nameKey(h)) === i) ?? writable(label);
    return { label, login: p.login, me: p.me, handle };
  });
  return { people, find: (name) => { const k = nameKey(name); const i = k ? index.get(k) : undefined; return i === undefined ? null : people[i]!; } };
}
