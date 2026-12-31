// « Prêt ? » window: what was forgotten before handing in.
import { useEffect, useState } from "react";
import { t } from "../i18n";
import { copyVideo, openFile, readSources, saveAll } from "../actions";
import { isReadOnly } from "../lib/readonly";
import { readyText, videoCalls, type VideoCall } from "../lib/videos";
import { api } from "../api";
import { editors } from "../lib/bridge";
import { checkSources, READY_GROUPS, scanText, sortIssues, type ReadyIssue } from "../lib/ready";
import { getProject, useStore } from "../store";
import { Btn, cx } from "./ui";

/** Everything left to do before handing in the document, reading all the .typ files of the project. */
async function collect(root: string): Promise<ReadyIssue[]> {
  const p = getProject(root);
  if (!p) return [];
  const list: ReadyIssue[] = [];
  const videos: (VideoCall & { file: string })[] = [];
  let full = false;
  const files = p.tree.filter((e) => !e.is_dir && /\.typ$/i.test(e.path)).slice(0, 400);
  for (const f of files) {
    const text = p.buffers[f.path] ?? (await api.readText(root, f.path).catch(() => null));
    if (text === null || text.length >= 2_000_000) continue;
    list.push(...scanText(f.path, text));
    full ||= /^[^/\n]*bibliography\([^)]*full:\s*true/m.test(text);
    videos.push(...videoCalls(text).map((v) => ({ ...v, file: f.path })));
  }
  if (videos.length) {
    const all = await api.videoStatus(root, [...new Set(videos.map((v) => v.source))]).catch(() => []);
    for (const v of videos) {
      const s = all.find((x) => x.source === v.source);
      const text = s && readyText(s);
      if (text) list.push({ kind: "video", file: v.file, line: v.line, text: `${s.name || s.source} : ${text}`, video: s });
    }
  }
  for (const d of p.compile.diagnostics.filter((x) => x.severity === "error")) {
    list.push({ kind: "error", file: d.file ?? p.main ?? "", line: d.line, text: d.message });
  }
  const refs = await api.bibAnalyze(root).catch(() => null);
  for (const [key, file, line] of refs?.missing ?? []) list.push({ kind: "ref", file, line, text: "@" + key });
  list.push(...checkSources(await readSources(root).catch(() => []), full));
  return sortIssues(list);
}

/** "Ready to hand in?" window: list of things forgotten; a click opens the place in the code. */
export function ReadyModal({ root, onClose }: { root: string; onClose: () => void }) {
  const [issues, setIssues] = useState<ReadyIssue[] | null>(null);
  const [copying, setCopying] = useState(false);
  const run = () => { setIssues(null); void collect(root).then(setIssues); };
  useEffect(run, [root]);
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);
  const go = async (i: ReadyIssue) => {
    if (i.source !== undefined) return useStore.setState({ modal: { type: "sources", root, find: i.source } });
    if (!i.file) return;
    onClose();
    await openFile(root, i.file);
    setTimeout(() => editors[root]?.goTo(i.line, 1), 40);
  };
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/50" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="max-h-[85vh] w-[680px] overflow-auto rounded-lg border border-line bg-pane p-5 shadow-2xl" role="dialog" aria-label="Prêt à rendre ?">
        <div className="mb-1 flex items-center gap-2">
          <h2 className="text-[15px] font-semibold">Prêt à rendre ?</h2>
          <Btn className="ml-auto" onClick={run} disabled={issues === null}>↻ Vérifier à nouveau</Btn>
          <Btn kind="ghost" onClick={onClose}>Fermer</Btn>
        </div>
        <p className="mb-3 text-[12px] text-dim">Ce qu'on oublie souvent avant d'envoyer un rapport. Cliquez sur une ligne pour aller à l'endroit dans le code.</p>
        {issues === null ? <p className="text-dim">Vérification…</p>
          : issues.length === 0 ? <p className="text-[13px] text-ok">✔ Rien à signaler : pas d'erreur, pas de chose à faire oubliée, toutes les figures ont une légende.</p>
          : READY_GROUPS.map(([kind, title]) => {
            const g = issues.filter((i) => i.kind === kind);
            if (!g.length) return null;
            return (
              <section key={kind} className="mb-3">
                <h3 className={cx("mb-1 text-[13px] font-semibold", kind === "error" || kind === "ref" ? "text-bad" : "text-warn")}>
                  {t(title)} <span className="font-normal text-dim">({g.length})</span>
                </h3>
                <ul className="space-y-0.5">
                  {g.slice(0, 100).map((i, k) => (
                    <li key={k} className="flex items-center gap-2">
                      <button className="flex min-w-0 flex-1 items-baseline gap-2 rounded px-1.5 py-1 text-left text-[12px] hover:bg-raise" onClick={() => void go(i)}
                        title={i.source !== undefined ? t("Ouvrir la fenêtre des sources") : t("Aller à {file}, ligne {line}", { file: i.file, line: i.line })}>
                        <span className="shrink-0 font-mono text-[11px] text-dim" data-no-i18n>{i.file}:{i.line}</span>
                        <span className="min-w-0 truncate font-mono" data-no-i18n>{i.text}</span>
                      </button>
                      {i.video && i.video.path && !i.video.inside && !i.video.online && ["ready", "ask", "denied"].includes(i.video.state) && !isReadOnly(root) && (
                        <Btn data-testid="ready-video-copy" disabled={copying} title={i.video.path} onClick={() => void (async () => { setCopying(true); if (await copyVideo(root, i.video!)) await saveAll(root); setCopying(false); run(); })()}>Copier dans le projet</Btn>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
      </div>
    </div>
  );
}
