// FINAL WHISTLE — extended balance harness (round 3).
// 20 seeds per tactic, reports W/D/L, total goals, goals per match,
// 0-0 count, pass success, shots and on-target, so tuning rounds can
// be compared before/after. Usage: node tools/balance20.mjs
import { createMatch, update } from '../game/src/match.js';
import { autoInput } from '../game/src/ai.js';

const DT = 1 / 60;
const TACTICS = ['BALANCED', 'HIGH_PRESS', 'COUNTER'];
const SEEDS = Array.from({ length: 20 }, (_, i) => 1000 + i * 137);

function runMatch(seed, tactic) {
  const state = createMatch(seed);
  state.tactic = tactic;
  let steps = 0;
  const maxSteps = Math.round(300 / DT);
  while (state.phase !== 'fulltime' && steps < maxSteps) {
    update(state, autoInput(state, state.rng), DT);
    steps += 1;
  }
  const h = state.stats.home;
  const a = state.stats.away;
  return {
    finished: state.phase === 'fulltime',
    gf: state.score.home,
    ga: state.score.away,
    shots: h.shots + a.shots,
    onTarget: h.onTarget + a.onTarget,
    passPct: (h.passes + a.passes)
      ? (100 * (h.passesOk + a.passesOk)) / (h.passes + a.passes) : 0,
    homePassPct: h.passes ? (100 * h.passesOk) / h.passes : 0,
  };
}

let allFinished = true;
let grandGoals = 0;
let grandMatches = 0;
let grandNil = 0;
for (const tactic of TACTICS) {
  let w = 0, d = 0, l = 0, gf = 0, ga = 0, nil = 0;
  let shots = 0, onT = 0, passSum = 0, homePassSum = 0;
  for (const seed of SEEDS) {
    const r = runMatch(seed, tactic);
    if (!r.finished) allFinished = false;
    if (r.gf > r.ga) w += 1; else if (r.gf < r.ga) l += 1; else d += 1;
    gf += r.gf; ga += r.ga;
    if (r.gf === 0 && r.ga === 0) nil += 1;
    shots += r.shots; onT += r.onTarget;
    passSum += r.passPct; homePassSum += r.homePassPct;
  }
  const n = SEEDS.length;
  grandGoals += gf + ga; grandMatches += n; grandNil += nil;
  console.log(
    `${tactic.padEnd(11)} W${w} D${d} L${l}  goals ${gf}-${ga} (total ${gf + ga}, ${(gf + ga) / n}/match)  `
    + `0-0: ${nil}  shots/match ${(shots / n).toFixed(1)} onT ${(onT / n).toFixed(1)}  `
    + `pass all ${passSum / n}% home ${homePassSum / n}%`,
  );
}
console.log(`TOTAL: ${grandGoals} goals in ${grandMatches} matches (${(grandGoals / grandMatches).toFixed(2)}/match), 0-0 x${grandNil}`);
console.log(allFinished ? 'all matches reached FULL TIME' : 'WARNING: some matches did not finish');
