// Settings of the AI assistant: service, model, address and key.
import { useEffect, useState } from "react";
import { api, errMsg } from "../api";
import { openExternal, setPref } from "../actions";
import { aiConfig, type AiPreset } from "../lib/ai";
import { ServiceList } from "./AiServices";
import { checkKey, forgetKeyCheck } from "../lib/key-checks";
import { t } from "../i18n";
import { toast, useStore } from "../store";
import { Btn, Field } from "./ui";

/** Settings → AI assistant: off by default; the key goes into the system keyring and is never displayed again. */
export function AiSettings() {
  const prefs = useStore((s) => s.settings.prefs);
  const cfg = aiConfig(prefs);
  const [keyRev, setKeyRev] = useState(0);
  return (
    <div className="space-y-4">
      <label className="flex items-start gap-2">
        <input type="checkbox" className="mt-1" checked={cfg.enabled} onChange={(e) => void setPref("aiEnabled", e.target.checked)} />
        <span>Activer l'assistant IA
          <span className="block text-[12px] text-dim">Ajoute un panneau « Assistant IA » à gauche. L'IA lit seulement les fichiers texte du projet ouvert. Quand elle propose des modifications, vous les acceptez ou les refusez une par une (ou toutes d'un coup) : rien ne change sans votre accord. Tout le reste de Typhiv fonctionne sans elle, et hors ligne.</span>
        </span>
      </label>
      {cfg.enabled && (
        <>
          <Field label="Service par défaut (chaque projet peut en choisir un autre, en haut du panneau)">
            <div className="max-h-64 overflow-auto rounded-md border border-line p-1"><ServiceList value={cfg.preset.id} rev={keyRev} onPick={(p) => void setPref("aiProvider", p.id)} /></div>
          </Field>
          <PresetSettings preset={cfg.preset} onKey={() => setKeyRev((n) => n + 1)} />
        </>
      )}
    </div>
  );
}

/** Model, address and key of a service (also used from the panel). `onKey`: the key was just saved or deleted. */
export function PresetSettings({ preset: p, onKey }: { preset: AiPreset; onKey?: () => void }) {
  const prefs = useStore((s) => s.settings.prefs);
  const models0 = (prefs["aiModels"] && typeof prefs["aiModels"] === "object" ? prefs["aiModels"] : {}) as Record<string, string>;
  const bases0 = (prefs["aiBases"] && typeof prefs["aiBases"] === "object" ? prefs["aiBases"] : {}) as Record<string, string>;
  const model = (models0[p.id] ?? "").trim() || p.model;
  const base = (p.editableBase ? (bases0[p.id] ?? "").trim() : "") || p.base;
  const [hasKey, setHasKey] = useState<boolean | null>(null);
  const [key, setKey] = useState("");
  const [models, setModels] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [freeOnly, setFreeOnly] = useState(true);

  useEffect(() => {
    setHasKey(null); setKey(""); setModels(null);
    if (p.needsKey) void api.aiKeyStatus(p.id).then(setHasKey).catch(() => setHasKey(false));
  }, [p.id, p.needsKey]);

  if (p.kind === "web") {
    return <p className="text-[12px] text-dim">{p.note}</p>;
  }

  const setMap = (name: "aiModels" | "aiBases", value: string) => {
    const cur = (prefs[name] && typeof prefs[name] === "object" ? prefs[name] : {}) as Record<string, string>;
    void setPref(name, { ...cur, [p.id]: value.trim() });
  };
  const saveKey = async (v: string) => {
    try {
      await api.aiKeySet(p.id, v);
      forgetKeyCheck(p.id);
      setHasKey(!!v.trim()); setKey(""); onKey?.();
      if (!v.trim()) return toast("success", "Clé supprimée.");
      const check = useStore.getState().online ? await checkKey(p, base) : "unknown";
      if (check === "bad") toast("error", "Ce service refuse la clé enregistrée : vérifiez qu'elle est copiée en entier, ou créez-en une autre.");
      else toast("success", check === "ok" ? "Clé enregistrée, et acceptée par le service." : "Clé enregistrée dans le trousseau de l'ordinateur.");
    } catch (e) { toast("error", errMsg(e)); }
  };
  const listModels = async () => {
    setBusy(true);
    try { setModels(await api.aiModels(p.id, p.kind as "ollama" | "gemini" | "claude" | "openai", base || null)); }
    catch (e) { setModels(null); toast("error", errMsg(e)); }
    finally { setBusy(false); }
  };
  const isFree = (m: string) => m.endsWith(":free") || m === "openrouter/free";
  const hasFree = !!models?.some(isFree);
  const shown = models && hasFree && freeOnly ? models.filter(isFree) : models;

  return (
    <div className="space-y-3">
      <p className="text-[12px] text-dim">{p.note}</p>
      {p.editableBase && (
        <Field label="Adresse du service">
          <input key={p.id + "b"} defaultValue={base} placeholder={p.base || "http://localhost:11434"} className="w-full px-2 py-1.5 font-mono text-[12px]" onBlur={(e) => setMap("aiBases", e.target.value)} />
        </Field>
      )}
      {p.needsKey && (
        <Field label="Clé du service">
          <div className="flex gap-2">
            <input type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} className="min-w-0 flex-1 px-2 py-1.5 font-mono text-[12px]"
              placeholder={hasKey ? "Une clé est enregistrée (collez-en une autre pour la remplacer)" : "Collez votre clé ici"} />
            <Btn kind="primary" disabled={!key.trim()} onClick={() => void saveKey(key)}>Enregistrer</Btn>
            {hasKey && <Btn kind="ghost" onClick={() => void saveKey("")}>Supprimer</Btn>}
          </div>
        </Field>
      )}
      <Field label="Modèle">
        <div className="flex gap-2">
          <input key={p.id + model} defaultValue={model} className="min-w-0 flex-1 px-2 py-1.5 font-mono text-[12px]" onBlur={(e) => setMap("aiModels", e.target.value)} />
          <Btn disabled={busy || (p.needsKey && !hasKey)} title={p.needsKey && !hasKey ? "Enregistrez d'abord la clé" : "Demander au service la liste de ses modèles"} onClick={() => void listModels()}>
            {busy ? "Recherche…" : "Modèles disponibles"}
          </Btn>
        </div>
      </Field>
      <label className="flex items-start gap-2 text-[12px]" data-agent>
        <input type="checkbox" className="mt-0.5" checked={prefs["aiAgent"] !== false} onChange={(e) => void setPref("aiAgent", e.target.checked)} />
        <span>L'IA consulte le projet elle-même : elle cherche, lit la documentation de Typst, essaie ses modifications et peut regarder la page. Plus précis, mais plusieurs appels par question.</span>
      </label>
      {prefs["aiAgent"] !== false && (
        <label className="flex items-start gap-2 text-[12px]" data-web>
          <input type="checkbox" className="mt-0.5" checked={prefs["aiWeb"] !== false} onChange={(e) => void setPref("aiWeb", e.target.checked)} />
          <span>L'IA peut se renseigner sur internet : documentation officielle de Typst, exemples et forum. Pour tout autre site, elle vous demande d'abord.</span>
        </label>
      )}
      {p.light && (
        <label className="flex items-start gap-2 text-[12px]" data-auto-model>
          <input type="checkbox" className="mt-0.5" checked={prefs["aiAutoModel"] !== false} onChange={(e) => void setPref("aiAutoModel", e.target.checked)} />
          <span>{t("Questions simples : utiliser le modèle léger « {light} » (moins de quota et de jetons). Pour modifier, créer ou lire un PDF : le modèle normal.", { light: p.light })}</span>
        </label>
      )}
      <label className="flex items-start gap-2 text-[12px]" data-next-ai>
        <input type="checkbox" className="mt-0.5" disabled={prefs["nextEdit"] === false} checked={prefs["nextEditAi"] === true} onChange={(e) => void setPref("nextEditAi", e.target.checked)} />
        <span>L'IA propose aussi la suite de vos modifications dans le code. Après une retouche, elle reçoit d'elle-même le passage autour (environ 60 lignes) : cela utilise votre quota, ou coûte un peu avec un service payant.</span>
      </label>
      {models && (
        <div className="space-y-1">
          {hasFree && <label className="flex items-center gap-2 text-[12px]"><input type="checkbox" checked={freeOnly} onChange={(e) => setFreeOnly(e.target.checked)} /> Seulement les modèles gratuits (« :free »)</label>}
          {shown && shown.length === 0
            ? <p className="text-[12px] text-dim">{p.id === "ollama" ? "Aucun modèle installé. Dans un terminal :" : "Aucun modèle trouvé."} {p.id === "ollama" && <code data-no-i18n>ollama pull qwen2.5-coder:7b</code>}</p>
            : <div className="flex max-h-40 flex-wrap gap-1 overflow-auto" data-no-i18n>{shown!.map((m) => (
                <button key={m} className={"rounded px-2 py-0.5 font-mono text-[11px] hover:bg-line " + (m === model ? "bg-acc text-[var(--on-acc)]" : "bg-raise")}
                  onClick={() => { setMap("aiModels", m); setModels(null); toast("success", `Modèle choisi : ${m}`); }}>{m}</button>
              ))}</div>}
        </div>
      )}
      {p.link && <button className="text-[12px] text-acc hover:underline" onClick={() => void openExternal(p.link)}>{p.needsKey ? "Obtenir une clé" : "Télécharger le programme"} ↗</button>}
      <p className="rounded border border-line p-2 text-[12px] text-dim">
        Confidentialité : {p.offline ? "le texte reste sur cet ordinateur." : "le texte de vos questions et des fichiers lus est envoyé à ce service sur internet. N'utilisez pas l'IA sur des documents confidentiels."}
        {p.needsKey && " La clé est rangée dans le trousseau de l'ordinateur, jamais dans le projet ni sur GitHub."}
      </p>
    </div>
  );
}
