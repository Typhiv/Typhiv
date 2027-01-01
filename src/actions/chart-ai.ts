// "Ready-made charts from the AI" in the "Chart" window: one request, then each chart is drawn before being shown.
import { api, errMsg, type AiRequest, type DataTable } from "../api";
import { currentLang, t } from "../i18n";
import { aiConfig, otherModel, pickModel } from "../lib/ai";
import { ideaQuestion, readIdeas, type ChartIdea } from "../lib/chart-ai";
import { chartCall, chartCsv, csvColumns, docLang, type ChartOptions } from "../lib/charts";
import { getProject, useStore } from "../store";

/** Address of the data during the preview. */
export const CHART_PREVIEW = "/.typhive/graphique-apercu.csv";
export interface DrawnIdea extends ChartIdea { svg: string }
let no = 0;

/** Service that would answer; null: no AI, or not one that can answer here. */
export function chartAi(root: string): string | null {
  const cfg = aiConfig(useStore.getState().settings.prefs, root);
  return cfg.enabled && cfg.preset.kind !== "web" ? cfg.preset.label : null;
}

async function draw(root: string, table: DataTable, o: ChartOptions): Promise<string | null> {
  const cols = csvColumns(o), csv = chartCsv(table, { x: cols[0]!, ys: cols.slice(1) });
  const lang = docLang(Object.values(getProject(root)?.buffers ?? {}));
  return api.chartPreview(root, `#set text(lang: "${lang}")\n#${chartCall(o, CHART_PREVIEW)}`, csv).then((r) => r.svg, () => null);
}

/** Only the columns and the first rows of the chosen table are sent, when the user asks for it. */
export async function chartIdeas(root: string, table: DataTable, wish: string, signal: AbortSignal): Promise<DrawnIdea[]> {
  const st = useStore.getState(), cfg = aiConfig(st.settings.prefs, root), { preset } = cfg;
  if (!chartAi(root)) throw new Error(t("L'assistant IA est désactivé : activez-le dans Réglages → Assistant IA."));
  if (!st.online && !preset.offline) throw new Error(t("Vous êtes hors ligne : ce service d'IA a besoin d'internet. (Ollama et LM Studio, eux, fonctionnent hors ligne.)"));
  const ask = async (model: string): Promise<string> => {
    const requestId = `graphique-${Date.now()}-${++no}`;
    const cut = () => void api.aiStop(requestId).catch(() => false);
    const req: AiRequest = {
      provider: preset.id, kind: preset.kind as AiRequest["kind"], base: cfg.base || null, model, lang: currentLang(), scope: "none", rootPath: null, main: null, active: null,
      line: null, problems: null, unsaved: {}, quick: true, requestId, messages: [{ role: "user", content: ideaQuestion(table, wish, docLang(Object.values(getProject(root)?.buffers ?? {}))) }],
    };
    signal.addEventListener("abort", cut, { once: true });
    try { return await api.aiChat(req); } finally { signal.removeEventListener("abort", cut); }
  };
  const model = pickModel(cfg, "", { auto: false, files: 0, quick: true });
  let answer: string;
  try { answer = await ask(model); } catch (e) {
    const other = signal.aborted ? null : otherModel(preset, model, errMsg(e));
    if (!other) throw e;
    answer = await ask(other);
  }
  const out: DrawnIdea[] = [];
  // Every suggestion shown must compile.
  for (const i of readIdeas(answer, table)) { if (signal.aborted) return []; const svg = await draw(root, table, i.o); if (svg) out.push({ ...i, svg }); }
  if (!out.length && !signal.aborted) throw new Error(t("L'IA n'a rien proposé d'utilisable pour ce tableau. Précisez ce que vous voulez montrer, puis réessayez."));
  return out;
}
