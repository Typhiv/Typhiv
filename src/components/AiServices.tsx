// Services d'IA en liste : pastille, nom, modèle et état (« Prêt », « Clé manquante »…). Sert au panneau et aux réglages.
// Les pastilles sont de simples initiales en couleur : les logos officiels sont des marques déposées.
import { useEffect, useState } from "react";
import { api } from "../api";
import { AI_GROUPS, AI_PRESETS, aiConfig, SERVICE_STATES, serviceState, type AiPreset } from "../lib/ai";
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

/** Clés enregistrées, service par service (seulement oui ou non : la clé elle-même n'est jamais lue ici). */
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

export function ServiceList({ value, onPick, rev }: { value: string; onPick: (p: AiPreset) => void; rev?: unknown }) {
  const prefs = useStore((s) => s.settings.prefs);
  const online = useStore((s) => s.online);
  const keys = useKeys(rev);
  return (
    <div role="radiogroup" aria-label="Service d'IA" className="space-y-2" data-services>
      {AI_GROUPS.map(([g, label]) => (
        <div key={g}>
          <div className="px-2 pb-0.5 text-[11px] text-dim">{label}</div>
          {AI_PRESETS.filter((p) => p.group === g).map((p) => {
            const st = serviceState(p, online, keys ? !!keys[p.id] : null);
            const model = aiConfig({ ...prefs, aiProvider: p.id }).model;
            return (
              <button key={p.id} type="button" role="radio" aria-checked={p.id === value} title={p.note} data-service={p.id} onClick={() => onPick(p)}
                className={cx("flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-raise", p.id === value && "bg-raise")}>
                <ServiceBadge id={p.id} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12px] font-medium">{p.label}</span>
                  {model && <span className="block truncate text-[10px] text-dim" data-no-i18n>{model}</span>}
                </span>
                {st && <span className={cx("shrink-0 text-[11px]", st === "ready" ? "text-ok" : st === "nokey" ? "text-warn" : "text-dim")} data-state={st}>{SERVICE_STATES[st]}</span>}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}
