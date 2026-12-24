import { useEffect, type RefObject } from 'react';

/** At least so much of a window's title bar stays on the page, to drag it back by. */
const KEPT = 48;

/**
 * Lets a window be dragged by its title bar while `active`, as a Mac's is,
 * never wholly off the page. It moves by itself, on the compositor: nothing
 * renders for it.
 */
export function useDragged(
  ref: RefObject<HTMLElement | null>,
  active: boolean
) {
  useEffect(() => {
    const element = ref.current;
    if (!element || !active) return;
    let [x, y] = [0, 0];
    /** Where it was held, against where it is, and which finger holds it. */
    let held: { id: number; x: number; y: number } | null = null;

    const place = (toX: number, toY: number) => {
      const { left, top, width } = element.getBoundingClientRect();
      // Where it would be without having been dragged at all.
      const [homeX, homeY] = [left - x, top - y];
      const clamp = (v: number, least: number, most: number) =>
        Math.min(Math.max(v, least), Math.max(least, most));
      x = clamp(toX, KEPT - width - homeX, window.innerWidth - KEPT - homeX);
      y = clamp(toY, -homeY, window.innerHeight - KEPT - homeY);
      element.style.translate = `${Math.round(x)}px ${Math.round(y)}px`;
    };
    const down = (e: PointerEvent) => {
      const target = e.target as Element;
      if (e.button !== 0 || !target.closest('header')) return;
      if (target.closest('button')) return;
      held = { id: e.pointerId, x: e.clientX - x, y: e.clientY - y };
      element.setPointerCapture(e.pointerId);
      element.toggleAttribute('data-dragged', true);
    };
    const move = (e: PointerEvent) => {
      if (e.pointerId === held?.id)
        place(e.clientX - held.x, e.clientY - held.y);
    };
    const up = () => {
      held = null;
      element.toggleAttribute('data-dragged', false);
    };
    const resized = () => place(x, y);
    element.addEventListener('pointerdown', down);
    element.addEventListener('pointermove', move);
    element.addEventListener('pointerup', up);
    element.addEventListener('pointercancel', up);
    window.addEventListener('resize', resized);
    return () => {
      element.removeEventListener('pointerdown', down);
      element.removeEventListener('pointermove', move);
      element.removeEventListener('pointerup', up);
      element.removeEventListener('pointercancel', up);
      window.removeEventListener('resize', resized);
      element.style.translate = '';
    };
  }, [ref, active]);
}
