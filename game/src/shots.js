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
      const state = createMatch(s);
      // Kickoff resolves, then ~35s of genuine play.
      simulateSeconds(state, 1.2, s);
      simulateSeconds(state, 35, s);
      // If a goal celebration / restart is in progress, advance to open
      // play so the cover shows the ball live.
      advanceToPlay(state, s);
      return { state, screen: 'game' };
    }
    case 'tactics': {
      const state = createMatch(s);
      state.tactic = 'HIGH_PRESS';
      simulateSeconds(state, 1.2, s);
      simulateSeconds(state, 20, s);
      advanceToPlay(state, s);
      // If no pass is in flight right now, force one through the real
      // pass path so the guide arrow is visible.
      if (!state.pendingPass && state.ball.owner && state.ball.owner.team === 'home') {
        // Nudge the carrier's pass cooldown and trigger a pass via update.
        state.ball.owner.passCd = 0;
        const input = autoInput(state, state.rng);
        input.pass = true;
        update(state, input, SHOT_DT);
      }
      return { state, screen: 'game' };
    }
    case 'goal': {
      // Try genuine sims until a goal happens, then freeze 0.8s into
      // the celebration (ball in the net, GOAL banner up).
      for (let attempt = 0; attempt < 24; attempt++) {
        const state = createMatch(s + attempt * 101);
        const scored = simulateUntil(
          state,
          (st) => st.phase === 'goal',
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
      // A full 180s match, rendered on the FULL TIME screen. The clock
      // only runs in open play, so simulate until the match actually
      // ends rather than for a fixed wall-clock span.
      const state = createMatch(s);
      simulateUntil(state, (st) => st.phase === 'fulltime', 300);
      return { state, screen: 'fulltime' };
    }
    default:
      return { state: createMatch(s), screen: 'title' };
  }
}

export { TIMING };
