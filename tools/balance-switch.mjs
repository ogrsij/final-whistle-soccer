// FINAL WHISTLE — tactic-switching balance harness (round 4).
// The home side does not sit on one tactic: it chases the game like
// a player would — HIGH PRESS while losing, COUNTER when protecting
// a two-goal lead, BALANCED otherwise. Reports W/D/L and goals over
// the same 20 seeds balance20.mjs uses, so the switching side can be
// compared with each fixed tactic. Usage: node tools/balance-switch.mjs
import { createMatch, update } from '../game/src/match.js';
import { autoInput } from '../game/src/ai.js';

const DT = 1 / 60;
const SEEDS = Array.from({ length: 20 }, (_, i) => 1000 + i * 137);

function pickTactic(state) {
  const diff = state.score.home - state.score.away;
  if (diff < 0) return 'HIGH_PRESS';  // chasing the game
  if (diff >= 2) return 'COUNTER';    // protecting a cushion
  return 'BALANCED';
}

function runMatch(seed) {
  const state = createMatch(seed);
  let steps = 0;
  const maxSteps = Math.round(300 / DT);
  const used = new Set();
  while (state.phase !== 'fulltime' && steps < maxSteps) {
    state.tactic = pickTactic(state);
    used.add(state.tactic);
    update(state, autoInput(state, state.rng), DT);
    steps += 1;
  }
  const h = state.stats.home;
  const a = state.stats.away;
  return {
    finished: state.phase === 'fulltime',
    gf: state.score.home,
    ga: state.score.away,
    passPct: (h.passes + a.passes)
      ? (100 * (h.passesOk + a.passesOk)) / (h.passes + a.passes) : 0,
    used: [...used].join('+'),
  };
}

let w = 0, d = 0, l = 0, gf = 0, ga = 0, nil = 0, passSum = 0, allFinished = true;
for (const seed of SEEDS) {
  const r = runMatch(seed);
  if (!r.finished) allFinished = false;
  if (r.gf > r.ga) w += 1; else if (r.gf < r.ga) l += 1; else d += 1;
  gf += r.gf; ga += r.ga;
  if (r.gf === 0 && r.ga === 0) nil += 1;
  passSum += r.passPct;
}
const n = SEEDS.length;
console.log(
  `SWITCHING   W${w} D${d} L${l}  goals ${gf}-${ga} (total ${gf + ga}, ${((gf + ga) / n).toFixed(2)}/match)  `
  + `0-0: ${nil}  pass all ${(passSum / n).toFixed(1)}%`,
);
console.log(allFinished ? 'all matches reached FULL TIME' : 'WARNING: some matches did not finish');
