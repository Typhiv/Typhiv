/**
 * Name of the main key, according to the computer's keyboard:
 * - a letter = the one written on the key (`key`): on a Swiss or German keyboard (QWERTZ), the Z key gives "Z",
 *   on a French keyboard (AZERTY), the A key gives "A";
 * - if the key does not give a Latin letter (Cyrillic or Greek keyboard, or Option + letter on Mac giving "Ω"…),
 *   its position is taken (`code`), so that the shortcut works anyway;
 * - a digit of the top row = its digit, even when the key types "&" or "é" (AZERTY);
 * - the other keys (F5, Enter, arrows, signs) keep their position name, as before.
 */
function keyName(e: Pick<KeyboardEvent, "key" | "code">): string {
  if (/^[a-z]$/i.test(e.key)) return e.key.toUpperCase();
  const pos = /^Key([A-Z])$/.exec(e.code);
  if (pos) return pos[1]!;
  return e.code.replace(/^(Key|Digit)/, "");
}

/** Turns a keyboard event into "Ctrl+Alt+1", or null if only a modifier key is pressed. */
export function combo(e: Pick<KeyboardEvent, "key" | "code" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey">): string | null {
  // Choosing a suggestion in a list (a contact's name…) sends a "key" without a name: it is not a shortcut.
  if (!e.key || !e.code || ["Control", "Alt", "Shift", "Meta", "AltGraph"].includes(e.key)) return null;
  const parts: string[] = [];
  if (e.ctrlKey) parts.push("Ctrl");
  if (e.metaKey) parts.push("Cmd");
  if (e.altKey) parts.push("Alt");
  if (e.shiftKey) parts.push("Shift");
  parts.push(keyName(e));
  return parts.join("+");
}

import { checkCombo, readOverrides } from "./keymap";

/** Validates a snippet's shortcut: no conflict with an action of the application nor another snippet. */
export function validateShortcut(c: string, taken: { id: string; shortcut: string; name: string }[], selfId: string, prefs: Record<string, unknown> = {}): string | null {
  return checkCombo(c, readOverrides(prefs), selfId, taken);
}
