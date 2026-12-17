// Seeded price generators for the "help me count" tests (not a test file itself).
import type { Bar } from '../suggest';

export function rng(seed: number) {
  let s = seed;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
  return { rnd, gauss };
}

/** bars along knots [barIndex, price], with a little autocorrelated noise inside each leg */
export function noisyPath(knots: [number, number][], seed = 1, noise = 0.004): Bar[] {
  const { rnd, gauss } = rng(seed);
  const out: Bar[] = [];
  let prev = knots[0][1];
  for (let k = 1; k < knots.length; k++) {
    const [i0, p0] = knots[k - 1];
    const [i1, p1] = knots[k];
    let dev = 0;
    for (let i = i0; i < i1; i++) {
      const f = (i - i0 + 1) / (i1 - i0);
      dev = dev * 0.8 + gauss() * noise;
      const c = (p0 + (p1 - p0) * f) * (1 + (i === i1 - 1 ? 0 : dev));
      const o = prev;
      out.push({ time: 1e9 + out.length * 86400, open: o, high: Math.max(o, c) * (1 + rnd() * noise), low: Math.min(o, c) * (1 - rnd() * noise), close: c, volume: 100 });
      prev = c;
    }
  }
  return out;
}

/** a random walk: no wave structure at all */
export function randomWalk(n: number, seed: number, vol = 0.02): Bar[] {
  const { rnd, gauss } = rng(seed);
  const out: Bar[] = [];
  let p = 100;
  for (let i = 0; i < n; i++) {
    const o = p;
    p *= Math.exp(gauss() * vol);
    out.push({ time: 1e9 + i * 86400, open: o, high: Math.max(o, p) * (1 + rnd() * vol * 0.5), low: Math.min(o, p) * (1 - rnd() * vol * 0.5), close: p, volume: 100 });
  }
  return out;
}

/** knots of a 1-5 impulse whose waves 1, 3, 5 are five smaller waves and 2, 4 three: the textbook fractal */
export function fractalImpulse(start: number, dir: 1 | -1, size: number, bars: number): [number, number][] {
  const w1 = size / 2.6;
  const lens = [w1, w1 * 0.55, w1 * 1.618, w1 * 1.618 * 0.38, w1];
  const durs = [0.18, 0.12, 0.3, 0.15, 0.25].map((d) => Math.round(d * bars));
  const pts: [number, number][] = [[0, start]];
  let p = start;
  let t = 0;
  for (let i = 0; i < 5; i++) {
    const end = p + (i % 2 ? -dir : dir) * lens[i];
    const leg = end - p;
    const segs = i % 2 ? [0.6, -0.25, 0.65] : [0.32, -0.16, 0.55, -0.2, 0.49];
    let q = p;
    segs.forEach((f, j) => {
      q += f * leg;
      pts.push([Math.round(t + ((j + 1) * durs[i]) / segs.length), j === segs.length - 1 ? end : q]);
    });
    p = end;
    t += durs[i];
  }
  return pts;
}
