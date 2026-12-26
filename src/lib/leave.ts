/** What must be asked before closing a project (return to the home page). */
export type LeaveQuestion =
  | "none" // nothing pending: we close without asking anything
  | "send" // linked to GitHub and online: save a version (if needed) then push it
  | "send-later" // linked to GitHub but offline: save a version, pushed when the internet is back
  | "version"; // Git without GitHub: offer to save a version

export interface LeaveState {
  isRepo: boolean;
  hasRemote: boolean;
  inMerge: boolean;
  /** files modified since the last version */
  changed: number;
  /** versions not sent yet */
  ahead: number;
  online: boolean;
}

export function leaveQuestion(s: LeaveState): LeaveQuestion {
  // A merge in progress is settled in the Git panel: no version is created on top of it.
  if (!s.isRepo || s.inMerge) return "none";
  if (s.hasRemote) {
    if (!s.changed && !s.ahead) return "none";
    if (!s.online) return s.changed ? "send-later" : "none";
    return "send";
  }
  return s.changed ? "version" : "none";
}
