// System "Open" and "Save" windows. They go through our command `file_dialog`, not directly through the
// Tauri module: when the window does not open, the latter crashes without ever answering, and the button seems to do nothing
// (seen on Windows in December 2026, just before Typhiv froze).
import { api, errMsg } from "../api";
import { toast } from "../store";

export interface DialogFilter { name: string; extensions: string[] }
interface Options { title?: string; defaultPath?: string; filters?: DialogFilter[] }

async function ask(mode: "open" | "folder" | "save", multiple: boolean, o: Options): Promise<string[] | null> {
  try {
    return await api.fileDialog({ mode, multiple, title: o.title ?? null, defaultPath: o.defaultPath ?? null, filters: o.filters ?? [] });
  } catch (e) {
    // Always said: a button that does nothing suggests that Typhiv is stuck.
    toast("error", errMsg(e));
    return null;
  }
}

export function open(o: Options & { multiple: true; directory?: false }): Promise<string[] | null>;
export function open(o: Options & { multiple?: false; directory?: boolean }): Promise<string | null>;
export async function open(o: Options & { multiple?: boolean; directory?: boolean }): Promise<string[] | string | null> {
  const r = await ask(o.directory ? "folder" : "open", !!o.multiple, o);
  return o.multiple ? r : r?.[0] ?? null;
}

export const save = async (o: Options): Promise<string | null> => (await ask("save", false, o))?.[0] ?? null;
