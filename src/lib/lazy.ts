// Drawing only what is near the screen. A long checklist can have tens of thousands of rows; drawing them all
// makes opening, Edit mode and undo slow and uses a lot of memory. Rows far from view are kept as empty
// blocks of the height they had (or a guess), so the scroll bar stays right.
import { getContext, setContext } from 'svelte';

type Watch = (el: Element, on: (near: boolean) => void) => () => void;
const KEY = Symbol('lazy');

/** Sizes rows had when last drawn, by row id and mode. */
export const heights = new Map<string, number>();

/** Call in the scrolling list: rows inside it are drawn within `margin` px of view. */
export function provideLazy(root: () => HTMLElement | undefined, margin = 1600) {
  let io: IntersectionObserver | null = null;
  const cbs = new Map<Element, (near: boolean) => void>();
  const pending: Element[] = [];
  const make = () => {
    const r = root();
    if (!r || typeof IntersectionObserver === 'undefined') return null;
    io = new IntersectionObserver((es) => { for (const e of es) cbs.get(e.target)?.(e.isIntersecting); },
      { root: r, rootMargin: `${margin}px 0px` });
    pending.splice(0).forEach((el) => io!.observe(el));
    return io;
  };
  const watch: Watch = (el, on) => {
    if (typeof IntersectionObserver === 'undefined') { on(true); return () => {}; }
    cbs.set(el, on);
    if (io || make()) io!.observe(el); else pending.push(el);
    return () => { cbs.delete(el); io?.unobserve(el); };
  };
  setContext(KEY, watch);
  return { start: () => { if (!io) make(); }, stop: () => { io?.disconnect(); io = null; cbs.clear(); } };
}

export const useLazy = () => getContext<Watch | undefined>(KEY);
