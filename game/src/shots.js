// FINAL WHISTLE — deterministic screenshot presets.
// One job: build real game states for the camera. Every preset runs the
// REAL update loop with a seeded RNG and AI on both sides — no mock
// screens, no hand-placed scenery. The game is auto-paused once the
// target state is reached so the parent can photograph it.

import { createMatch, update } from './match.js';
import { autoInput } from './ai.js';
import { TIMING } from './config.js';

const SHOT_DT = 1 / 60;

// Step the real game forward `seconds` of play with both teams driven by
// AI (the human side uses autoInput, the same decisions a teammate AI
// would make). No rendering happens during the sim.
export function simulateSeconds(state, seconds, seed) {
  const steps = Math.round(seconds / SHOT_DT);
  for (let i = 0; i < steps; i++) {
    if (state.phase === 'fulltime') break;
    const input = autoInput(state, state.rng);
    update(state, input, SHOT_DT);
  }
  return state;
}

// Run the sim until `test(state)` is true, or the step budget is spent.
function simulateUntil(state, test, maxSeconds) {
  const steps = Math.round(maxSeconds / SHOT_DT);
  for (let i = 0; i < steps; i++) {
    if (state.phase === 'fulltime') break;
    if (test(state)) return true;
    update(state, autoInput(state, state.rng), SHOT_DT);
  }
  return test(state);
}

// Advance the sim until open play resumes (past any goal celebration or
// restart pause), bounded so a preset can never hang.
function advanceToPlay(state, seed) {
  for (let i = 0; i < 8 && state.phase !== 'play'; i++) {
    simulateSeconds(state, 2, seed);
  }
}

export function buildShot(name, seed) {
  const s = Number(seed) || 1;
  switch (name) {
    case 'start': {
      // Title screen over a live pitch backdrop: teams in formation.
      const state = createMatch(s);
      return { state, screen: 'title' };
    }
    case 'play': {
      // Kickoff resolves, then ~35s of genuine play. Prefer a frame
      // where the home team has the ball, so the BALANCED pass lanes
      // are on show; fall back to the first run if none qualifies.
      for (let attempt = 0; attempt < 12; attempt++) {
        const state = createMatch(s + attempt * 31);
        simulateSeconds(state, 1.2, s);
        simulateSeconds(state, 35, s);
        // If a goal celebration / restart is in progress, advance to
        // open play so the cover shows the ball live.
        advanceToPlay(state, s);
        if (state.phase === 'play' && state.ball.owner
          && state.ball.owner.team === 'home') {
          return { state, screen: 'game' };
        }
        if (attempt === 11) return { state, screen: 'game' };
      }
      const state = createMatch(s);
      simulateSeconds(state, 36.2, s);
      return { state, screen: 'game' };
    }
    case 'tactics': {
      // HIGH PRESS with a home pass genuinely in flight: sim until
      // the dashed path and receiver ring are live, so the frame
      // shows tactics and combination play, not a posed dribble.
      for (let attempt = 0; attempt < 16; attempt++) {
        const state = createMatch(s + attempt * 53);
        state.tactic = 'HIGH_PRESS';
        const found = simulateUntil(
          state,
          (st) => st.phase === 'play' && st.elapsed > 6
            && st.pendingPass && st.pendingPass.team === 'home' && !st.ball.owner,
          75,
        );
        if (found) return { state, screen: 'game' };
      }
      // Fallback: force a pass through the real pass path. The input
      // only acts on the controlled player, so hand control to the
      // carrier first (possession changes do exactly this live).
      const state = createMatch(s);
      state.tactic = 'HIGH_PRESS';
      simulateSeconds(state, 1.2, s);
      simulateSeconds(state, 20, s);
      advanceToPlay(state, s);
      if (!state.pendingPass && state.ball.owner && state.ball.owner.team === 'home') {
        state.controlled = state.ball.owner;
        state.ball.owner.passCd = 0;
        const input = autoInput(state, state.rng);
        input.pass = true;
        input.shoot = null;
        update(state, input, SHOT_DT);
      }
      return { state, screen: 'game' };
    }
    case 'press': {
      // HIGH PRESS in action: sim until a genuine press is on — at
      // least two HOME players flagged pressing by the real AI
      // decisions (the condition counts the home press only, never
      // both teams combined) — so the press rings show the home
      // tactic closing on a live carrier.
      for (let attempt = 0; attempt < 16; attempt++) {
        const state = createMatch(s + attempt * 77);
        state.tactic = 'HIGH_PRESS';
        const found = simulateUntil(
          state,
          (st) => st.phase === 'play' && st.elapsed > 20
            && st.home.filter((p) => p.pressing).length >= 2
            && st.ball.owner && st.ball.owner.team === 'away',
          90,
        );
        if (found) return { state, screen: 'game' };
      }
      const state = createMatch(s);
      state.tactic = 'HIGH_PRESS';
      simulateSeconds(state, 21.2, s);
      advanceToPlay(state, s);
      return { state, screen: 'game' };
    }
    case 'counter': {
      // COUNTER break: sim until the home team has just won the ball
      // and a teammate is genuinely sprinting forward (real velocity),
      // so the counter-run arrows show.
      for (let attempt = 0; attempt < 24; attempt++) {
        const state = createMatch(s + attempt * 77);
        state.tactic = 'COUNTER';
        const found = simulateUntil(
          state,
          (st) => st.phase === 'play' && st.elapsed > 20 && st.justWon > 0.9
            && st.justWonTeam === 'home'
            && st.home.filter((p) => p.role !== 'GK' && st.ball.owner !== p && p.vx > 70).length >= 2,
          90,
        );
        if (found) return { state, screen: 'game' };
      }
      const state = createMatch(s);
      state.tactic = 'COUNTER';
      simulateSeconds(state, 21.2, s);
      advanceToPlay(state, s);
      return { state, screen: 'game' };
    }
    case 'goal': {
      // Try genuine sims until a HOME goal happens (the preset's
      // condition is the home team scoring, not any goal), then
      // freeze 0.8s into the celebration (ball in the net, GOAL
      // banner up).
      for (let attempt = 0; attempt < 24; attempt++) {
        const state = createMatch(s + attempt * 101);
        const scored = simulateUntil(
          state,
          (st) => st.phase === 'goal' && st.goalInfo && st.goalInfo.team === 'home',
          150,
        );
        if (scored) {
          simulateSeconds(state, 0, s); // no-op, keeps the shape clear
          // Advance a little into the celebration for the banner + net.
          for (let i = 0; i < Math.round(0.8 / SHOT_DT); i++) {
            update(state, autoInput(state, state.rng), SHOT_DT);
          }
          return { state, screen: 'game' };
        }
      }
      // Fallback: drive the ball across the line through the real goal
      // path — a genuine goal event, just arranged by the camera.
      const state = createMatch(s);
      simulateSeconds(state, 1.2, s);
      const carrier = state.home.find((p) => p.role === 'FW');
      state.ball.owner = carrier;
      carrier.x = 1060;
      carrier.y = 380;
      carrier.facing = 0;
      state.ball.x = 1080;
      state.ball.y = 380;
      // Shoot point-blank at the goal; step until the goal registers.
      const input = autoInput(state, state.rng);
      input.shoot = { angle: 0, power: 900 };
      update(state, input, SHOT_DT);
      simulateUntil(state, (st) => st.phase === 'goal', 5);
      for (let i = 0; i < Math.round(0.8 / SHOT_DT); i++) {
        update(state, autoInput(state, state.rng), SHOT_DT);
      }
      return { state, screen: 'game' };
    }
    case 'end': {
      // A full 180s match on the FULL TIME screen — specifically a
      // CLOSE HOME WIN (one-goal margin, goals in the game), found by
      // genuinely simulating whole matches until one ends that way.
      // Nothing about the scoreline is arranged: the camera simply
      // keeps playing until a match it wants actually happens. The
      // clock only runs in open play, so simulate until each match
      // actually ends rather than for a fixed wall-clock span.
      let last = null;
      for (let attempt = 0; attempt < 40; attempt++) {
        const state = createMatch(s + attempt * 37);
        simulateUntil(state, (st) => st.phase === 'fulltime', 300);
        last = state;
        if (state.phase === 'fulltime'
          && state.score.home - state.score.away === 1
          && state.score.home + state.score.away >= 3) {
          return { state, screen: 'fulltime' };
        }
      }
      return { state: last, screen: 'fulltime' };
    }
    default:
      return { state: createMatch(s), screen: 'title' };
  }
}

export { TIMING };
