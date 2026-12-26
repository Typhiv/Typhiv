// People's names: the nickname given in "My contacts" (home page, Sharing panel) comes before the Git name,
// often incomprehensible (nickname, address "12345+login@users.noreply.github.com"…).

export interface Contact { login: string; nick: string }

export const contactsOf = (prefs: Record<string, unknown>): Contact[] => {
  const v = prefs["contacts"];
  return Array.isArray(v) ? (v as Contact[]).filter((c) => c && typeof c.login === "string") : [];
};

/** Adds a contact (without a nickname: their login). Already present or impossible login: says so, without changing anything. */
export function addContact(list: Contact[], login: string, nick: string): Contact[] | "exists" | "invalid" {
  const l = login.trim().replace(/^https?:\/\/(www\.)?github\.com\//i, "").replace(/^@/, "").replace(/\/+$/, "");
  if (!/^[A-Za-z0-9](?:[A-Za-z0-9_-]{0,38})$/.test(l)) return "invalid";
  if (list.some((c) => c.login.toLowerCase() === l.toLowerCase())) return "exists";
  return [...list, { login: l, nick: nick.trim() || l }];
}

/** Changes a nickname (empty: the login). Same list if nothing changes. */
export function renameContact(list: Contact[], login: string, nick: string): Contact[] {
  const n = nick.trim() || login;
  return list.some((c) => c.login === login && c.nick !== n) ? list.map((c) => (c.login === login ? { ...c, nick: n } : c)) : list;
}

/** GitHub login hidden in a GitHub "noreply" address (`123+login@…` or `login@…`). */
export function loginFromEmail(email: string | null | undefined): string | null {
  const m = /^(?:\d+\+)?([A-Za-z0-9-]+)@users\.noreply\.github\.com$/i.exec((email ?? "").trim());
  return m ? m[1]! : null;
}

/**
 * Name to display for a person: the contact's nickname if recognised (GitHub login given, login taken from
 * the noreply address, or Git name identical to the login or nickname), otherwise the Git name as is.
 */
export function personName(prefs: Record<string, unknown>, name: string, email?: string | null, login?: string | null): string {
  const contacts = contactsOf(prefs);
  const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
  const candidates = [login, loginFromEmail(email), name].filter((x): x is string => !!x && !!x.trim());
  for (const id of candidates) {
    const c = contacts.find((x) => same(x.login, id));
    if (c) return c.nick?.trim() || c.login;
  }
  return name || login || loginFromEmail(email) || "?";
}
