// Two models for one request: if the first is slow, the other starts in parallel and the first to answer is kept.
// No time limit: a slow model goes on as long as nobody has answered.

/** Durations (ms). Can be changed by the tests. */
export const RELAY = {
  /** Silence after which the other model is started too. */
  after: 10_000,
  /** Same thing for a model that was just too slow or overloaded (often the case for a while). */
  soon: 1_500,
  /** For how long we remember it. */
  remember: 10 * 60_000,
  /** All models overloaded: pauses before asking again. */
  pauses: [3_000, 8_000],
};
const slow = new Map<string, number>();
export const forgetSlow = () => slow.clear();
const wasSlow = (model: string) => Date.now() - (slow.get(model) ?? -Infinity) < RELAY.remember;

export interface RaceInput<T> {
  model: string;
  /** The same service's other model (null: there is none). */
  other: string | null;
  /** Also start it when the first one is slow? (otherwise: only if the first one fails) */
  early: boolean;
  alive: () => boolean;
  call: (model: string, id: string) => Promise<T>;
  /** Number of a new call, and stopping a call. */
  newId: () => string;
  stop: (id: string) => void;
  /** Can the other model help after this error? */
  helps: (e: unknown) => boolean;
  /** The other model is started in parallel. */
  onBoth?: () => void;
}
export interface Race<T> {
  result: Promise<{ value: T; model: string }>;
  /** A model started answering: it is kept, the other is stopped. false: this piece comes from the loser. */
  heard: (id: string) => boolean;
  /** Start the other model at once. */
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
        if (spare && !spare.over) return; // the other one is still working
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
