/** Copies a text to the clipboard. Returns `false` (without an error) if the computer refuses. */
export async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}
