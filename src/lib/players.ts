// Video players of the slide shown: the presentation registers them here, the keys (K, M) and the presenter screen
// control them. The sound comes out only once, from the presentation: the other window only has these states and orders.
import { create } from "zustand";
import type { PlayerOp, PlayerState } from "./second-window";

interface Entry { state: PlayerState; run: (op: PlayerOp) => void }
/** `shrink`: a video is enlarged to the whole screen; Esc first puts it back in place. */
export const usePlayers = create<{ list: Entry[]; shrink: (() => void) | null }>(() => ({ list: [], shrink: null }));
export function shrinkVideo(): boolean {
  const f = usePlayers.getState().shrink;
  f?.();
  return !!f;
}

/** Registers a player or changes its state (same place in the list). */
export function setPlayer(state: PlayerState, run: (op: PlayerOp) => void) {
  usePlayers.setState(({ list }) => {
    const k = list.findIndex((x) => x.state.key === state.key);
    return { list: k < 0 ? [...list, { state, run }] : list.map((x, i) => (i === k ? { state, run } : x)) };
  });
}
export const dropPlayer = (key: string) => usePlayers.setState(({ list }) => ({ list: list.filter((x) => x.state.key !== key) }));

/** Controls the video `key`; without a name: the one playing, otherwise the first of the slide. False: no video to control. */
export function playerOp(op: PlayerOp, key?: string): boolean {
  const list = usePlayers.getState().list.filter((x) => x.state.ready);
  const hit = key ? list.find((x) => x.state.key === key) : (list.find((x) => !x.state.paused) ?? list[0]);
  hit?.run(op);
  return !!hit;
}
