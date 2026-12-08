// FINAL WHISTLE — player AI.
// One job: decide what every non-human player does each tick.
// Teammates hold shape and offer lanes; opponents press, cut lanes and
// attack; goalkeepers hold the line and dive. No rendering, no rules.

import { AI, BALL, GOAL, PITCH, PLAYER } from './config.js';
import { formationSpot, teamOf, opponentsOf, speedFactor } from './players.js';
import { tacticOf, AWAY_TACTIC } from './tactics.js';
import { attackGoalX, goalCentreY } from './config.js';

function dist(ax, ay, bx, by) {
  return Math.hypot(ax - bx, ay - by);
}

function norm(dx, dy) {
  const d = Math.hypot(dx, dy);
  if (d < 0.001) return { x: 0, y: 0 };
  return { x: dx / d, y: dy / d };
}

// Is the straight shot from (x,y) to the goal mouth blocked by a defender?
// Only a defender genuinely in the way counts: ahead of the shooter
// (at least 60px along the shot, so the presser standing on the
// carrier's toes does not "block" it) and close to the shot line.
export function shotLaneOpen(state, x, y, goalX) {
  const cy = goalCentreY();
  const foes = opponentsOf(state, state.ball.owner ? state.ball.owner.team : 'home');
  for (const f of foes) {
    if (f.role === 'GK') continue;
    const ax = x, ay = y, bx = goalX, by = cy;
    const abx = bx - ax, aby = by - ay;
    const len2 = abx * abx + aby * aby;
    let t = len2 > 0 ? ((f.x - ax) * abx + (f.y - ay) * aby) / len2 : 0;
    t = Math.max(0, Math.min(1, t));
    const along = t * Math.sqrt(len2);
    if (along < 60) continue; // too close to the shooter to block
    const px = ax + abx * t, py = ay + aby * t;
    if (dist(f.x, f.y, px, py) < 34) return false;
  }
  return true;
}

// How close does point (px,py) come to the segment (ax,ay)-(bx,by)?
function segmentDist(px, py, ax, ay, bx, by) {
  const abx = bx - ax, aby = by - ay;
  const len2 = abx * abx + aby * aby;
  let t = len2 > 0 ? ((px - ax) * abx + (py - ay) * aby) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  return dist(px, py, ax + abx * t, ay + aby * t);
}

// Score every pass target for the carrier: open, forward, roughly
// in the direction the carrier is facing — and with a clear LANE: an
// opponent standing on the passing line is what kills real passes,
// so targets whose lane is patrolled are heavily penalised.
// Returns the candidates best-first. Shared by bestPassTarget (the
// decision) and passLaneTargets (the BALANCED lane display in
// render.js), so the lines on screen are the game's real options.
function scorePassTargets(state, carrier) {
  const mates = teamOf(state, carrier.team).filter((m) => m !== carrier);
  const foes = opponentsOf(state, carrier.team);
  const dir = carrier.team === 'home' ? 1 : -1;
  const scored = [];
  for (const m of mates) {
    const d = dist(carrier.x, carrier.y, m.x, m.y);
    if (d < 40 || d > 620) continue;
    // Openness: distance to the nearest opponent.
    let open = Infinity;
    // Lane clearance: the closest an opponent gets to the pass line.
    let lane = Infinity;
    for (const f of foes) {
      open = Math.min(open, dist(m.x, m.y, f.x, f.y));
      if (f.role !== 'GK') {
        lane = Math.min(lane, segmentDist(f.x, f.y, carrier.x, carrier.y, m.x, m.y));
      }
    }
    // Forward progress matters, but not at the cost of a closed lane.
    const forward = (m.x - carrier.x) * dir;
    const facing = Math.cos(carrier.facing) * (m.x - carrier.x)
      + Math.sin(carrier.facing) * (m.y - carrier.y);
    let score = open * 1.6 + forward * 0.9 + facing * 0.4 - d * 0.25;
    if (lane < 28) score -= (28 - lane) * 3.5;
    scored.push({ m, score });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.map((s) => s.m);
}

// Best pass target for the carrier. Returns null if nobody is sensible.
export function bestPassTarget(state, carrier) {
  const ranked = scorePassTargets(state, carrier);
  return ranked.length ? ranked[0] : null;
}

// The carrier's best few passing lanes, best first (for display).
export function passLaneTargets(state, carrier, n = 3) {
  return scorePassTargets(state, carrier).slice(0, n);
}

function moveToward(p, tx, ty, speedMul = 1) {
  const d = dist(p.x, p.y, tx, ty);
  if (d < 6) return { mx: 0, my: 0, dash: false, arrive: true };
  const n = norm(tx - p.x, ty - p.y);
  // Ease off as we arrive so players don't orbit their spot.
  const mul = Math.min(1, d / 40) * speedMul;
  return { mx: n.x * mul, my: n.y * mul, dash: false, arrive: false };
}

// Where will this loose ball have slowed enough to trap?
function trapPoint(ball) {
  const s0 = Math.hypot(ball.vx, ball.vy);
  if (s0 <= BALL.trapSpeed) return { x: ball.x, y: ball.y };
  const tTrap = Math.log(s0 / BALL.trapSpeed) / BALL.friction;
  const k = (1 - Math.exp(-BALL.friction * tTrap)) / BALL.friction;
  return { x: ball.x + ball.vx * k, y: ball.y + ball.vy * k };
}

function decideLooseBall(state, p, rng) {
  const ball = state.ball;
  const myTeam = teamOf(state, p.team);
  // The intended pass receiver always goes for the ball.
  let chase = state.pendingPass && state.pendingPass.to === p;
  if (!chase && p.role !== 'GK') {
    let nearest = null;
    let best = Infinity;
    for (const m of myTeam) {
      if (m.role === 'GK') continue;
      const d = dist(m.x, m.y, ball.x, ball.y);
      if (d < best) { best = d; nearest = m; }
    }
    chase = nearest === p;
  }
  if (chase && state.pendingPass && p.team !== state.pendingPass.team) {
    // Opponents cannot react to every pass in flight: unless the ball
    // is coming down close to them, they hold their shape instead of
    // teleport-chasing the receiver's ball. Interceptions still happen
    // when a pass is played into a patrolled area.
    const tp = trapPoint(ball);
    if (dist(p.x, p.y, tp.x, tp.y) > 140) chase = false;
  }
  if (!chase && p.role === 'GK') {
    chase = dist(p.x, p.y, ball.x, ball.y) < 130;
  }
  if (!chase) {
    // Hold shape while a teammate chases.
    const spot = formationSpot(p, ball, false, tacticOf(p.team === 'home' ? state.tactic : AWAY_TACTIC));
    const m = moveToward(p, spot.x, spot.y, 0.8);
    return { ...m, wantPass: false, wantShoot: false, wantTackle: false };
  }
  // Chase the ball's predicted position so passes are met, not watched.
  // The intended receiver runs to where the ball will be slow enough to
  // trap (integrating friction), not where it is right now.
  let tx, ty;
  if (state.pendingPass && state.pendingPass.to === p) {
    const s0 = Math.hypot(ball.vx, ball.vy);
    if (s0 > BALL.trapSpeed) {
      const tTrap = Math.log(s0 / BALL.trapSpeed) / BALL.friction;
      const k = (1 - Math.exp(-BALL.friction * tTrap)) / BALL.friction;
      tx = ball.x + ball.vx * k;
      ty = ball.y + ball.vy * k;
    } else {
      tx = ball.x;
      ty = ball.y;
    }
  } else {
    const t = 0.35;
    tx = ball.x + ball.vx * t;
    ty = ball.y + ball.vy * t;
  }
  const d = dist(p.x, p.y, tx, ty);
  const m = moveToward(p, tx, ty, 1);
  return { ...m, dash: d > 90 && p.stamina > 40, wantPass: false, wantShoot: false, wantTackle: false };
}

function decideGK(state, p, rng) {
  const ball = state.ball;
  const ownGoalX = p.team === 'home' ? PITCH.x : PITCH.x + PITCH.w;
  const inX = p.team === 'home' ? ownGoalX + 16 : ownGoalX - 16;
  const cy = goalCentreY();
  // Track the ball laterally, weighted toward the goal centre.
  let targetY = cy + (ball.y - cy) * 0.55;
  targetY = Math.max(cy - GOAL.half - 18, Math.min(cy + GOAL.half + 18, targetY));
  // Dive: ball is flying at our goal and close.
  const ballComing = ball.owner === null
    && Math.abs(ball.vx) > 240
    && ((p.team === 'home' && ball.vx < 0) || (p.team === 'away' && ball.vx > 0))
    && dist(p.x, p.y, ball.x, ball.y) < 360;
  if (ballComing && p.gkDive <= 0) {
    p.gkDive = 0.45;
    return { mx: norm(ball.x - p.x, ball.y - p.y).x, my: norm(ball.x - p.x, ball.y - p.y).y, dash: true, wantPass: false, wantShoot: false, wantTackle: false };
  }
  if (p.gkDive > 0) {
    const n = norm(ball.x - p.x, ball.y - p.y);
    return { mx: n.x, my: n.y, dash: true, wantPass: false, wantShoot: false, wantTackle: false };
  }
  // With the ball at our feet (goal kick / back pass), play it out.
  if (ball.owner === p) {
    const target = bestPassTarget(state, p);
    if (target) return { mx: 0, my: 0, dash: false, wantPass: true, wantShoot: false, wantTackle: false };
    return { mx: 0, my: 0, dash: false, wantPass: false, wantShoot: false, wantTackle: false };
  }
  const m = moveToward(p, inX, targetY, 0.9);
  return { ...m, wantPass: false, wantShoot: false, wantTackle: false };
}

// Decide for one AI-controlled outfield player. Called at most every
// AI.thinkEvery seconds; the cached decision is reused between ticks.
export function decide(state, p, dt, rng) {
  p.thinkT -= dt;
  if (p.decision && p.thinkT > 0) return p.decision;
  const tacticName = p.team === 'home' ? state.tactic : AWAY_TACTIC;
  const mods = tacticOf(tacticName);
  const ball = state.ball;
  const myTeam = teamOf(state, p.team);
  const foes = opponentsOf(state, p.team);
  const weHaveBall = ball.owner && ball.owner.team === p.team;
  const iHaveBall = ball.owner === p;
  let d;
  if (p.role === 'GK') {
    // The keeper ALWAYS uses the keeper branch — including while the
    // ball is loose. Routing a loose ball to decideLooseBall first
    // (as before) meant a shot flying at goal was answered by the
    // generic chase logic, and decideGK's dive condition could never
    // fire at all. decideGK handles every ball state itself: dive at
    // a shot, play out when it has the ball, hold the line otherwise.
    d = decideGK(state, p, rng);
  } else if (!ball.owner) {
    d = decideLooseBall(state, p, rng);
  } else if (iHaveBall) {
    d = decideCarrier(state, p, mods, rng);
  } else if (weHaveBall) {
    d = decideSupport(state, p, mods, rng);
  } else {
    d = decideDefend(state, p, foes, mods, rng);
  }
  // Away team is a touch slower and a touch less sharp — beatable.
  if (p.team === 'away') {
    d.mx *= AI.awaySpeed;
    d.my *= AI.awaySpeed;
  }
  d.mx *= speedFactor(p);
  d.my *= speedFactor(p);
  p.decision = d;
  p.thinkT = AI.thinkEvery + (p.team === 'away' ? AI.reaction * 0.4 : 0);
  return d;
}

function decideCarrier(state, p, mods, rng) {
  const ball = state.ball;
  // Just after a kickoff the taker settles: hold position briefly
  // instead of instantly playing the ball into the centre scrum.
  if (state.kickoffGrace > 0) {
    return { mx: 0, my: 0, dash: false, wantPass: false, wantShoot: false, wantTackle: false };
  }
  const goalX = attackGoalX(p.team);
  const cy = goalCentreY();
  const dGoal = dist(p.x, p.y, goalX, cy);
  // Nearest pressuring defender.
  let nearest = Infinity;
  for (const f of opponentsOf(state, p.team)) {
    nearest = Math.min(nearest, dist(p.x, p.y, f.x, f.y));
  }
  const pressed = nearest < 70;
  // Shoot when in range, lane is open, and the moment feels right.
  // The carrier needs a touch to settle first, but only a short one —
  // a parried ball dropping in the box should be strikeable on the
  // follow-up, not watched while the defence resets.
  // Aim at a corner of the mouth, not dead centre — the keeper covers
  // the middle well.
  if (p.possessT > 0.4 && dGoal < AI.shootR * mods.shootBias && shotLaneOpen(state, p.x, p.y, goalX)) {
    const chance = AI.shootChance * (pressed ? 1.4 : 1) * (dGoal < 170 ? 1.3 : 0.8);
    if (rng.chance(Math.min(0.9, chance))) {
      const aim = (rng.chance(0.5) ? 1 : -1) * rng.range(18, 44);
      return { mx: 0, my: 0, dash: false, wantPass: false, wantShoot: true, shootAim: aim, wantTackle: false };
    }
  }
  // Pressed and a lane is open: pass.
  if (pressed && rng.chance(AI.passChance)) {
    const t = bestPassTarget(state, p);
    if (t) return { mx: 0, my: 0, dash: false, wantPass: true, wantShoot: false, wantTackle: false };
  }
  // Otherwise dribble at goal, steering around the nearest defender.
  let tx = goalX + (p.team === 'home' ? -30 : 30);
  let ty = cy + (p.y - cy) * 0.45;
  let steerX = 0, steerY = 0;
  for (const f of opponentsOf(state, p.team)) {
    const dd = dist(p.x, p.y, f.x, f.y);
    if (dd < 60 && dd > 0.01) {
      steerX += ((p.x - f.x) / dd) * (60 - dd);
      steerY += ((p.y - f.y) / dd) * (60 - dd);
    }
  }
  const m = moveToward(p, tx + steerX, ty + steerY, 1);
  // Sprint into space when the lane ahead is clear.
  let dash = !pressed && dGoal > 200 && p.stamina > 45 && rng.chance(0.5);
  // On a genuine break (the ball was just won and this team's tactic
  // is built to run forward — COUNTER), the carrier bursts toward
  // goal instead of cruising: the transition IS the tactic's payoff,
  // and it only exists inside the brief justWon window.
  if (state.justWon > 0 && state.justWonTeam === p.team && mods.runForward > 1
    && p.stamina > 30) {
    dash = true;
  }
  return { ...m, dash, wantPass: false, wantShoot: false, wantTackle: false };
}

function decideSupport(state, p, mods, rng) {
  const ball = state.ball;
  const spot = formationSpot(p, ball, true, mods);
  let tx = spot.x, ty = spot.y;
  // After winning the ball, COUNTER pushes runners forward; everyone
  // makes a run up the pitch when the carrier is deep.
  if (state.justWon > 0 && mods.runForward > 1) {
    const dir = p.team === 'home' ? 1 : -1;
    tx += dir * 130 * (mods.runForward - 1);
  }
  // Stay out of the carrier's lane: drift sideways if too close.
  const carrier = ball.owner;
  if (carrier && dist(p.x, p.y, carrier.x, carrier.y) < 55) {
    ty += p.y < carrier.y ? -50 : 50;
  }
  const m = moveToward(p, tx, ty, 0.85);
  const dash = state.justWon > 0 && mods.runForward > 1 && p.stamina > 50;
  return { ...m, dash, wantPass: false, wantShoot: false, wantTackle: false };
}

function decideDefend(state, p, foes, mods, rng) {
  const ball = state.ball;
  const myTeam = teamOf(state, p.team);
  // Rank our outfield players by distance to the ball.
  const ranked = myTeam
    .filter((m) => m.role !== 'GK')
    .map((m) => ({ m, d: dist(m.x, m.y, ball.x, ball.y) }))
    .sort((a, b) => a.d - b.d);
  const myRank = ranked.findIndex((r) => r.m === p);
  const myDist = myRank >= 0 ? ranked[myRank].d : Infinity;
  // The tactic's pressR genuinely decides who engages: the nearest
  // defender presses only inside the press radius (BALANCED 190,
  // HIGH PRESS ~300, COUNTER ~135). HIGH PRESS also sends the
  // second-nearest defender, so pressure arrives in numbers — at the
  // stamina cost tactics.pressDrain applies in match.js.
  const pressR = AI.pressR * mods.pressR;
  // Box protection overrides the press radius: when the carrier is
  // threatening our goal, the nearest defender steps out to meet him
  // even from beyond pressR — a defence that never engages at its own
  // box edge just watches the carrier circulate in front of it.
  const myGoalX = p.team === 'home' ? PITCH.x : PITCH.x + PITCH.w;
  const ballThreat = dist(ball.x, ball.y, myGoalX, goalCentreY()) < 430;
  const isPresser = myRank === 0 && (myDist < pressR || (ballThreat && myDist < 330));
  const isSecondPresser = mods.pressR > 1.2 && myRank === 1 && myDist < pressR * 0.8;
  if (isPresser || isSecondPresser) {
    // Press the carrier.
    const m = moveToward(p, ball.x, ball.y, 1);
    const dash = myDist > 90 && p.stamina > 35;
    const tackle = ball.owner && ball.owner.team !== p.team
      && dist(p.x, p.y, ball.owner.x, ball.owner.y) < PLAYER.tackleR
      && p.tackleCd <= 0;
    return { ...m, dash, pressing: true, wantPass: false, wantShoot: false, wantTackle: !!tackle };
  }
  // Everyone else: hold shape, shifted toward our own goal, and shade
  // toward the nearest opponent to cut the passing lane.
  const spot = formationSpot(p, ball, false, mods);
  let tx = spot.x, ty = spot.y;
  let nearestFoe = null;
  let fd = Infinity;
  for (const f of foes) {
    if (f.role === 'GK') continue;
    const d = dist(p.x, p.y, f.x, f.y);
    if (d < fd) { fd = d; nearestFoe = f; }
  }
  if (nearestFoe && fd < 200) {
    // Shade halfway toward the opponent we are marking.
    tx = tx * 0.6 + nearestFoe.x * 0.4;
    ty = ty * 0.6 + nearestFoe.y * 0.4;
  }
  const m = moveToward(p, tx, ty, 0.8);
  return { ...m, dash: false, wantPass: false, wantShoot: false, wantTackle: false };
}

// Input for the human-controlled player when nobody is driving it
// (screenshot simulation). Acts like a teammate AI with the ball.
export function autoInput(state, rng) {
  const p = state.controlled;
  if (!p) return { move: { x: 0, y: 0 }, dash: false, pass: false, shoot: null, tackle: false };
  const d = decide(state, p, 1 / 60, rng);
  const input = {
    move: { x: d.mx, y: d.my },
    dash: !!d.dash,
    pass: !!d.wantPass,
    shoot: null,
    tackle: !!d.wantTackle,
  };
  if (d.wantShoot) {
    const goalX = attackGoalX(p.team);
    const cy = goalCentreY();
    const dGoal = dist(p.x, p.y, goalX, cy);
    const aimY = cy + (d.shootAim ?? (rng.chance(0.5) ? 1 : -1) * 30);
    const ang = Math.atan2(aimY - p.y, goalX - p.x) + rng.jitter(0.05);
    input.shoot = { angle: ang, power: Math.min(BALL.shootMax, 520 + dGoal * 1.4) };
  }
  return input;
}
