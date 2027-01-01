// AI services as a list: badge, name, model and state ("Ready", "Key missing"…). Used by the panel and the settings.
// The badges are plain coloured initials: official logos are registered trademarks.
import { useEffect, useState } from "react";
import { api } from "../api";
import { AI_GROUPS, AI_PRESETS, aiConfig, needsSettings, SERVICE_STATES, serviceState, shortList, STATE_REASONS, type AiPreset, type KeyCheck } from "../lib/ai";
import { checkKey } from "../lib/key-checks";
import { t } from "../i18n";
import { useStore } from "../store";
import { cx } from "./ui";

const BADGES: Record<string, [string, string]> = {
  gemini: ["G", "#1a73e8"], web: ["⧉", "#5f6b7a"], openrouter: ["OR", "#5b4bdb"], groq: ["gq", "#d9481c"], nvidia: ["N", "#4c7a00"],
  ollama: ["O", "#3d3d3d"], lmstudio: ["LM", "#6741d9"], claude: ["C", "#b8532f"], openai: ["AI", "#0b7a5d"], deepseek: ["D", "#3552d4"],
  mistral: ["M", "#c2410c"], xai: ["x", "#333333"], cerebras: ["Ce", "#b4320f"], other: ["+", "#5f6b7a"],
};

export function ServiceBadge({ id, size = 24 }: { id: string; size?: number }) {
  const [text, bg] = BADGES[id] ?? ["?", "#5f6b7a"];
  return <span aria-hidden data-no-i18n className="grid shrink-0 place-items-center rounded-md font-semibold text-white" style={{ width: size, height: size, background: bg, fontSize: size * 0.42 }}>{text}</span>;
}

/** Saved keys, service by service (only yes or no: the key itself is never read here). */
export function useKeys(rev: unknown): Record<string, boolean> | null {
  const [keys, setKeys] = useState<Record<string, boolean> | null>(null);
  useEffect(() => {
    let alive = true;
    void Promise.all(AI_PRESETS.filter((p) => p.needsKey).map(async (p) => [p.id, await api.aiKeyStatus(p.id).catch(() => false)] as const))
      .then((l) => { if (alive) setKeys(Object.fromEntries(l)); });
    return () => { alive = false; };
  }, [rev]);
  return keys;
}

export function ServiceList({ value, onPick, rev }: { value: string; /** `settings`: this service needs something before it works (key missing, refused…). */ onPick: (p: AiPreset, settings: boolean) => void; rev?: unknown }) {
  const prefs = useStore((s) => s.settings.prefs);
  const online = useStore((s) => s.online);
  const keys = useKeys(rev);
  const [checks, setChecks] = useState<Record<string, KeyCheck>>({});
  useEffect(() => {
    if (!keys || !online) return;
    let alive = true;
    setChecks({});
    for (const p of AI_PRESETS) if (keys[p.id]) void checkKey(p, aiConfig({ ...useStore.getState().settings.prefs, aiProvider: p.id }).base).then((c) => { if (alive) setChecks((l) => ({ ...l, [p.id]: c })); });
    return () => { alive = false; };
  }, [keys, online]);
  const { first, others } = shortList(value, keys);
  const row = (p: AiPreset) => {
    const st = serviceState(p, online, keys ? !!keys[p.id] : null, checks[p.id] ?? null);
    const model = aiConfig({ ...prefs, aiProvider: p.id }).model;
    return (
      <button key={p.id} type="button" role="radio" aria-checked={p.id === value} title={st && STATE_REASONS[st] ? `${t(STATE_REASONS[st]!)}\n${t(p.note)}` : p.note} data-service={p.id} onClick={() => onPick(p, needsSettings(st))}
        className={cx("flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-raise", p.id === value && "bg-raise")}>
        <ServiceBadge id={p.id} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[12px] font-medium">{p.label}</span>
          {model && <span className="block truncate text-[10px] text-dim" data-no-i18n>{model}</span>}
        </span>
        {st && <span className={cx("shrink-0 text-[11px]", st === "ready" ? "text-ok" : st === "badkey" ? "text-warn" : "text-dim")} data-state={st}>{SERVICE_STATES[st]}</span>}
      </button>
    );
  };
  return (
    <div role="radiogroup" aria-label="Service d'IA" className="space-y-2" data-services>
      <div data-first>{first.map(row)}</div>
      {others.length > 0 && (
        <details data-others>
          <summary className="cursor-pointer rounded-md px-2 py-1 text-[12px] text-dim hover:bg-raise">{t("Autres services ({n})", { n: String(others.length) })}</summary>
          <p className="px-2 py-1 text-[11px] text-dim">Pas encore essayés en vrai avec Typhiv : ils devraient marcher, mais ce n'est pas vérifié.</p>
          {AI_GROUPS.map(([g, label]) => {
            const list = others.filter((p) => p.group === g);
            return list.length > 0 && (
              <div key={g} className="pb-1">
                <div className="px-2 pb-0.5 text-[11px] text-dim">{label}</div>
                {list.map(row)}
              </div>
            );
          })}
        </details>
      )}
    </div>
  );
}
