// FINAL WHISTLE — unit tests (rounds 3-4).
// Scenario tests for the priority-A fixes: kickoff control,
// the pass-window clock, goal classification (team match, strict
// MASTERCLASS, every class, stale-shot retirement), dribble-out
// restarts, the pass-by requirement for dribble beats, the genuine-
// win requirement for the counter trigger, and the GK dive branch.
// Headless, real update loop.
import { createMatch, update, classifyGoal, GOAL_CLASSES } from '../game/src/match.js';
import { autoInput } from '../game/src/ai.js';
import { PITCH, GOAL } from '../game/src/config.js';

const DT = 1 / 60;
let failures = 0;
function check(cond, label) {
  if (cond) console.log(`  ok   ${label}`);
  else { failures += 1; console.log(`  FAIL ${label}`); }
}
const NO_INPUT = { move: { x: 0, y: 0 }, dash: false, pass: false, shoot: null, tackle: false, switchPlayer: false };

function toPlay(seed) {
  const state = createMatch(seed);
  for (let i = 0; i < 200 && state.phase !== 'play'; i++) {
    update(state, autoInput(state, state.rng), DT);
  }
  return state;
}
const CY = PITCH.y + PITCH.h / 2;

// ---------- A4/A3: goal classification ----------
console.log('== goal classification ==');
{
  const s = toPlay(5);
  const base = () => {
    s.buildUp = null; s.regain = null; s.lastShot = null;
    s.elapsed = 60; s.timeLeft = 120; s.score = { home: 0, away: 0 };
  };
  base();
  check(classifyGoal(s, 'home') === GOAL_CLASSES.CLEAN, 'plain goal -> CLEAN FINISH');

  base(); s.timeLeft = 25;
  check(classifyGoal(s, 'home') === GOAL_CLASSES.CLUTCH, 'final 30s -> CLUTCH FINISH');

  base(); s.elapsed = 130; s.timeLeft = 50; s.score = { home: 1, away: 1 };
  check(classifyGoal(s, 'home') === GOAL_CLASSES.CLUTCH, 'late go-ahead (level before) -> CLUTCH');

  base(); s.elapsed = 130; s.timeLeft = 50; s.score = { home: 0, away: 1 };
  check(classifyGoal(s, 'home') !== GOAL_CLASSES.CLUTCH, 'late equaliser is NOT clutch');

  base(); s.buildUp = { team: 'home', passes: 3, wonAt: 0, wonInOwnHalf: false, beats: 0 };
  check(classifyGoal(s, 'home') === GOAL_CLASSES.MASTERCLASS, '3 passes -> TEAM MASTERCLASS');

  base(); s.buildUp = { team: 'home', passes: 2, wonAt: 0, wonInOwnHalf: false, beats: 0 };
  s.lastShot = { team: 'home', dist: 120, onTarget: true, at: 60 };
  check(classifyGoal(s, 'home') === GOAL_CLASSES.CLEAN, '2 passes -> NOT masterclass (CLEAN FINISH)');

  base(); s.buildUp = { team: 'home', passes: 1, wonAt: 55, wonInOwnHalf: true, beats: 0 };
  check(classifyGoal(s, 'home') === GOAL_CLASSES.COUNTER, 'won in own half, scored in 5s -> LIGHTNING COUNTER');

  base(); s.buildUp = { team: 'home', passes: 1, wonAt: 40, wonInOwnHalf: true, beats: 0 };
  check(classifyGoal(s, 'home') === GOAL_CLASSES.CLEAN, 'counter window expired (20s) -> CLEAN FINISH');

  base(); s.buildUp = { team: 'home', passes: 0, wonAt: 0, wonInOwnHalf: false, beats: 2 };
  check(classifyGoal(s, 'home') === GOAL_CLASSES.SOLO, '2 beats -> SOLO MAGIC');

  base(); s.lastShot = { team: 'home', dist: 250, onTarget: true, at: 60 };
  check(classifyGoal(s, 'home') === GOAL_CLASSES.LONG, 'shot from 250px -> LONG-RANGE SCREAMER');

  // Round-4 A2: even the SAME team's stale shot must not classify a
  // later goal. A shot struck before the current sequence began (or
  // long ago) is history; a fresh one inside the sequence counts.
  base();
  s.buildUp = { team: 'home', passes: 0, wonAt: 55, wonInOwnHalf: false, beats: 0 };
  s.lastShot = { team: 'home', dist: 300, onTarget: true, at: 40 };
  check(classifyGoal(s, 'home') === GOAL_CLASSES.CLEAN,
    'A2(r4): stale same-team shot from before the sequence does NOT make it LONG-RANGE');
  s.lastShot = { team: 'home', dist: 300, onTarget: true, at: 58 };
  check(classifyGoal(s, 'home') === GOAL_CLASSES.LONG,
    'A2(r4): a fresh shot inside the sequence still classifies LONG-RANGE');

  // A3: the opponents' build-up and a stale opponent lastShot must
  // never classify OUR goal — and must still classify theirs.
  base();
  s.buildUp = { team: 'away', passes: 5, wonAt: 59, wonInOwnHalf: true, beats: 3 };
  s.lastShot = { team: 'away', dist: 300, onTarget: true, at: 60 };
  check(classifyGoal(s, 'home') === GOAL_CLASSES.CLEAN,
    'A3: opponent buildUp/lastShot do not leak into home goal');
  check(classifyGoal(s, 'away') === GOAL_CLASSES.MASTERCLASS,
    'A3: the same buildUp classifies the owner team goal');

  // A3b: our own unproven regain is our freshest sequence.
  base();
  s.buildUp = { team: 'away', passes: 5, wonAt: 0, wonInOwnHalf: false, beats: 0 };
  s.regain = { team: 'home', at: 57, ownHalf: true, passes: 0, beats: 0 };
  check(classifyGoal(s, 'home') === GOAL_CLASSES.COUNTER,
    'A3b: scoring team regain takes precedence -> LIGHTNING COUNTER');
}

// ---------- A1: CPU kickoff control ----------
console.log('== kickoff control ==');
{
  const s = toPlay(42);
  // Roll the ball into the away net through the real goal path.
  s.away[0].x = PITCH.x + PITCH.w / 2; s.away[0].y = PITCH.y + 30;
  s.ball.owner = null;
  s.ball.x = PITCH.x + PITCH.w - 20; s.ball.y = CY;
  s.ball.vx = 700; s.ball.vy = 0; s.ball.lastTouch = 'home';
  s.lastShot = { team: 'home', dist: 120, onTarget: true, at: s.elapsed };
  let sawGoal = false;
  for (let i = 0; i < 120 && !sawGoal; i++) {
    update(s, autoInput(s, s.rng), DT);
    if (s.phase === 'goal') sawGoal = true;
  }
  check(sawGoal && s.score.home === 1, 'setup: home goal scored');
  let sawKickoff = false;
  for (let i = 0; i < 600 && !sawKickoff; i++) {
    update(s, autoInput(s, s.rng), DT);
    if (s.phase === 'kickoff') sawKickoff = true;
  }
  check(sawKickoff, 'setup: post-goal kickoff reached');
  check(s.ball.owner && s.ball.owner.team === 'away', 'CPU (away) has the kickoff ball');
  check(s.controlled && s.controlled.team === 'home',
    `A1: controlled is a HOME player on a CPU kickoff (got ${s.controlled && s.controlled.id})`);
}

// ---------- A2: pass window judged on the pre-reset clock ----------
console.log('== pass completion window ==');
{
  function collectScenario(freeSeconds) {
    const s = toPlay(9);
    const receiver = s.home.find((p) => p.slot === 'FW');
    const collector = s.home.find((p) => p.slot === 'DF');
    // Park everyone else far away so the collector is unchallenged.
    for (const p of s.home.concat(s.away)) {
      if (p !== collector && p !== receiver) { p.x = PITCH.x + 30; p.y = PITCH.y + 30; }
    }
    receiver.x = PITCH.x + 900; receiver.y = PITCH.y + 500;
    collector.x = PITCH.x + 300; collector.y = PITCH.y + 280;
    s.ball.owner = null;
    // Rolling gently onto the collector's feet, as a real pass in
    // flight would be (a dead-stopped ball voids the pass upstream).
    s.ball.x = collector.x - 10; s.ball.y = collector.y;
    s.ball.vx = 100; s.ball.vy = 0;
    s.ball.free = freeSeconds;
    s.ball.lastTouch = 'home';
    s.pendingPass = { to: receiver, team: 'home', t: 0 };
    const before = s.stats.home.passesOk;
    update(s, NO_INPUT, DT);
    return { credited: s.stats.home.passesOk - before, owner: s.ball.owner };
  }
  const stale = collectScenario(2.0);
  check(stale.owner !== null, 'A2 setup: loose ball collected');
  check(stale.credited === 0, 'A2: teammate collecting after 2.0s loose is NOT a completed pass');
  const fresh = collectScenario(0.5);
  check(fresh.credited === 1, 'A2: teammate collecting within 0.5s IS a completed pass');
  // The intended receiver always completes it, however long it took.
  const s = toPlay(9);
  const receiver = s.home.find((p) => p.slot === 'FW');
  for (const p of s.home.concat(s.away)) {
    if (p !== receiver) { p.x = PITCH.x + 30; p.y = PITCH.y + 30; }
  }
  receiver.x = PITCH.x + 300; receiver.y = PITCH.y + 280;
  s.ball.owner = null;
  s.ball.x = receiver.x - 10; s.ball.y = receiver.y;
  s.ball.vx = 100; s.ball.vy = 0; s.ball.free = 2.0; s.ball.lastTouch = 'home';
  s.pendingPass = { to: receiver, team: 'home', t: 0 };
  const before = s.stats.home.passesOk;
  update(s, NO_INPUT, DT);
  check(s.stats.home.passesOk - before === 1, 'A2: intended receiver completes the pass at any age');
}

// ---------- A5: dribble-out restarts ----------
console.log('== dribble-out ==');
{
  // Over the goal line, outside the mouth, attacking team last touch.
  const s = toPlay(3);
  const fw = s.home.find((p) => p.slot === 'FW');
  s.controlled = fw;
  fw.x = PITCH.x + PITCH.w + 4; fw.y = CY + 150; fw.facing = 0;
  fw.vx = 0; fw.vy = 0;
  s.ball.owner = fw; s.ball.lastTouch = 'home';
  update(s, NO_INPUT, DT);
  check(s.restart && s.restart.kind === 'goal-kick' && s.restart.team === 'away',
    `A5: dribble over goal line -> goal kick away (got ${s.restart && s.restart.kind}/${s.restart && s.restart.team})`);
  check(s.ball.owner === null, 'A5: ball taken off the carrier at the restart');
}
{
  // Over the touchline on the dribble.
  const s = toPlay(3);
  const mf = s.home.find((p) => p.slot === 'MF');
  s.controlled = mf;
  mf.x = PITCH.x + PITCH.w / 2; mf.y = PITCH.y - 2; mf.facing = -Math.PI / 2;
  mf.vx = 0; mf.vy = 0;
  s.ball.owner = mf; s.ball.lastTouch = 'home';
  update(s, { ...NO_INPUT, move: { x: 0, y: -1 } }, DT);
  check(s.restart && s.restart.kind === 'throw-in' && s.restart.team === 'away',
    `A5: dribble over touchline -> throw-in away (got ${s.restart && s.restart.kind}/${s.restart && s.restart.team})`);
}
{
  // Dribbling through the mouth is a goal, scored by the carrier.
  const s = toPlay(3);
  const fw = s.home.find((p) => p.slot === 'FW');
  s.controlled = fw;
  fw.x = PITCH.x + PITCH.w + 4; fw.y = CY; fw.facing = 0;
  fw.vx = 0; fw.vy = 0;
  s.ball.owner = fw; s.ball.lastTouch = 'home';
  const before = s.score.home;
  update(s, NO_INPUT, DT);
  check(s.phase === 'goal' && s.score.home === before + 1, 'A5: dribble through the mouth -> goal');
  check(s.goalInfo && s.goalInfo.scorer === fw.id, 'A5: carrier credited as scorer');
}

// ---------- A6: a beat requires going past ----------
console.log('== dribble beats ==');
{
  function beatScenario() {
    const s = toPlay(11);
    const carrier = s.home.find((p) => p.slot === 'FW');
    const defender = s.away.find((p) => p.slot === 'DF');
    // Park everyone else in a far corner.
    for (const p of s.home.concat(s.away)) {
      if (p !== carrier && p !== defender) { p.x = PITCH.x + 25; p.y = PITCH.y + 25; p.vx = 0; p.vy = 0; }
    }
    carrier.x = PITCH.x + PITCH.w / 2; carrier.y = CY;
    carrier.vx = 0; carrier.vy = 0; carrier.facing = 0;
    s.controlled = carrier;
    s.ball.owner = carrier; s.ball.lastTouch = 'home';
    s.buildUp = { team: 'home', passes: 0, wonAt: s.elapsed, wonInOwnHalf: false, beats: 0 };
    s.regain = null;
    return { s, carrier, defender };
  }
  function stepPinned(s, carrier, defender, dx, dy) {
    defender.x = carrier.x + dx; defender.y = carrier.y + dy;
    defender.vx = 0; defender.vy = 0; defender.tackleCd = 999;
    carrier.x = PITCH.x + PITCH.w / 2; carrier.y = CY;
    carrier.vx = 0; carrier.vy = 0; carrier.facing = 0;
    s.ball.owner = carrier;
    update(s, NO_INPUT, DT);
  }
  // Proximity alone: defender sits close in front for 10 frames.
  {
    const { s, carrier, defender } = beatScenario();
    for (let i = 0; i < 10; i++) stepPinned(s, carrier, defender, 26, 0);
    check(defender.beatClose === true, 'A6: close encounter arms the beat tracker');
    check(defender.beaten === false && s.buildUp.beats === 0,
      'A6: proximity alone is NOT a beat');
    // Now the carrier goes past: defender ends up behind him.
    stepPinned(s, carrier, defender, -30, 0);
    check(defender.beaten === true && s.buildUp.beats === 1,
      'A6: getting past the defender IS a beat');
  }
  // Encounter dissolves sideways: no beat.
  {
    const { s, carrier, defender } = beatScenario();
    stepPinned(s, carrier, defender, 26, 0);
    stepPinned(s, carrier, defender, 4, -90);
    check(defender.beaten === false && s.buildUp.beats === 0,
      'A6: separating sideways without going past is NOT a beat');
    check(defender.beatClose === false, 'A6: dissolved encounter disarms the tracker');
  }
}

// ---------- Round-4 A1: counter trigger only on a genuine win ----------
console.log('== counter trigger (round-4 A1) ==');
{
  // A completed pass between teammates must NOT flash justWon: the
  // ball never left the team's substantive possession.
  const s = toPlay(21);
  const mf = s.home.find((p) => p.slot === 'MF');
  for (const p of s.away) { p.x = PITCH.x + 20; p.y = PITCH.y + 20; p.vx = 0; p.vy = 0; }
  mf.x = PITCH.x + 400; mf.y = CY; mf.vx = 0; mf.vy = 0; mf.passCd = 0;
  const fw = s.home.find((p) => p.slot === 'FW');
  fw.x = PITCH.x + 650; fw.y = CY; fw.vx = 0; fw.vy = 0;
  s.ball.owner = mf; s.ball.lastTouch = 'home';
  s.ball.x = mf.x + 19; s.ball.y = mf.y; s.ball.vx = 0; s.ball.vy = 0;
  s.controlled = mf;
  s.lastPossTeam = 'home';
  s.justWon = 0; s.justWonTeam = null;
  const input = autoInput(s, s.rng);
  input.pass = true; input.shoot = null;
  update(s, input, DT);
  let collected = null;
  for (let i = 0; i < 120 && !collected; i++) {
    update(s, autoInput(s, s.rng), DT);
    if (s.ball.owner && s.ball.owner.team === 'home' && s.ball.owner !== mf) collected = s.ball.owner;
  }
  check(!!collected, 'A1 setup: a teammate collected the pass');
  check(s.justWon <= 0 && s.justWonTeam !== 'home',
    `A1: a teammate pass does NOT trigger the counter (justWon=${s.justWon}, team=${s.justWonTeam})`);
}
{
  // Intercepting the opponents' pass DOES trigger it: the ball was
  // substantively theirs until the interception.
  const s = toPlay(21);
  const df = s.home.find((p) => p.slot === 'DF');
  const awayFw = s.away.find((p) => p.slot === 'FW');
  for (const p of s.home.concat(s.away)) {
    if (p !== df && p !== awayFw) { p.x = PITCH.x + 20; p.y = PITCH.y + 20; p.vx = 0; p.vy = 0; }
  }
  df.x = PITCH.x + 400; df.y = CY; df.vx = 0; df.vy = 0;
  awayFw.x = PITCH.x + 700; awayFw.y = CY;
  s.lastPossTeam = 'away';
  s.justWon = 0; s.justWonTeam = null;
  s.ball.owner = null;
  s.ball.x = df.x - 12; s.ball.y = df.y;
  s.ball.vx = 90; s.ball.vy = 0;
  s.ball.lastTouch = 'away';
  s.pendingPass = { to: awayFw, team: 'away', t: 0 };
  update(s, NO_INPUT, DT);
  check(s.ball.owner === df, 'A1 setup: home DF collected the away pass');
  check(s.justWon > 0 && s.justWonTeam === 'home',
    `A1: intercepting the opponents' ball DOES trigger the counter (justWon=${s.justWon})`);
}

// ---------- Round-4 A3: the GK dive branch actually fires ----------
console.log('== GK dive (round-4 A3) ==');
{
  const s = toPlay(31);
  const gk = s.home[0];
  s.controlled = s.home.find((p) => p.slot === 'FW');
  for (const p of s.home.concat(s.away)) {
    if (p !== gk) { p.x = PITCH.x + PITCH.w / 2; p.y = PITCH.y + 20; p.vx = 0; p.vy = 0; }
  }
  gk.x = PITCH.x + 16; gk.y = CY; gk.vx = 0; gk.vy = 0;
  gk.gkDive = 0; gk.decision = null; gk.thinkT = 0;
  s.ball.owner = null;
  s.ball.x = gk.x + 230; s.ball.y = CY + 30;
  s.ball.vx = -700; s.ball.vy = 0;
  s.ball.lastTouch = 'away';
  let dove = false;
  let saved = false;
  for (let i = 0; i < 40 && !dove && !saved; i++) {
    update(s, NO_INPUT, DT);
    if (gk.gkDive > 0) dove = true;
    if (s.events.some((e) => e.type === 'save')) saved = true;
  }
  check(dove || saved, `A3: keeper dives at (or saves) a shot on goal (dive=${dove}, save=${saved})`);
}

// ---------- Round-4 A4: turning or retreating manufactures no beat ----------
console.log('== dribble beats: no false positives (round-4 A4) ==');
{
  const s = toPlay(11);
  const carrier = s.home.find((p) => p.slot === 'FW');
  const defender = s.away.find((p) => p.slot === 'DF');
  for (const p of s.home.concat(s.away)) {
    if (p !== carrier && p !== defender) { p.x = PITCH.x + 25; p.y = PITCH.y + 25; p.vx = 0; p.vy = 0; }
  }
  s.controlled = carrier;
  s.buildUp = { team: 'home', passes: 0, wonAt: s.elapsed, wonInOwnHalf: false, beats: 0 };
  s.regain = null;
  function stepRaw(dx, dy, facing) {
    carrier.x = PITCH.x + PITCH.w / 2; carrier.y = CY;
    carrier.vx = 0; carrier.vy = 0; carrier.facing = facing;
    defender.x = carrier.x + dx; defender.y = carrier.y + dy;
    defender.vx = 0; defender.vy = 0; defender.tackleCd = 999;
    s.ball.owner = carrier; s.ball.lastTouch = 'home';
    update(s, NO_INPUT, DT);
  }
  stepRaw(26, 0, 0); // defender close, goal-side: encounter arms
  check(defender.beatClose === true, 'A4 setup: close goal-side encounter arms the tracker');
  stepRaw(26, 0, Math.PI); // carrier turns his back to goal; defender still goal-side
  check(defender.beaten === false && s.buildUp.beats === 0,
    'A4: turning around does NOT manufacture a beat');
  stepRaw(44, 0, 0); // carrier checks back: the defender is now relatively further goal-side
  stepRaw(58, 0, 0);
  check(defender.beaten === false && s.buildUp.beats === 0,
    'A4: retreating does NOT manufacture a beat');
}

console.log(failures === 0 ? '\nALL CLASS TESTS PASSED' : `\n${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
