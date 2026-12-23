// Lecteurs vidéo de la diapositive montrée : la présentation les inscrit ici, les touches (K, M) et l'écran du présentateur
// les commandent. Le son sort une seule fois, de la présentation : l'autre fenêtre n'a que ces états et ces ordres.
import { create } from "zustand";
import type { PlayerOp, PlayerState } from "./second-window";

interface Entry { state: PlayerState; run: (op: PlayerOp) => void }
/** `shrink` : une vidéo est agrandie à tout l'écran ; Échap la remet d'abord à sa place. */
export const usePlayers = create<{ list: Entry[]; shrink: (() => void) | null }>(() => ({ list: [], shrink: null }));
export function shrinkVideo(): boolean {
  const f = usePlayers.getState().shrink;
  f?.();
  return !!f;
}

/** Inscrit un lecteur ou change son état (même place dans la liste). */
export function setPlayer(state: PlayerState, run: (op: PlayerOp) => void) {
  usePlayers.setState(({ list }) => {
    const k = list.findIndex((x) => x.state.key === state.key);
    return { list: k < 0 ? [...list, { state, run }] : list.map((x, i) => (i === k ? { state, run } : x)) };
  });
}
export const dropPlayer = (key: string) => usePlayers.setState(({ list }) => ({ list: list.filter((x) => x.state.key !== key) }));

/** Commande la vidéo `key` ; sans nom : celle qui joue, sinon la première de la diapositive. Faux : aucune vidéo à commander. */
export function playerOp(op: PlayerOp, key?: string): boolean {
  const list = usePlayers.getState().list.filter((x) => x.state.ready);
  const hit = key ? list.find((x) => x.state.key === key) : (list.find((x) => !x.state.paused) ?? list[0]);
  hit?.run(op);
  return !!hit;
}
