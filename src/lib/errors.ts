/** Errors of the Rust core have the form "clear message \n--\n technical detail". */
export function splitError(raw: string): { text: string; details?: string } {
  const [text, ...rest] = raw.split("\n--\n");
  const details = rest.join("\n--\n");
  return details ? { text, details } : { text };
}
