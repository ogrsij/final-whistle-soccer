// FINAL WHISTLE — Node simulation tests.
// Runs the real match logic headlessly: full matches, forced goals,
// outcome distribution, and stat sanity. No DOM, no canvas.
import { createMatch, update } from '../game/src/match.js';
import { autoInput } from '../game/src/ai.js';
import { ballSpeed } from '../game/src/ball.js';
import { PITCH } from '../game/src/config.js';
import '../game/src/render.js'; // proves it parses + loads in Node
import '../game/src/shots.js';
import '../game/src/input.js';
import '../game/src/audio.js';

const DT = 1 / 60;
let failures = 0;
function check(cond, label) {
  if (cond) {
    console.log(`  ok   ${label}`);
  } else {
    failures += 1;
    console.log(`  FAIL ${label}`);
  }
}

function stepMatch(state, maxSeconds) {
  const steps = Math.round(maxSeconds / DT);
  for (let i = 0; i < steps; i++) {
    if (state.phase === 'fulltime') return i;
    update(state, autoInput(state, state.rng), DT);
  }
  return steps;
}

function assertSane(state, label) {
  for (const p of [...state.home, ...state.away]) {
    check(Number.isFinite(p.x) && Number.isFinite(p.y), `${label}: player ${p.id} finite pos`);
    check(
      p.x >= PITCH.x - 20 && p.x <= PITCH.x + PITCH.w + 20
        && p.y >= PITCH.y - 20 && p.y <= PITCH.y + PITCH.h + 20,
      `${label}: player ${p.id} in bounds`,
    );
    check(p.stamina >= 0 && p.stamina <= 100, `${label}: player ${p.id} stamina in range`);
  }
  const b = state.ball;
  check(Number.isFinite(b.x) && Number.isFinite(b.y), `${label}: ball finite pos`);
  check(
    b.x >= PITCH.x - 130 && b.x <= PITCH.x + PITCH.w + 130
      && b.y >= PITCH.y - 130 && b.y <= PITCH.y + PITCH.h + 130,
    `${label}: ball never lost (within expanded bounds)`,
  );
}

console.log('== (a) 5 full simulated matches ==');
const seeds = [7, 11, 13, 17, 19];
for (const seed of seeds) {
  const state = createMatch(seed);
  const steps = stepMatch(state, 260);
  check(state.phase === 'fulltime', `seed ${seed}: reached FULL TIME (steps ${steps})`);
  check(state.timeLeft === 0, `seed ${seed}: clock at 0:00`);
  check(state.elapsed === 180, `seed ${seed}: elapsed exactly 180s`);
  assertSane(state, `seed ${seed}`);
  console.log(`  seed ${seed}: ${state.score.home}-${state.score.away} `
    + `shots ${state.stats.home.shots}/${state.stats.away.shots} `
    + `passes ${state.stats.home.passesOk}/${state.stats.home.passes} ok`);
}

console.log('== (b) forced goal through the real goal path ==');
{
  const state = createMatch(42);
  stepMatch(state, 3); // reach open play
  check(state.phase === 'play', 'forced goal: match in play');
  // Roll the ball across the away goal line, inside the mouth. Move the
  // away keeper out of the way first — this test is about the goal path,
  // not about beating the keeper.
  state.away[0].x = PITCH.x + PITCH.w / 2;
  state.away[0].y = PITCH.y + 30;
  state.ball.owner = null;
  state.ball.x = PITCH.x + PITCH.w - 20;
  state.ball.y = PITCH.y + PITCH.h / 2;
  state.ball.vx = 700;
  state.ball.vy = 0;
  state.ball.lastTouch = 'home';
  state.lastShot = { team: 'home', dist: 120, onTarget: true };
  let goalSeen = false;
  for (let i = 0; i < 120; i++) {
    update(state, autoInput(state, state.rng), DT);
    if (state.phase === 'goal') { goalSeen = true; break; }
  }
  check(goalSeen, 'forced goal: goal phase reached');
  check(state.score.home === 1, `forced goal: home score is 1 (got ${state.score.home})`);
  check(!!state.goalInfo && !!state.goalInfo.classification,
    `forced goal: classification assigned (${state.goalInfo && state.goalInfo.classification})`);
  // Run through the celebration + kickoff; play must resume.
  let resumed = false;
  for (let i = 0; i < 600; i++) {
    update(state, autoInput(state, state.rng), DT);
    if (state.phase === 'play') { resumed = true; break; }
  }
  check(resumed, 'forced goal: kickoff restart resumes play');
  check(state.ball.owner !== null, 'forced goal: kicker has the ball after restart');
}

console.log('== (c) outcome distribution over 12 seeds ==');
{
  const dist = { home: 0, away: 0, draw: 0 };
  let totalGoals = 0;
  for (let seed = 101; seed <= 112; seed++) {
    const state = createMatch(seed);
    stepMatch(state, 260);
    totalGoals += state.score.home + state.score.away;
    if (state.score.home > state.score.away) dist.home += 1;
    else if (state.score.away > state.score.home) dist.away += 1;
    else dist.draw += 1;
  }
  console.log(`  W/D/L (home view): ${dist.home} wins / ${dist.draw} draws / ${dist.away} losses`);
  console.log(`  total goals in 12 matches: ${totalGoals}`);
  check(dist.home > 0, 'distribution: home wins reachable');
  check(dist.away > 0, 'distribution: away wins reachable');
  check(dist.draw > 0, 'distribution: draws reachable');
  check(totalGoals >= 12, `distribution: at least 1 goal/match on average (${totalGoals}/12)`);
}

console.log('== (d) non-zero shots and passes ==');
{
  const state = createMatch(7);
  stepMatch(state, 260);
  const shots = state.stats.home.shots + state.stats.away.shots;
  const passes = state.stats.home.passes + state.stats.away.passes;
  check(shots > 0, `shots recorded (${shots})`);
  check(passes > 0, `passes recorded (${passes})`);
  check(state.stats.home.passesOk + state.stats.away.passesOk > 0,
    `completed passes recorded (${state.stats.home.passesOk + state.stats.away.passesOk})`);
  void ballSpeed;
}

console.log(failures === 0 ? '\nALL SIM TESTS PASSED' : `\n${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
