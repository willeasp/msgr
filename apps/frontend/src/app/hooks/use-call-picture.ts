import { useEffect, type RefObject } from 'react';
import type { Light } from '@msgr/media';
import type { OnCall, Whose } from '../../lib/call';
import { createInker } from '../../lib/call-ink';
import { THEME_CHANGED } from '../browser/theme';
import { paintBits } from './use-bitmap-canvas';

/**
 * Paints someone in a call on the canvas, `scale` dots to each pixel of their
 * light, as each picture of them comes: made ink here, for this canvas, just
 * before the screen draws it, and only while anyone sees the page. Nothing
 * renders for it. What it's in says, in data attributes the CSS reads,
 * whether there's a picture (`data-seen`) and whether they're talking
 * (`data-talking`).
 */
export function useCallPicture(
  canvas: RefObject<HTMLCanvasElement | null>,
  box: RefObject<HTMLElement | null>,
  engine: OnCall | null,
  whose: Whose,
  scale: 1 | 2
) {
  useEffect(() => {
    const element = box.current;
    if (!engine || !element) return;
    const ink = createInker(scale);
    let frame = 0;
    let shown: Light | null = null;
    const paint = () => {
      frame = 0;
      const light = engine.picture(whose);
      element.toggleAttribute('data-seen', light !== null);
      if (light && canvas.current) paintBits(canvas.current, ink(light));
      shown = light;
    };
    const soon = () => {
      // Never asked for while hidden: it would only come once it's seen.
      if (!frame && !document.hidden) frame = requestAnimationFrame(paint);
    };
    const talk = () =>
      element.toggleAttribute('data-talking', engine.talking(whose));
    const stop = engine.watch((who, news) => {
      if (who !== whose) return;
      if (news === 'talking') talk();
      // Our own light is one that changes; theirs are each another.
      else if (whose === 'mine' || engine.picture(whose) !== shown) soon();
    });
    paint();
    talk();
    window.addEventListener(THEME_CHANGED, soon);
    document.addEventListener('visibilitychange', soon);
    return () => {
      stop();
      cancelAnimationFrame(frame);
      window.removeEventListener(THEME_CHANGED, soon);
      document.removeEventListener('visibilitychange', soon);
    };
  }, [canvas, box, engine, whose, scale]);
}
