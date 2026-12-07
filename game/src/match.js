// FINAL WHISTLE — match state machine.
// One job: the rules. Clock, score, phases, restarts, stats, possession,
// passes, shots, tackles, goal classification. No drawing, no input
// devices — update() takes a plain input object so Node can drive it.

import { AI, BALL, BOX, GOAL, MATCH_SECONDS, PITCH, PLAYER, TIMING } from './config.js';
import { ballOutStatus, ballSpeed, createBall, kick, placeOwnedBall, updateBall } from './ball.js';
import { allPlayers, createTeams, opponentsOf, speedFactor, teamOf, updateStamina, accuracyFactor } from './players.js';
import { bestPassTarget, decide, shotLaneOpen } from './ai.js';
import { attackGoalX, goalCentreY } from './config.js';
import { createRng } from './rng.js';

// Goal classification priority (documented, applied in order):
// 1 CLUTCH FINISH — goal in the final 30s, or a late go-ahead goal.
// 2 TEAM MASTERCLASS — 3+ passes in the build-up.
// 3 LIGHTNING COUNTER — scored within 8s of winning the ball in own half.
// 4 SOLO MAGIC — the scorer beat 2+ defenders on the dribble.
// 5 LONG-RANGE SCREAMER — shot from outside the box / long distance.
// Fallback: TEAM MASTERCLASS if any pass, else SOLO MAGIC.
export const GOAL_CLASSES = {
  CLUTCH: 'CLUTCH FINISH',
  MASTERCLASS: 'TEAM MASTERCLASS',
  COUNTER: 'LIGHTNING COUNTER',
  SOLO: 'SOLO MAGIC',
  LONG: 'LONG-RANGE SCREAMER',
};

export function createMatch(seed, opts = {}) {
  const { home, away } = createTeams();
  const state = {
    seed,
    rng: createRng(seed),
    phase: 'kickoff',      // kickoff | play | goal | fulltime
    phaseT: 0,
    timeLeft: MATCH_SECONDS,
    elapsed: 0,
    score: { home: 0, away: 0 },
    tactic: 'BALANCED',
    home, away,
    ball: createBall(PITCH.x + PITCH.w / 2, PITCH.y + PITCH.h / 2),
    controlled: home[4],   // FW starts with the ball
    stats: {
      home: { shots: 0, onTarget: 0, passes: 0, passesOk: 0, tackles: 0 },
      away: { shots: 0, onTarget: 0, passes: 0, passesOk: 0, tackles: 0 },
    },
    possSeconds: { home: 0, away: 0 },
    buildUp: null,         // current attacking sequence (see below)
    regain: null,          // candidate new sequence while a regain is unproven
    regainHold: 0,         // seconds the regaining team has held the ball
    lastShot: null,        // {team, dist, onTarget}
    pendingPass: null,     // {to, team, t}
    justWon: 0,            // seconds since a team won the ball (counter runs)
    justWonTeam: null,
    goalInfo: null,        // {team, classification, scorer}
    restart: null,         // {kind, team, x, y, timer}
    events: [],            // drained by main.js for audio
    winner: null,          // 'home' | 'away' | 'draw'
    kickoffTeam: 'home',
  };
  setupKickoff(state, 'home');
  return state;
}

function setupKickoff(state, team) {
  const { home, away } = state;
  for (const p of home.concat(away)) {
    p.x = p.homeX;
    p.y = p.homeY;
    p.vx = 0; p.vy = 0;
    p.stamina = PLAYER.staminaMax;
    p.tackleCd = 0; p.passCd = 0; p.shootCd = 0;
    p.decision = null; p.thinkT = 0;
    p.beaten = false; p.gkDive = 0;
  }
  const kicker = teamOf(state, team).find((p) => p.role === 'FW');
  state.ball.x = PITCH.x + PITCH.w / 2;
  state.ball.y = PITCH.y + PITCH.h / 2;
  state.ball.vx = 0; state.ball.vy = 0;
  state.ball.owner = kicker;
  state.ball.lastTouch = team;
  state.kickoffTeam = team;
  state.controlled = kicker;
  // A kickoff starts a fresh attacking sequence for the kicking team.
  state.buildUp = { team, passes: 0, wonAt: state.elapsed, wonInOwnHalf: false, beats: 0 };
  state.regain = null;
  state.regainHold = 0;
  state.pendingPass = null;
  state.phase = 'kickoff';
  state.phaseT = 0;
  state.restart = null;
}

// ---------- possession ----------

function ownHalfOf(state, p) {
  const mid = PITCH.x + PITCH.w / 2;
  return p.team === 'home' ? p.x < mid : p.x > mid;
}

function setPossession(state, p) {
  const prevTeam = state.ball.owner ? state.ball.owner.team : null;
  state.ball.owner = p;
  state.ball.free = 0;
  state.ball.lastTouch = p.team;
  p.possessT = 0;
  // Completed pass? Credit the sequence the passer belongs to.
  if (state.pendingPass && state.pendingPass.to === p) {
    state.stats[p.team].passesOk += 1;
    if (state.buildUp && p.team === state.buildUp.team) {
      state.buildUp.passes += 1;
    } else if (state.regain && p.team === state.regain.team) {
      state.regain.passes += 1;
      // A completed pass proves the regain — commit the new sequence.
      commitRegain(state);
    }
    state.pendingPass = null;
  }
  if (prevTeam === p.team) return;
  // A quick regain flashes the counter-attack runs even before the
  // sequence is proven.
  state.justWon = 1.4;
  state.justWonTeam = p.team;
  // Possession changed team. A loose-ball scramble does NOT end an
  // attacking sequence: the new team must hold the ball (1.5s) or
  // complete a pass before their sequence replaces the old one. That
  // keeps TEAM MASTERCLASS / LIGHTNING COUNTER / SOLO MAGIC honest
  // instead of resetting on every trap.
  if (state.buildUp && p.team === state.buildUp.team) {
    state.regain = null;
    state.regainHold = 0;
  } else {
    state.regain = {
      team: p.team,
      at: state.elapsed,
      ownHalf: ownHalfOf(state, p),
      passes: 0,
      beats: 0,
    };
    state.regainHold = 0;
  }
  // Auto-switch the human's controlled player to the new owner, or to
  // the nearest defender when the opponents win it.
  if (p.team === 'home') {
    state.controlled = p;
  } else {
    state.controlled = nearestToBall(state, 'home');
  }
}

// Promote a proven regain into the current attacking sequence.
function commitRegain(state) {
  const r = state.regain;
  if (!r) return;
  state.buildUp = { team: r.team, passes: r.passes, wonAt: r.at, wonInOwnHalf: r.ownHalf, beats: r.beats };
  state.regain = null;
  state.regainHold = 0;
  for (const q of allPlayers(state)) q.beaten = false;
}

function nearestToBall(state, team) {
  let best = null;
  let bd = Infinity;
  for (const p of teamOf(state, team)) {
    if (p.role === 'GK') continue;
    const d = Math.hypot(p.x - state.ball.x, p.y - state.ball.y);
    if (d < bd) { bd = d; best = p; }
  }
  return best || teamOf(state, team)[0];
}

function switchControlled(state) {
  // Q: switch to the home outfield player nearest the ball.
  const next = nearestToBall(state, 'home');
  if (next) state.controlled = next;
}

// ---------- actions ----------

function applyPass(state, p) {
  if (p.passCd > 0 || state.ball.owner !== p) return;
  const target = bestPassTarget(state, p) || nearestMate(state, p);
  if (!target) return;
  const st = state.stats[p.team];
  st.passes += 1;
  p.passCd = PLAYER.passCd;
  // Lead the target slightly.
  const d = Math.hypot(target.x - p.x, target.y - p.y);
  const flight = Math.min(0.9, d / BALL.passSpeed);
  const tx = target.x + target.vx * flight;
  const ty = target.y + target.vy * flight;
  const ang = Math.atan2(ty - p.y, tx - p.x);
  const err = (state.rng.jitter(0.05)) * accuracyFactor(p);
  const power = Math.min(BALL.passMax, 360 + d * 0.45);
  kick(state.ball, ang + err, power);
  state.ball.lastTouch = p.team;
  state.pendingPass = { to: target, team: p.team, t: 0 };
  state.events.push({ type: 'kick', soft: true });
}

function nearestMate(state, p) {
  let best = null;
  let bd = Infinity;
  for (const m of teamOf(state, p.team)) {
    if (m === p) continue;
    const d = Math.hypot(m.x - p.x, m.y - p.y);
    if (d < bd) { bd = d; best = m; }
  }
  return best;
}

function applyShoot(state, p, angle, power) {
  if (p.shootCd > 0 || state.ball.owner !== p) return;
  const goalX = attackGoalX(p.team);
  const cy = goalCentreY();
  const dGoal = Math.hypot(goalX - p.x, cy - p.y);
  // Accuracy: distance, pressure, stamina, and a base spread. Strong
  // shots are not always best — error grows with power.
  let pressure = 0;
  for (const f of opponentsOf(state, p.team)) {
    if (Math.hypot(f.x - p.x, f.y - p.y) < 60) pressure += 1;
  }
  const spread = (0.045 + dGoal * 0.00012 + pressure * 0.045
    + (power / BALL.shootMax) * 0.05) * accuracyFactor(p)
    * (p.team === 'away' ? AI.awayError : 1);
  const finalAngle = angle + state.rng.jitter(spread);
  const finalPower = Math.max(BALL.shootMin, Math.min(BALL.shootMax, power));
  // On target? Project the ray to the goal line.
  const dx = Math.cos(finalAngle);
  const dy = Math.sin(finalAngle);
  let onTarget = false;
  if (Math.abs(dx) > 0.001) {
    const t = (goalX - p.x) / dx;
    if (t > 0) {
      const yAt = p.y + dy * t;
      onTarget = yAt > cy - GOAL.half && yAt < cy + GOAL.half;
    }
  }
  const st = state.stats[p.team];
  st.shots += 1;
  if (onTarget) st.onTarget += 1;
  state.lastShot = { team: p.team, dist: dGoal, onTarget };
  p.shootCd = PLAYER.shootCd;
  kick(state.ball, finalAngle, finalPower);
  state.ball.lastTouch = p.team;
  state.events.push({ type: 'kick' });
}

function applyTackle(state, p) {
  if (p.tackleCd > 0 || p.role === 'GK') return;
  p.tackleCd = PLAYER.tackleCd;
  const carrier = state.ball.owner;
  if (!carrier || carrier.team === p.team) return;
  const d = Math.hypot(p.x - carrier.x, p.y - carrier.y);
  if (d > PLAYER.tackleR + 6) return;
  const chance = 0.55 + 0.15 * (p.stamina / PLAYER.staminaMax)
    - 0.1 * (carrier.stamina / PLAYER.staminaMax);
  p.stamina = Math.max(0, p.stamina - PLAYER.tackleCost);
  if (state.rng.chance(Math.max(0.25, Math.min(0.85, chance)))) {
    state.stats[p.team].tackles += 1;
    // Ball spills loose toward the tackler's side.
    const ang = Math.atan2(p.y - carrier.y, p.x - carrier.x) + state.rng.jitter(0.4);
    kick(state.ball, ang, 170);
    state.ball.lastTouch = p.team;
    state.events.push({ type: 'kick', soft: true });
  }
}

// ---------- goals ----------

function classifyGoal(state, scoringTeam) {
  const b = state.buildUp || { passes: 0, wonAt: 0, wonInOwnHalf: false, beats: 0 };
  const s = state.lastShot;
  const final30 = state.timeLeft <= 30;
  const goAheadLate = state.elapsed >= 120
    && state.score[scoringTeam] === state.score[scoringTeam === 'home' ? 'away' : 'home'];
  if (final30 || goAheadLate) return GOAL_CLASSES.CLUTCH;
  if (b.passes >= 3) return GOAL_CLASSES.MASTERCLASS;
  if (b.wonInOwnHalf && state.elapsed - b.wonAt <= 8) return GOAL_CLASSES.COUNTER;
  if (b.beats >= 2) return GOAL_CLASSES.SOLO;
  if (s && s.dist > 230) return GOAL_CLASSES.LONG;
  if (b.passes >= 1) return GOAL_CLASSES.MASTERCLASS;
  return GOAL_CLASSES.SOLO;
}

export function scoreGoal(state, scoringTeam, scorer) {
  state.score[scoringTeam] += 1;
  const classification = classifyGoal(state, scoringTeam);
  state.goalInfo = { team: scoringTeam, classification, scorer: scorer ? scorer.id : null };
  state.phase = 'goal';
  state.phaseT = 0;
  state.events.push({ type: 'goal' });
  state.events.push({ type: 'cheer' });
  state.events.push({ type: 'whistle', short: true });
  state.ball.owner = null;
}

function endMatch(state) {
  state.phase = 'fulltime';
  state.phaseT = 0;
  state.winner = state.score.home > state.score.away ? 'home'
    : state.score.away > state.score.home ? 'away' : 'draw';
  state.events.push({ type: 'whistle' });
}

// ---------- restarts ----------

function startRestart(state, kind, team, x, y) {
  state.restart = { kind, team, x, y, timer: TIMING.restart };
  state.phase = 'kickoff';
  state.phaseT = 0;
}

function finishRestart(state) {
  const r = state.restart;
  state.restart = null;
  state.ball.x = r.x;
  state.ball.y = r.y;
  state.ball.vx = 0;
  state.ball.vy = 0;
  state.ball.owner = null;
  // Nearest player of the restarting team takes it.
  let best = null;
  let bd = Infinity;
  for (const p of teamOf(state, r.team)) {
    const d = Math.hypot(p.x - r.x, p.y - r.y);
    if (d < bd) { bd = d; best = p; }
  }
  if (best) {
    // Walk the taker to the spot first if far away — keep it simple:
    // place the ball at the taker's feet.
    state.ball.x = best.x;
    state.ball.y = best.y;
    setPossession(state, best);
    if (r.team === 'home') state.controlled = best;
  }
  state.phase = 'play';
  state.phaseT = 0;
}

function handleOutOfBounds(state, status) {
  const b = state.ball;
  const last = b.lastTouch || 'home';
  const cy = goalCentreY();
  if (status === 'goal-home') {
    scoreGoal(state, 'away', state.lastShot && state.lastShot.team === 'away' ? state.ball.owner : null);
    return;
  }
  if (status === 'goal-away') {
    scoreGoal(state, 'home', null);
    return;
  }
  if (status === 'out-top' || status === 'out-bottom') {
    // Throw-in to the team that did NOT touch it last.
    const team = last === 'home' ? 'away' : 'home';
    const y = status === 'out-top' ? PITCH.y + 4 : PITCH.y + PITCH.h - 4;
    const x = Math.max(PITCH.x + 30, Math.min(PITCH.x + PITCH.w - 30, b.x));
    startRestart(state, 'throw-in', team, x, y);
    return;
  }
  // Crossed a goal line outside the mouth.
  if (status === 'out-left') {
    // Away attacks the left goal.
    if (last === 'away') {
      startRestart(state, 'corner', 'away', PITCH.x + 8, b.y < cy ? PITCH.y + 8 : PITCH.y + PITCH.h - 8);
    } else {
      startRestart(state, 'goal-kick', 'home', PITCH.x + BOX.depth * 0.7, cy);
    }
    return;
  }
  if (status === 'out-right') {
    if (last === 'home') {
      startRestart(state, 'corner', 'home', PITCH.x + PITCH.w - 8, b.y < cy ? PITCH.y + 8 : PITCH.y + PITCH.h - 8);
    } else {
      startRestart(state, 'goal-kick', 'away', PITCH.x + PITCH.w - BOX.depth * 0.7, cy);
    }
  }
}

// ---------- main update ----------

export function update(state, input, dt) {
  const effDt = state.phase === 'goal' ? dt * TIMING.slowmo : dt;

  // Phase timers run on real time (celebration length is wall-clock);
  // ball physics below uses the slow-mo scaled dt.
  state.phaseT += dt;
  if (state.phase === 'kickoff') {
    const wait = state.restart ? TIMING.restart : TIMING.kickoff;
    if (state.phaseT >= wait) {
      if (state.restart) finishRestart(state);
      else {
        state.phase = 'play';
        state.phaseT = 0;
        state.events.push({ type: 'whistle', short: true });
      }
    }
  } else if (state.phase === 'goal') {
    if (state.phaseT >= TIMING.goalCelebrate) {
      // Conceding team kicks off.
      const conceded = state.goalInfo.team === 'home' ? 'away' : 'home';
      setupKickoff(state, conceded);
    }
  }
  if (state.phase === 'fulltime') return;

  // Clock runs only in open play.
  if (state.phase === 'play') {
    state.timeLeft -= dt;
    state.elapsed += dt;
    if (state.timeLeft <= 0) {
      state.timeLeft = 0;
      state.elapsed = MATCH_SECONDS;
      endMatch(state);
      return;
    }
  }
  if (state.justWon > 0) state.justWon -= dt;
  // A regain becomes the current attacking sequence once the new team
  // proves it by holding the ball; a quick win-back by the old team
  // cancels the candidate and the old sequence survives.
  if (state.regain && state.ball.owner) {
    if (state.ball.owner.team === state.regain.team) {
      state.regainHold += dt;
      if (state.regainHold > 1.5) commitRegain(state);
    } else if (state.buildUp && state.ball.owner.team === state.buildUp.team) {
      state.regain = null;
      state.regainHold = 0;
    }
  }
  if (state.pendingPass) {
    state.pendingPass.t += dt;
    if (state.pendingPass.t > 2.2) state.pendingPass = null;
  }

  // Possession seconds.
  if (state.ball.owner) {
    state.possSeconds[state.ball.owner.team] += dt;
  }

  // Human input: switch player, tactic is set by main.js.
  if (input && input.switchPlayer) switchControlled(state);

  // Move every player.
  const players = allPlayers(state);
  for (const p of players) {
    p.tackleCd = Math.max(0, p.tackleCd - dt);
    p.passCd = Math.max(0, p.passCd - dt);
    p.shootCd = Math.max(0, p.shootCd - dt);
    if (p.gkDive > 0) p.gkDive -= dt;
  }

  const frozen = state.phase === 'kickoff' || state.phase === 'goal';
  for (const p of players) {
    let move = { x: 0, y: 0 };
    let dash = false;
    let pressing = false;
    if (!frozen) {
      if (p === state.controlled && p.team === 'home' && input) {
        move = input.move || { x: 0, y: 0 };
        dash = !!input.dash;
        if (input.pass) applyPass(state, p);
        if (input.shoot) applyShoot(state, p, input.shoot.angle, input.shoot.power);
        if (input.tackle) applyTackle(state, p);
      } else {
        const d = decide(state, p, dt, state.rng);
        move = { x: d.mx, y: d.my };
        dash = !!d.dash;
        pressing = !!d.wantTackle || (state.ball.owner && state.ball.owner.team !== p.team
          && Math.hypot(p.x - state.ball.x, p.y - state.ball.y) < 120 && p.role !== 'GK');
        if (d.wantPass) applyPass(state, p);
        if (d.wantShoot) {
          const goalX = attackGoalX(p.team);
          const cy2 = goalCentreY();
          const aimY = cy2 + (d.shootAim ?? 0);
          const ang = Math.atan2(aimY - p.y, goalX - p.x) + state.rng.jitter(0.05);
          const dGoal = Math.hypot(goalX - p.x, cy2 - p.y);
          applyShoot(state, p, ang, Math.min(BALL.shootMax, 520 + dGoal * 1.4));
        }
        if (d.wantTackle) applyTackle(state, p);
      }
    }
    p.pressing = pressing;
    const moving = Math.hypot(move.x, move.y) > 0.05;
    updateStamina(p, dt, { dash: dash && moving, pressing, moving });
    // Accelerate toward desired velocity. Pressers get a small burst to
    // close the carrier down; the carrier dribbles a touch slower.
    const top = (p.role === 'GK' ? PLAYER.gkSpeed : dash ? PLAYER.dashSpeed : PLAYER.baseSpeed)
      * speedFactor(p)
      * (p.pressing ? 1.05 : 1)
      * (state.ball.owner === p ? 0.95 : 1);
    const tx = move.x * top;
    const ty = move.y * top;
    const ax = tx - p.vx;
    const ay = ty - p.vy;
    const aLen = Math.hypot(ax, ay);
    const step = PLAYER.accel * dt;
    if (aLen > 0.001) {
      const s = Math.min(1, step / aLen);
      p.vx += ax * s;
      p.vy += ay * s;
    }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    if (moving) p.facing = Math.atan2(move.y, move.x);
    // Keep players on the pitch (a small margin past the lines).
    p.x = Math.max(PITCH.x - 14, Math.min(PITCH.x + PITCH.w + 14, p.x));
    p.y = Math.max(PITCH.y - 14, Math.min(PITCH.y + PITCH.h + 14, p.y));
  }

  // Soft separation so players never stack.
  for (let i = 0; i < players.length; i++) {
    for (let j = i + 1; j < players.length; j++) {
      const a = players[i];
      const b2 = players[j];
      const dx = b2.x - a.x;
      const dy = b2.y - a.y;
      const d = Math.hypot(dx, dy);
      if (d > 0.001 && d < PLAYER.separation) {
        const push = (PLAYER.separation - d) / 2;
        const nx = dx / d;
        const ny = dy / d;
        a.x -= nx * push;
        a.y -= ny * push;
        b2.x += nx * push;
        b2.y += ny * push;
      }
    }
  }

  // Ball: owned balls ride with the carrier; free balls roll.
  const b = state.ball;
  if (b.owner) {
    b.owner.possessT += dt;
    // Dribbler-beats tracking: a defender the carrier runs past.
    // Credited to whichever sequence the carrier belongs to.
    if (state.phase === 'play') {
      for (const f of opponentsOf(state, b.owner.team)) {
        if (f.role === 'GK') continue;
        if (!f.beaten && Math.hypot(f.x - b.owner.x, f.y - b.owner.y) < 24) {
          f.beaten = true;
          if (state.buildUp && b.owner.team === state.buildUp.team) {
            state.buildUp.beats += 1;
          } else if (state.regain && b.owner.team === state.regain.team) {
            state.regain.beats += 1;
          }
        }
      }
    }
    placeOwnedBall(b, b.owner);
  } else {
    updateBall(b, effDt);
    b.free += effDt;
    // Trap / intercept / GK save. Fairness matters here: pick the
    // CLOSEST eligible player instead of the first in array order,
    // or one team would win every contested loose ball.
    if (state.phase === 'play') {
      const speed = ballSpeed(b);
      let trapper = null;
      let trapD = Infinity;
      let blocker = null;
      let blockD = Infinity;
      let saver = null;
      let saveD = Infinity;
      for (const p of players) {
        const d = Math.hypot(p.x - b.x, p.y - b.y);
        if (speed < BALL.trapSpeed) {
          if (d < PLAYER.trapR && d < trapD) { trapD = d; trapper = p; }
        } else {
          if (p.role === 'GK' && d < 40 && d < saveD) { saveD = d; saver = p; }
          if (d < 15 && d < blockD) { blockD = d; blocker = p; }
        }
      }
      if (trapper) {
        setPossession(state, trapper);
      } else if (saver && (!blocker || saveD <= blockD)) {
        // GK save: ball is flying at goal — parry it hard and wide so
        // it does not drop at the attacker's feet.
        const away = saver.team === 'home' ? 1 : -1;
        const ang = (away > 0 ? 0 : Math.PI) + (b.y > goalCentreY() ? 1.0 : -1.0);
        kick(b, ang, Math.max(330, speed * 0.6));
        b.lastTouch = saver.team;
        state.events.push({ type: 'save' });
        saver.gkDive = 0.4;
      } else if (blocker) {
        // Block: fast ball is slowed and deflected.
        b.vx *= 0.55;
        b.vy *= 0.55;
        const j = state.rng.jitter(0.35);
        const s2 = ballSpeed(b);
        const a = Math.atan2(b.vy, b.vx) + j;
        b.vx = Math.cos(a) * s2;
        b.vy = Math.sin(a) * s2;
        b.lastTouch = blocker.team;
      }
    }
  }

  // Out of bounds / goals — only in open play.
  if (state.phase === 'play' && !b.owner) {
    const status = ballOutStatus(b);
    if (status) handleOutOfBounds(state, status);
  }

  // Safety net: the ball must never be lost. If it somehow ends up far
  // outside the pitch without triggering a restart, drop it back in.
  if (!b.owner && (b.x < PITCH.x - 120 || b.x > PITCH.x + PITCH.w + 120
    || b.y < PITCH.y - 120 || b.y > PITCH.y + PITCH.h + 120)) {
    b.x = PITCH.x + PITCH.w / 2;
    b.y = PITCH.y + PITCH.h / 2;
    b.vx = 0;
    b.vy = 0;
  }
}

// Stats helpers for the FULL TIME screen.
export function possessionPct(state) {
  const total = state.possSeconds.home + state.possSeconds.away;
  if (total < 1) return { home: 50, away: 50 };
  return {
    home: Math.round((state.possSeconds.home / total) * 100),
    away: 100 - Math.round((state.possSeconds.home / total) * 100),
  };
}

export function passAccuracy(stats) {
  if (stats.passes === 0) return 0;
  return Math.round((stats.passesOk / stats.passes) * 100);
}
