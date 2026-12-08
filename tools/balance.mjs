// FINAL WHISTLE — balance comparison harness.
// Runs full AI-vs-AI matches for each home tactic (10 seeds each) and
// reports W/D/L, goals, pass success, shots and stamina, so tuning
// changes can be compared before/after. Usage: node tools/balance.mjs
import { createMatch, update } from '../game/src/match.js';
import { autoInput } from '../game/src/ai.js';

const DT = 1 / 60;
const TACTICS = ['BALANCED', 'HIGH_PRESS', 'COUNTER'];
const SEEDS = [101, 202, 303, 404, 505, 606, 707, 808, 909, 1010];

function runMatch(seed, tactic) {
  const state = createMatch(seed);
  state.tactic = tactic;
  let steps = 0;
  const maxSteps = Math.round(300 / DT);
  let staminaSum = 0;
  let staminaSamples = 0;
  let staminaMin = 100;
  while (state.phase !== 'fulltime' && steps < maxSteps) {
    update(state, autoInput(state, state.rng), DT);
    steps += 1;
    if (steps % 60 === 0) {
      let s = 0;
      for (const p of state.home) s += p.stamina;
      const avg = s / state.home.length;
      staminaSum += avg;
      staminaSamples += 1;
      if (avg < staminaMin) staminaMin = avg;
    }
  }
  const hs = state.stats.home;
  return {
    finished: state.phase === 'fulltime',
    gf: state.score.home,
    ga: state.score.away,
    shots: hs.shots,
    onTarget: hs.onTarget,
    passPct: hs.passes ? (100 * hs.passesOk) / hs.passes : 0,
    passes: hs.passes,
    tackles: hs.tackles,
    staminaAvg: staminaSamples ? staminaSum / staminaSamples : 0,
    staminaMin,
  };
}

let allFinished = true;
for (const tactic of TACTICS) {
  let w = 0, d = 0, l = 0, gf = 0, ga = 0, shots = 0, passPctSum = 0, passes = 0;
  let stamAvg = 0, stamMin = 0;
  for (const seed of SEEDS) {
    const r = runMatch(seed, tactic);
    if (!r.finished) allFinished = false;
    if (r.gf > r.ga) w += 1; else if (r.gf < r.ga) l += 1; else d += 1;
    gf += r.gf; ga += r.ga; shots += r.shots;
    passPctSum += r.passPct; passes += r.passes;
    stamAvg += r.staminaAvg; stamMin += r.staminaMin;
  }
  const n = SEEDS.length;
  console.log(
    `${tactic.padEnd(11)} W${w} D${d} L${l}  goals ${gf}-${ga}  `
    + `shots/match ${(shots / n).toFixed(1)}  pass ${(passPctSum / n).toFixed(1)}% (${passes} passes)  `
    + `stamina avg ${(stamAvg / n).toFixed(0)} min ${(stamMin / n).toFixed(0)}`,
  );
}
console.log(allFinished ? 'all 30 matches reached FULL TIME' : 'WARNING: some matches did not finish');
