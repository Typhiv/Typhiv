// Snippets in VS Code format (`$1`, `${1:text}`, `${1|a,b|}`, `$0`) → CodeMirror template (`${1:text}`, `${}`).
// The braces of Typst code are escaped so as not to be taken for fields.

const esc = (s: string) => s.replace(/[{}]/g, (c) => "\\" + c);

export function toCmTemplate(body: string): string {
  let out = "";
  let i = 0;
  while (i < body.length) {
    const ch = body[i]!;
    if (ch === "\\" && (body[i + 1] === "$" || body[i + 1] === "\\" || body[i + 1] === "}")) {
      out += esc(body[i + 1]!);
      i += 2;
      continue;
    }
    if (ch === "$") {
      const rest = body.slice(i + 1);
      let m = /^(\d+)/.exec(rest);
      if (m) { out += `\${${m[1]}}`; i += 1 + m[0].length; continue; }
      m = /^\{(\d+)\}/.exec(rest);
      if (m) { out += `\${${m[1]}}`; i += 1 + m[0].length; continue; }
      m = /^\{(\d+):([^{}$]*)\}/.exec(rest);
      if (m) { out += `\${${m[1]}:${esc(m[2]!)}}`; i += 1 + m[0].length; continue; }
      m = /^\{(\d+)\|([^|{}]*)\|\}/.exec(rest);
      if (m) { out += `\${${m[1]}:${esc(m[2]!.split(",")[0]!)}}`; i += 1 + m[0].length; continue; }
      m = /^(?:\{[A-Z_a-z]\w*(?::[^{}]*)?\}|[A-Z_a-z]\w*)/.exec(rest);
      if (m) { // unknown VS Code variable (TM_FILENAME…): ignored
        const dflt = /^\{[A-Z_a-z]\w*:([^{}]*)\}/.exec(rest);
        out += dflt ? esc(dflt[1]!) : "";
        i += 1 + m[0].length;
        continue;
      }
    }
    out += esc(ch);
    i++;
  }
  return out;
}

/** True if the text contains at least one field to fill in (otherwise it is inserted as is). */
export const hasFields = (body: string) => /(^|[^\\])\$(\d|\{\d)/.test(body);

// ───────── .code-snippets file ─────────

export interface VsSnippet { name: string; prefix: string; body: string; description: string }

/** Removes comments and trailing commas (VS Code's .code-snippets are JSON "with comments"). */
export function parseJsonc(text: string): unknown {
  let out = "";
  let inStr = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (inStr) {
      out += c;
      if (c === "\\") out += text[++i] ?? "";
      else if (c === '"') inStr = false;
    } else if (c === '"') { inStr = true; out += c; }
    else if (c === "/" && text[i + 1] === "/") { while (i < text.length && text[i] !== "\n") i++; out += "\n"; }
    else if (c === "/" && text[i + 1] === "*") { i += 2; while (i < text.length && !(text[i] === "*" && text[i + 1] === "/")) i++; i++; }
    else out += c;
  }
  return JSON.parse(out.replace(/,(\s*[}\]])/g, "$1"));
}

export function parseCodeSnippets(text: string): VsSnippet[] {
  if (!text.trim()) return [];
  const data = parseJsonc(text);
  if (!data || typeof data !== "object" || Array.isArray(data)) return [];
  // File sometimes written by hand: anything without the right form is ignored or converted to text.
  const str = (v: unknown) => (typeof v === "string" ? v : typeof v === "number" || typeof v === "boolean" ? String(v) : "");
  return Object.entries(data as Record<string, unknown>).flatMap(([name, raw]) => {
    if (!raw || typeof raw !== "object") return [];
    const d = raw as { prefix?: unknown; body?: unknown; description?: unknown };
    if (d.body === undefined || d.body === null) return [];
    const prefix = Array.isArray(d.prefix) ? str(d.prefix[0]) : str(d.prefix);
    const body = Array.isArray(d.body) ? d.body.map(str).join("\n") : str(d.body);
    return [{ name, prefix, body, description: str(d.description) }];
  });
}

export function stringifyCodeSnippets(list: VsSnippet[]): string {
  const o: Record<string, unknown> = {};
  for (const s of list) {
    o[s.name] = { prefix: s.prefix, body: s.body.split("\n"), ...(s.description ? { description: s.description } : {}) };
  }
  return JSON.stringify(o, null, 2) + "\n";
}
