import type { Page } from '@playwright/test';

/** Someone drawn to sit in front of a camera: nobody's face, lit from one side. */
export interface Sitter {
  /** Greys, 0 black to 255 white. */
  readonly hair: number;
  readonly skin: number;
  readonly shirt: number;
  readonly wall: number;
  readonly longHair: boolean;
  readonly glasses: boolean;
  /** Which side the window is on: -1 their right, 1 their left. */
  readonly light: -1 | 1;
}

/**
 * Seats someone in front of the page's camera, in place of Chromium's
 * pretend one: they're drawn, sway a little and talk, since a picture that
 * never changes is never sent. The microphone stays the pretend one.
 */
export const sitsForCamera = (page: Page, sitter: Sitter) =>
  page.addInitScript((who: Sitter) => {
    if (!('mediaDevices' in navigator)) return;
    const real = navigator.mediaDevices.getUserMedia.bind(
      navigator.mediaDevices
    );
    const SIDE = 480;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = SIDE;
    const at = canvas.getContext('2d') as CanvasRenderingContext2D;
    const grey = (v: number) => `rgb(${v},${v},${v})`;
    const lit = (from: number, to: number, x: number, y: number, r: number) => {
      const shade = at.createRadialGradient(
        x + who.light * r * 0.45,
        y - r * 0.3,
        r * 0.1,
        x,
        y,
        r * 1.25
      );
      shade.addColorStop(0, grey(from));
      shade.addColorStop(1, grey(to));
      return shade;
    };
    const oval = (x: number, y: number, w: number, h: number, turn = 0) => {
      at.beginPath();
      at.ellipse(x, y, w, h, turn, 0, 2 * Math.PI);
      at.fill();
    };

    function draw(seconds: number) {
      const sway = Math.sin(seconds * 1.1) * 7;
      const mouth = 5 + 6 * Math.abs(Math.sin(seconds * 7));
      const x = SIDE / 2 + sway;
      const y = 225 + Math.sin(seconds * 2.3) * 2;

      const wall = at.createLinearGradient(
        who.light > 0 ? SIDE : 0,
        0,
        who.light > 0 ? 0 : SIDE,
        SIDE
      );
      wall.addColorStop(0, grey(Math.min(255, who.wall + 70)));
      wall.addColorStop(1, grey(who.wall - 50));
      at.fillStyle = wall;
      at.fillRect(0, 0, SIDE, SIDE);

      at.fillStyle = grey(who.hair);
      if (who.longHair) {
        oval(x, y + 10, 128, 165);
        at.fillRect(x - 122, y, 244, 170);
      } else oval(x, y - 34, 106, 112);

      // Shoulders, then the neck in the chin's shadow.
      at.fillStyle = lit(who.shirt + 50, who.shirt - 30, x, 460, 190);
      oval(SIDE / 2 + sway * 0.4, 505, 205, 135);
      at.fillStyle = lit(who.skin - 40, who.skin - 110, x, y + 130, 70);
      at.fillRect(x - 38, y + 70, 76, 95);
      oval(x, y + 162, 40, 22);

      at.fillStyle = lit(who.skin + 25, who.skin - 85, x, y, 110);
      oval(x - 92, y + 8, 14, 24);
      oval(x + 92, y + 8, 14, 24);
      oval(x, y, 91, 118);

      // The fringe, parted away from the light.
      at.fillStyle = grey(who.hair);
      oval(x - who.light * 34, y - 92, 78, 38, who.light * 0.28);
      oval(x + who.light * 58, y - 80, 42, 34, who.light * -0.5);

      for (const side of [-1, 1]) {
        const eye = x + side * 36;
        at.fillStyle = grey(who.skin - 95);
        oval(eye, y - 34, 23, 5, side * 0.12);
        at.fillStyle = grey(245);
        oval(eye, y - 10, 17, 9);
        at.fillStyle = grey(15);
        oval(eye + who.light * 2, y - 10, 8, 9);
        if (who.glasses) {
          at.strokeStyle = grey(20);
          at.lineWidth = 6;
          at.beginPath();
          at.ellipse(eye, y - 8, 30, 25, 0, 0, 2 * Math.PI);
          at.stroke();
        }
      }
      // The nose's far side, and a mouth that talks.
      at.fillStyle = grey(who.skin - 70);
      oval(x - who.light * 9, y + 26, 7, 19, who.light * 0.2);
      at.fillStyle = grey(40);
      oval(x, y + 66, 33, mouth);
      at.fillStyle = grey(235);
      at.fillRect(x - 19, y + 64 - mouth * 0.6, 38, 5);
    }

    navigator.mediaDevices.getUserMedia = async (wanted) => {
      if (!wanted?.video) return real(wanted);
      const now = () => draw(performance.now() / 1000);
      now();
      setInterval(now, 40);
      return canvas.captureStream(25);
    };
  }, sitter);
