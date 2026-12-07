// FINAL WHISTLE — seeded RNG.
// One job: deterministic randomness so simulated matches and screenshot
// presets reproduce exactly from a seed. Pure functions, no DOM.

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createRng(seed) {
  const next = mulberry32(seed);
  return {
    next,
    // Float in [min, max).
    range(min, max) {
      return min + next() * (max - min);
    },
    // Integer in [min, max] inclusive.
    int(min, max) {
      return min + Math.floor(next() * (max - min + 1));
    },
    // True with probability p.
    chance(p) {
      return next() < p;
    },
    // Pick one element.
    pick(arr) {
      return arr[Math.floor(next() * arr.length)];
    },
    // Small symmetric jitter, e.g. gauss-ish via two uniforms.
    jitter(amount) {
      return (next() + next() - 1) * amount;
    },
  };
}
