// FINAL WHISTLE — player entities and formations.
// One job: who the players are, where they start, and stamina.
// No decisions here — ai.js decides, match.js moves.

import { PITCH, PLAYER } from './config.js';

const NUMBERS = { GK: 1, DF: 2, MF: 3, FW: 4 };

// Base formation spots, as fractions of pitch size from the team's own
// goal line (u) across the pitch (v). Home defends left, attacks right;
// away is mirrored.
const FORMATION = {
  GK: { u: 0.045, v: 0.5 },
  DF: { u: 0.24, v: 0.30 },
  DF2: { u: 0.24, v: 0.70 },
  MF: { u: 0.46, v: 0.5 },
  FW: { u: 0.62, v: 0.5 },
};

export function createPlayer(team, role, slot, num) {
  const spot = FORMATION[slot];
  const x = team === 'home'
    ? PITCH.x + spot.u * PITCH.w
    : PITCH.x + PITCH.w - spot.u * PITCH.w;
  const y = PITCH.y + spot.v * PITCH.h;
  return {
    id: `${team}-${slot}`,
    team,
    role,
    slot,
    num,
    x, y,
    vx: 0, vy: 0,
    facing: team === 'home' ? 0 : Math.PI, // home faces right, away faces left
    homeX: x, homeY: y,
    stamina: PLAYER.staminaMax,
    tackleCd: 0,
    passCd: 0,
    shootCd: 0,
    possessT: 0,         // seconds since this player gained the ball
    thinkT: 0,          // ai.js countdown to next decision
    decision: null,     // ai.js cached decision {mx,my,dash,pass,shoot,tackle}
    pressing: false,
    beaten: false,      // marked when a dribbler gets past this player
    beatClose: false,   // a carrier has closed in — beat not yet earned
    gkDive: 0,          // goalkeeper dive timer
  };
}

export function createTeams() {
  const home = [
    createPlayer('home', 'GK', 'GK', 1),
    createPlayer('home', 'DF', 'DF', 2),
    createPlayer('home', 'DF', 'DF2', 3),
    createPlayer('home', 'MF', 'MF', 8),
    createPlayer('home', 'FW', 'FW', 9),
  ];
  const away = [
    createPlayer('away', 'GK', 'GK', 1),
    createPlayer('away', 'DF', 'DF', 4),
    createPlayer('away', 'DF', 'DF2', 5),
    createPlayer('away', 'MF', 'MF', 6),
    createPlayer('away', 'FW', 'FW', 10),
  ];
  return { home, away };
}

export function allPlayers(state) {
  return state.home.concat(state.away);
}

export function teamOf(state, team) {
  return team === 'home' ? state.home : state.away;
}

export function opponentsOf(state, team) {
  return team === 'home' ? state.away : state.home;
}

// Formation home spot for a player, shifted by the ball and tactic.
// uShift pushes the whole team toward the ball (attacking shape when we
// have it, compact shape when we don't); v follows the ball a little so
// the team stays connected to play.
export function formationSpot(p, ball, hasBall, tacticMods) {
  const dir = p.team === 'home' ? 1 : -1;
  const spot = FORMATION[p.slot];
  let u = spot.u;
  let v = spot.v;
  // Ball influence: team leans toward the ball's position along the pitch.
  const ballU = p.team === 'home'
    ? (ball.x - PITCH.x) / PITCH.w
    : (PITCH.x + PITCH.w - ball.x) / PITCH.w;
  const lean = (ballU - 0.5) * 0.34 * tacticMods.lean;
  if (hasBall) {
    u = spot.u + lean + tacticMods.pushUp * 0.05;
  } else {
    u = spot.u + lean * 0.6 - tacticMods.compact * 0.05;
  }
  // Lateral: drift toward the ball's lane, more for midfielders.
  const ballV = (ball.y - PITCH.y) / PITCH.h;
  const lateral = p.role === 'MF' ? 0.22 : p.role === 'FW' ? 0.14 : 0.10;
  v = spot.v + (ballV - spot.v) * lateral * tacticMods.lean;
  u = Math.max(0.03, Math.min(0.97, u));
  v = Math.max(0.08, Math.min(0.92, v));
  const x = p.team === 'home'
    ? PITCH.x + u * PITCH.w
    : PITCH.x + PITCH.w - u * PITCH.w;
  void dir;
  return { x, y: PITCH.y + v * PITCH.h };
}

// Stamina: drain while dashing/pressing, recover otherwise. Pressing
// drain scales with the team's tactic (active.pressDrainMul): HIGH
// PRESS burns stamina, COUNTER conserves it.
export function updateStamina(p, dt, active) {
  // Dead-ball phases (goal celebration, kickoff, restarts) neither
  // drain nor restore: otherwise the pause regen would silently hand
  // back far more than the intended post-goal breather.
  if (active.frozen) return;
  if (active.dash) {
    p.stamina -= PLAYER.dashDrain * dt;
  } else if (active.pressing) {
    p.stamina -= PLAYER.pressDrain * (active.pressDrainMul || 1) * dt;
  } else if (active.moving) {
    p.stamina += PLAYER.regen * dt;
  } else {
    p.stamina += PLAYER.regenIdle * dt;
  }
  if (p.stamina < 0) p.stamina = 0;
  if (p.stamina > PLAYER.staminaMax) p.stamina = PLAYER.staminaMax;
}

export function speedFactor(p) {
  // Full speed above lowStamina; down to 68% at empty.
  const s = p.stamina / PLAYER.staminaMax;
  if (s >= PLAYER.lowStamina / 100) return 1;
  return 0.68 + 0.32 * (s / (PLAYER.lowStamina / 100));
}

export function accuracyFactor(p) {
  // Shot/pass error grows as stamina falls.
  const s = p.stamina / PLAYER.staminaMax;
  return 1 + (1 - s) * 0.9;
}

export function shirtNumber(p) {
  return NUMBERS[p.role] === 1 ? 1 : p.num;
}
