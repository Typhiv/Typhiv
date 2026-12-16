// Deux modèles pour une même demande : si le premier tarde, l'autre part en parallèle et le premier qui répond est gardé.
// Aucune durée limite : un modèle lent continue tant que personne n'a répondu.

/** Durées (ms). Modifiables par les tests. */
export const RELAY = {
  /** Silence après lequel l'autre modèle est lancé aussi. */
  after: 10_000,
  /** Même chose pour un modèle qui vient d'être trop lent ou surchargé (souvent le cas pendant un moment). */
  soon: 1_500,
  /** Pendant combien de temps on s'en souvient. */
  remember: 10 * 60_000,
  /** Tous les modèles surchargés : pauses avant de redemander. */
  pauses: [3_000, 8_000],
};
const slow = new Map<string, number>();
export const forgetSlow = () => slow.clear();
const wasSlow = (model: string) => Date.now() - (slow.get(model) ?? -Infinity) < RELAY.remember;

export interface RaceInput<T> {
  model: string;
  /** L'autre modèle du même service (null : il n'y en a pas). */
  other: string | null;
  /** Le lancer aussi quand le premier tarde ? (sinon : seulement si le premier échoue) */
  early: boolean;
  alive: () => boolean;
  call: (model: string, id: string) => Promise<T>;
  /** Numéro d'un nouvel appel, et arrêt d'un appel. */
  newId: () => string;
  stop: (id: string) => void;
  /** L'autre modèle peut-il aider après cette erreur ? */
  helps: (e: unknown) => boolean;
  /** L'autre modèle est lancé en parallèle. */
  onBoth?: () => void;
}
export interface Race<T> {
  result: Promise<{ value: T; model: string }>;
  /** Un modèle a commencé à répondre : il est gardé, l'autre est arrêté. false : ce morceau vient du perdant. */
  heard: (id: string) => boolean;
  /** Lancer l'autre modèle tout de suite. */
  now: () => void;
}

export function race<T>(x: RaceInput<T>): Race<T> {
  interface Side { model: string; id: string; over: boolean }
  let first: Side | null = null, spare: Side | null = null, settled = false;
  let mainError: { e: unknown } | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let ok!: (v: { value: T; model: string }) => void, no!: (e: unknown) => void;
  const result = new Promise<{ value: T; model: string }>((a, b) => { ok = a; no = b; });
  const end = (f: () => void) => { if (settled) return; settled = true; clearTimeout(timer); f(); };
  const main: Side = { model: x.model, id: x.newId(), over: false };

  const keep = (s: Side) => {
    if (first || settled) return;
    first = s;
    clearTimeout(timer);
    const lost = s === main ? spare : main;
    if (lost && !lost.over) x.stop(lost.id);
    if (s === spare) slow.set(x.model, Date.now());
    else slow.delete(x.model);
  };
  const start = (s: Side) => {
    x.call(s.model, s.id).then((value) => {
      s.over = true;
      if (first && first !== s) return;
      keep(s);
      end(() => ok({ value, model: s.model }));
    }, (e: unknown) => {
      s.over = true;
      if (first === s) return end(() => no(e));
      if (first) return;
      if (s === main) {
        mainError = { e };
        if (spare && !spare.over) return; // l'autre travaille encore
        if (!spare && x.helps(e) && launch()) return;
        end(() => no(e));
      } else if (mainError) end(() => no(mainError!.e));
    });
  };
  const launch = (): boolean => {
    if (!x.other || spare || first || settled || !x.alive()) return false;
    clearTimeout(timer);
    spare = { model: x.other, id: x.newId(), over: false };
    if (!main.over) x.onBoth?.();
    start(spare);
    return true;
  };
  if (x.other && x.early) timer = setTimeout(launch, wasSlow(x.model) ? RELAY.soon : RELAY.after);
  start(main);
  return {
    result,
    now: () => void launch(),
    heard: (id) => {
      const s = id === main.id ? main : id === spare?.id ? spare : null;
      if (!s || (first && first !== s)) return false;
      keep(s);
      return true;
    },
  };
}
