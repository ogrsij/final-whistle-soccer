// FINAL WHISTLE — match state machine.
// One job: the rules. Clock, score, phases, restarts, stats, possession,
// passes, shots, tackles, goal classification. No drawing, no input
// devices — update() takes a plain input object so Node can drive it.

import { AI, BALL, GOAL, MATCH_SECONDS, PITCH, PLAYER, SIX, TIMING } from './config.js';
import { ballOutStatus, ballSpeed, createBall, kick, placeOwnedBall, updateBall } from './ball.js';
import { allPlayers, createTeams, opponentsOf, speedFactor, teamOf, updateStamina, accuracyFactor } from './players.js';
import { bestPassTarget, decide, shotLaneOpen } from './ai.js';
import { attackGoalX, goalCentreY } from './config.js';
import { tacticOf, AWAY_TACTIC } from './tactics.js';
import { createRng } from './rng.js';

// Goal classification priority (documented, applied in order):
// 1 CLUTCH FINISH — goal in the final 30s, or a late go-ahead goal
//   (scores level before the goal, 120s+ played — judged on the
//   PRE-goal score; see scoreGoal).
// 2 TEAM MASTERCLASS — 3+ passes in the build-up.
// 3 LIGHTNING COUNTER — scored within 8s of winning the ball in own half.
// 4 SOLO MAGIC — the scorer beat 2+ defenders on the dribble.
// 5 LONG-RANGE SCREAMER — shot from outside the box / long distance.
// Fallbacks stay honest: TEAM MASTERCLASS has no fallback — fewer
// than 3 passes is never a masterclass. 1+ dribble beats → SOLO
// MAGIC, a long shot → LONG-RANGE, otherwise a plain, well-taken
// goal is a CLEAN FINISH.
export const GOAL_CLASSES = {
  CLUTCH: 'CLUTCH FINISH',
  MASTERCLASS: 'TEAM MASTERCLASS',
  COUNTER: 'LIGHTNING COUNTER',
  SOLO: 'SOLO MAGIC',
  LONG: 'LONG-RANGE SCREAMER',
  CLEAN: 'CLEAN FINISH',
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
    lastPossTeam: null,    // last team to hold the ball substantively (A1)
    goalInfo: null,        // {team, classification, scorer}
    goalLog: [],           // [{team, classification, at}] for FULL TIME
    passFx: null,          // {x, y, t} brief ring when a pass lands
    restart: null,         // {kind, team, x, y, timer}
    events: [],            // drained by main.js for audio
    winner: null,          // 'home' | 'away' | 'draw'
    kickoffTeam: 'home',
    kickoffGrace: 0,       // seconds the kickoff taker holds the ball
  };
  setupKickoff(state, 'home', true);
  return state;
}

// fresh=true only for the opening kickoff: full stamina. After a goal,
// players get a breather (+12), not a full reset — only the first
// kickoff of the match starts everyone at 100.
function setupKickoff(state, team, fresh = false) {
  const { home, away } = state;
  const centreX = PITCH.x + PITCH.w / 2;
  const centreY = PITCH.y + PITCH.h / 2;
  for (const p of home.concat(away)) {
    p.x = p.homeX;
    p.y = p.homeY;
    p.vx = 0; p.vy = 0;
    p.stamina = fresh
      ? PLAYER.staminaMax
      : Math.min(PLAYER.staminaMax, p.stamina + 12);
    p.tackleCd = 0; p.passCd = 0; p.shootCd = 0;
    p.decision = null; p.thinkT = 0;
    p.beaten = false; p.beatClose = false; p.gkDive = 0;
    p.possessT = 0;
    // Nobody may start a kickoff in the opponents' half: clamp every
    // player to their own side of the centre line.
    if (p.team === 'home') p.x = Math.min(p.x, centreX - 26);
    else p.x = Math.max(p.x, centreX + 26);
  }
  const kicker = teamOf(state, team).find((p) => p.role === 'FW');
  // The kicker stands on the centre spot, just behind the ball on his
  // own side of the line.
  const dir = team === 'home' ? 1 : -1;
  kicker.x = centreX - dir * (BALL.dribbleGap + 2);
  kicker.y = centreY;
  kicker.facing = dir > 0 ? 0 : Math.PI;
  state.ball.x = PITCH.x + PITCH.w / 2;
  state.ball.y = PITCH.y + PITCH.h / 2;
  state.ball.vx = 0; state.ball.vy = 0;
  state.ball.owner = kicker;
  state.ball.lastTouch = team;
  state.kickoffTeam = team;
  // The human's controlled player is ALWAYS a home player: on a CPU
  // kickoff the selection ring goes to the home FW, never to the CPU
  // kicker who happens to be standing on the centre spot.
  state.controlled = kicker.team === 'home'
    ? kicker
    : teamOf(state, 'home').find((p) => p.role === 'FW');
  // A kickoff starts a fresh attacking sequence for the kicking team.
  state.buildUp = { team, passes: 0, wonAt: state.elapsed, wonInOwnHalf: false, beats: 0 };
  state.regain = null;
  state.regainHold = 0;
  state.pendingPass = null;
  // A kickoff is a hard reset for the evidence goal classification
  // reads: the kicking team substantively holds the ball, and no
  // shot from the previous phase of the match may label the next
  // goal (round-4 A1/A2).
  state.lastPossTeam = team;
  state.lastShot = null;
  state.phase = 'kickoff';
  state.phaseT = 0;
  state.restart = null;
  // Brief grace after a kickoff: the taker settles on the ball before
  // the AI will play it — no instant kickoff pass into the scrum.
  state.kickoffGrace = 0.8;
}

// ---------- possession ----------

function ownHalfOf(state, p) {
  const mid = PITCH.x + PITCH.w / 2;
  return p.team === 'home' ? p.x < mid : p.x > mid;
}

function setPossession(state, p) {
  const prevOwner = state.ball.owner;
  const prevTeam = prevOwner ? prevOwner.team : null;
  // How long the ball had been travelling BEFORE this touch resets
  // the clock. The completed-pass window below must judge this saved
  // value — judging state.ball.free after the reset would compare 0
  // against the window and always pass.
  const freeBefore = state.ball.free;
  state.ball.owner = p;
  state.ball.free = 0;
  state.ball.lastTouch = p.team;
  p.possessT = 0;
  // A new carrier starts a new dribble: any defender "closed on" by
  // the previous carrier is no longer mid-beat.
  if (prevOwner && prevOwner !== p) {
    for (const q of allPlayers(state)) q.beatClose = false;
  }
  // An opponent collecting the ball ends the pass: it was cut out,
  // and a teammate winning the SECOND ball does not retroactively
  // complete it.
  if (state.pendingPass && p.team !== state.pendingPass.team) {
    state.pendingPass = null;
  }
  // Completed pass? Credit the sequence the passer belongs to. The
  // intended receiver landing it is the normal case; a pass collected
  // by a DIFFERENT teammate also counts — but only while the ball is
  // still travelling from the kick (free <= 1.1s). A teammate walking
  // onto a dead loose ball later is a recovery, not a completed pass.
  if (state.pendingPass && p.team === state.pendingPass.team
    && (state.pendingPass.to === p || freeBefore <= 1.1)) {
    state.stats[p.team].passesOk += 1;
    if (state.buildUp && p.team === state.buildUp.team) {
      state.buildUp.passes += 1;
    } else if (state.regain && p.team === state.regain.team) {
      state.regain.passes += 1;
      // A completed pass proves the regain — commit the new sequence.
      commitRegain(state);
    }
    state.pendingPass = null;
    // Brief visual confirmation where the pass landed.
    state.passFx = { x: p.x, y: p.y, t: 0.55 };
  }
  if (prevTeam === p.team) return;
  // justWon is the counter-attack trigger, and it must mean the ball
  // was genuinely WON from the opponents. Judge it against the last
  // team to hold the ball substantively (state.lastPossTeam, kept by
  // the update loop): collecting a loose ball your own team just
  // played — a completed pass, a heavy touch, a blocked pass your
  // teammate recovers — is a continuation of your own possession,
  // not a counter-attack launch. (Judging by prevOwner alone failed
  // here: the ball is almost always ownerless when collected, so a
  // teammate's pass used to flash the counter runs.)
  if (state.lastPossTeam && state.lastPossTeam !== p.team) {
    state.justWon = 1.4;
    state.justWonTeam = p.team;
    // A genuine change of attacking team also retires the previous
    // team's shot record, so it can never classify the next goal.
    state.lastShot = null;
  }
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
  for (const q of allPlayers(state)) { q.beaten = false; q.beatClose = false; }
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
  // Q: cycle through the home outfield players in order of distance to
  // the ball. If the nearest player is already controlled, Q moves on
  // to the next-nearest — it always lands on a different, useful player
  // instead of re-selecting the one you already have.
  const cands = teamOf(state, 'home')
    .filter((p) => p.role !== 'GK')
    .sort((a, b) => Math.hypot(a.x - state.ball.x, a.y - state.ball.y)
      - Math.hypot(b.x - state.ball.x, b.y - state.ball.y));
  if (!cands.length) return;
  const i = cands.indexOf(state.controlled);
  state.controlled = cands[(i + 1) % cands.length];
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
  // Longer passes are harder to place: the angular error grows with
  // distance, so a long ball can drift off the receiver's run where a
  // defender collects it.
  const err = (state.rng.jitter(0.035 + d * 0.00007)) * accuracyFactor(p);
  // Power by distance: under exponential friction the ball's speed
  // after travelling d px is (power - friction * d), so choose power
  // to arrive at the receiver briskly (~265 px/s): firm enough that a
  // defender can step in and cut it out, controlled enough to trap.
  const power = Math.min(BALL.passMax, 265 + BALL.friction * d + 40);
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
  const spread = (0.040 + dGoal * 0.00010 + pressure * 0.045
    + (power / BALL.shootMax) * 0.042) * accuracyFactor(p)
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
  state.lastShot = { team: p.team, dist: dGoal, onTarget, at: state.elapsed };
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

export function classifyGoal(state, scoringTeam) {
  // Only the SCORING team's own sequence may classify their goal.
  // The live buildUp can still belong to the opponents (their attack
  // was broken up seconds ago), and lastShot can be a stale record of
  // the other team's last effort — neither may leak into this label.
  // A still-unproven regain BY the scoring team is their freshest
  // sequence, so it takes precedence when it is theirs.
  let b = { passes: 0, wonAt: 0, wonInOwnHalf: false, beats: 0 };
  if (state.regain && state.regain.team === scoringTeam) {
    b = {
      passes: state.regain.passes,
      wonAt: state.regain.at,
      wonInOwnHalf: state.regain.ownHalf,
      beats: state.regain.beats,
    };
  } else if (state.buildUp && state.buildUp.team === scoringTeam) {
    b = state.buildUp;
  }
  const rawShot = state.lastShot && state.lastShot.team === scoringTeam
    ? state.lastShot
    : null;
  // A shot record is evidence about THIS goal only while it is
  // fresh: struck during the sequence that produced the goal (not
  // before it started) and within the last few seconds. A shot from
  // an earlier, finished attack — even by the same team — must not
  // relabel a later dribble-in or scramble as a LONG-RANGE SCREAMER.
  // (Kickoffs, restarts and genuine possession changes also clear
  // lastShot outright; this window is the second line of defence.)
  const s = rawShot && rawShot.at !== undefined
    && rawShot.at >= b.wonAt - 0.001
    && state.elapsed - rawShot.at <= 8
    ? rawShot
    : null;
  const final30 = state.timeLeft <= 30;
  // IMPORTANT: scoreGoal classifies BEFORE incrementing the score, so
  // the scores seen here are pre-goal. Level scores at 120s+ means this
  // goal puts the scorer ahead — a late go-ahead goal. (Judging after
  // the increment, as before, fired CLUTCH on late EQUALISERS instead.)
  const other = scoringTeam === 'home' ? 'away' : 'home';
  const goAheadLate = state.elapsed >= 120
    && state.score[scoringTeam] === state.score[other];
  if (final30 || goAheadLate) return GOAL_CLASSES.CLUTCH;
  if (b.passes >= 3) return GOAL_CLASSES.MASTERCLASS;
  if (b.wonInOwnHalf && state.elapsed - b.wonAt <= 8) return GOAL_CLASSES.COUNTER;
  if (b.beats >= 2) return GOAL_CLASSES.SOLO;
  if (s && s.dist > 230) return GOAL_CLASSES.LONG;
  // Fallbacks: keep the label honest about what actually happened.
  // TEAM MASTERCLASS has NO fallback — 2 passes is a good goal, not
  // a masterclass. A plain, well-taken finish is a CLEAN FINISH.
  if (b.beats >= 1) return GOAL_CLASSES.SOLO;
  if (s && s.dist > 180) return GOAL_CLASSES.LONG;
  return GOAL_CLASSES.CLEAN;
}

export function scoreGoal(state, scoringTeam, scorer) {
  // Classify first, while the score still shows the pre-goal state.
  const classification = classifyGoal(state, scoringTeam);
  state.score[scoringTeam] += 1;
  state.goalInfo = { team: scoringTeam, classification, scorer: scorer ? scorer.id : null };
  state.goalLog.push({ team: scoringTeam, classification, at: Math.floor(state.elapsed) });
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
  // A restart is taken FROM THE SPOT where the rules put it — never
  // from wherever the nearest player happens to be standing. Pick the
  // taker now (the keeper for a goal kick, else the nearest outfield
  // player); during the pause he walks to the spot (see update), and
  // the ball is placed at the spot itself.
  let taker = null;
  let bd = Infinity;
  for (const p of teamOf(state, team)) {
    if (kind === 'goal-kick' ? p.role !== 'GK' : p.role === 'GK') continue;
    const d = Math.hypot(p.x - x, p.y - y);
    if (d < bd) { bd = d; taker = p; }
  }
  if (!taker) taker = teamOf(state, team)[0];
  state.restart = { kind, team, x, y, timer: TIMING.restart, taker };
  state.pendingPass = null; // a dead ball ends any pass in flight
  // A restart is a clean break: the restart team substantively holds
  // the ball from here, and any shot struck before the stoppage is
  // history — it may not classify the next goal.
  state.lastPossTeam = team;
  state.lastShot = null;
  // The ball is dead: take it off the carrier's feet (a dribble-out
  // now reaches here with an owner) and place it on the spot for the
  // whole pause, not just at the moment play resumes.
  state.ball.owner = null;
  state.ball.x = x;
  state.ball.y = y;
  state.ball.vx = 0;
  state.ball.vy = 0;
  state.phase = 'kickoff';
  state.phaseT = 0;
}

function finishRestart(state) {
  const r = state.restart;
  state.restart = null;
  // The ball restarts at the spot — throw-in where it crossed, corner
  // at the corner arc, goal kick inside the goal area.
  state.ball.x = r.x;
  state.ball.y = r.y;
  state.ball.vx = 0;
  state.ball.vy = 0;
  state.ball.owner = null;
  const taker = r.taker && r.taker.team === r.team ? r.taker : null;
  if (taker) {
    setPossession(state, taker);
    if (r.team === 'home') state.controlled = taker;
  }
  state.phase = 'play';
  state.phaseT = 0;
}

function handleOutOfBounds(state, status) {
  const b = state.ball;
  const last = b.lastTouch || 'home';
  const cy = goalCentreY();
  if (status === 'goal-home') {
    // Scorer: the carrier himself if he dribbled it in; a loose-ball
    // deflection or own goal carries no scorer id.
    scoreGoal(state, 'away', b.owner && b.owner.team === 'away' ? b.owner : null);
    return;
  }
  if (status === 'goal-away') {
    scoreGoal(state, 'home', b.owner && b.owner.team === 'home' ? b.owner : null);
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
  // Crossed a goal line outside the mouth. The rule: last touch by the
  // DEFENDING team → corner for the attackers; last touch by the
  // ATTACKING team → goal kick for the defenders. (This was inverted
  // on both sides before the fix.)
  if (status === 'out-left') {
    // The left goal is home's; away attacks it.
    if (last === 'home') {
      startRestart(state, 'corner', 'away', PITCH.x + 8, b.y < cy ? PITCH.y + 8 : PITCH.y + PITCH.h - 8);
    } else {
      startRestart(state, 'goal-kick', 'home', PITCH.x + SIX.depth * 0.6, cy);
    }
    return;
  }
  if (status === 'out-right') {
    // The right goal is away's; home attacks it.
    if (last === 'away') {
      startRestart(state, 'corner', 'home', PITCH.x + PITCH.w - 8, b.y < cy ? PITCH.y + 8 : PITCH.y + PITCH.h - 8);
    } else {
      startRestart(state, 'goal-kick', 'away', PITCH.x + PITCH.w - SIX.depth * 0.6, cy);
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
      if (state.restart) {
        // The restart fires once the taker has reached the spot (he
        // walks there during the pause), with a hard cap so a restart
        // can never stall the match.
        const r = state.restart;
        const arrived = !r.taker
          || Math.hypot(r.taker.x - r.x, r.taker.y - r.y) < 26;
        if (arrived || state.phaseT >= 3.0) finishRestart(state);
      } else {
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
    if (state.kickoffGrace > 0) state.kickoffGrace -= dt;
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
    // A pass is "in flight" for its flight time, not indefinitely:
    // after 1.5s whatever happens next is a new phase of play.
    if (state.pendingPass.t > 1.5) state.pendingPass = null;
  }
  if (state.passFx) {
    state.passFx.t -= dt;
    if (state.passFx.t <= 0) state.passFx = null;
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
    if (state.phase === 'kickoff' && state.restart && p === state.restart.taker) {
      // Restart pause: everyone else is frozen, but the taker walks to
      // the restart spot so the ball is played from the right place.
      const r = state.restart;
      const dx = r.x - p.x;
      const dy = r.y - p.y;
      const d = Math.hypot(dx, dy);
      if (d > 4) {
        move = { x: dx / d, y: dy / d };
        dash = d > 70;
      }
    } else if (!frozen) {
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
        pressing = !!d.wantTackle || !!d.pressing || (state.ball.owner && state.ball.owner.team !== p.team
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
    // The tactic's pressDrain multiplier is real: HIGH PRESS tires a
    // pressing team out faster, COUNTER conserves energy.
    const mods = tacticOf(p.team === 'home' ? state.tactic : AWAY_TACTIC);
    updateStamina(p, dt, {
      dash: dash && moving, pressing, moving,
      pressDrainMul: mods.pressDrain,
      frozen: state.phase === 'goal' || state.phase === 'kickoff',
    });
    // Accelerate toward desired velocity. Pressers get a small burst to
    // close the carrier down; the carrier dribbles a touch slower.
    const top = (p.role === 'GK'
      ? (p.gkDive > 0 ? PLAYER.dashSpeed : PLAYER.gkSpeed) // a dive is a lunge, not a jog
      : dash ? PLAYER.dashSpeed : PLAYER.baseSpeed)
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
    // Substantive possession: holding the ball a beat makes your
    // team the last real holder — the reference point setPossession
    // uses to decide whether the next collection is a genuine win
    // from the opponents or a continuation of your own ball.
    if (b.owner.possessT >= 0.4) state.lastPossTeam = b.owner.team;
    // Dribbler-beats tracking. Closing in on a defender is NOT a
    // beat — it only ARMS the encounter (f.beatClose). (The arm
    // radius is 36px, not the old 24px proximity test: body
    // separation keeps players ~30px apart, so a 24px trigger could
    // almost never fire at all.) The beat counts when the carrier
    // gets PAST the defender ON THE GOAL AXIS: the defender's
    // projection relative to the carrier (relProj, positive while
    // he is still between the carrier and the attacked goal) flips
    // negative while the carrier still has the ball. Judging by the
    // goal axis — not by the carrier's facing or velocity line — is
    // what keeps the count honest: a carrier who turns around or
    // checks back leaves the defender goal-side (relProj grows), so
    // no beat is manufactured; only genuinely carrying the ball past
    // the man flips the sign. If the encounter instead dissolves
    // (the carrier is shepherded wide, loses the ball), no beat is
    // recorded. Credited to the carrier's sequence.
    if (state.phase === 'play') {
      const carrier = b.owner;
      const dir = carrier.team === 'home' ? 1 : -1;
      for (const f of opponentsOf(state, carrier.team)) {
        if (f.role === 'GK' || f.beaten) continue;
        const dx = f.x - carrier.x;
        const dy = f.y - carrier.y;
        const d = Math.hypot(dx, dy);
        const relProj = dx * dir;
        if (f.beatClose && relProj < -8) {
          // Armed, and now carried past on the goal axis while he
          // still has the ball: a genuine beat.
          f.beaten = true;
          f.beatClose = false;
          if (state.buildUp && carrier.team === state.buildUp.team) {
            state.buildUp.beats += 1;
          } else if (state.regain && carrier.team === state.regain.team) {
            state.regain.beats += 1;
          }
        } else if (d < 36 && relProj > -6) {
          // Arm only a defender who is still goal-side (or level):
          // a man already behind the carrier was never engaged.
          f.beatClose = true;
        } else if (d > 64) {
          f.beatClose = false;
        }
      }
    }
    placeOwnedBall(b, b.owner);
  } else {
    updateBall(b, effDt);
    b.free += effDt;
    // A loose ball ends every dribble encounter in progress.
    for (const p of players) p.beatClose = false;
    // A pass that runs out of legs and stops dead before reaching
    // anyone has failed — whoever walks onto it is recovering a loose
    // ball, not completing the pass.
    if (state.pendingPass && ballSpeed(b) === 0) state.pendingPass = null;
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
          // Any player can block a fast ball — EXCEPT the intended
          // receiver, who is trying to control it, not deflect it.
          // (Excluding the whole passing team here was tried and
          // rejected: the block rule doubles as the game's "ball slows
          // near bodies" friction, and removing it for one team turned
          // midfield into pinball — constant turnovers, no attacks.)
          const isReceiver = state.pendingPass && state.pendingPass.to === p;
          if (!isReceiver && d < 15 && d < blockD) { blockD = d; blocker = p; }
        }
      }
      if (trapper && state.pendingPass && trapper.team === state.pendingPass.team) {
        // Contested reception: a marker right on the receiver steps in
        // front and takes the pass himself. Tight marking is the
        // defence's real reward — passes into a marked man are risky.
        let foe = null;
        let fd = Infinity;
        for (const f of opponentsOf(state, trapper.team)) {
          if (f.role === 'GK') continue;
          const d = Math.hypot(f.x - trapper.x, f.y - trapper.y);
          if (d < fd) { fd = d; foe = f; }
        }
        if (foe && fd < 40 && Math.hypot(foe.x - b.x, foe.y - b.y) < 55
          && state.rng.chance(0.18)) {
          trapper = foe;
        }
      }
      if (trapper) {
        // First-touch quality: a receiver meeting a FIRM pass can take
        // a heavy touch — the ball squirts off his boot and drops
        // loose nearby, a genuine contest for the second ball. Softer
        // passes and loose balls are always controlled cleanly. (The
        // squirted ball is slow, so the next trap is clean: one heavy
        // touch per pass, no pinball.)
        const heavyChance = state.pendingPass && trapper.team === state.pendingPass.team && speed > 200
          ? Math.min(0.34, ((speed - 200) / 115) * 0.30) * accuracyFactor(trapper)
          : 0;
        if (heavyChance > 0 && state.rng.chance(heavyChance)) {
          const a = Math.atan2(b.vy, b.vx) + state.rng.jitter(0.55);
          const s2 = speed * 0.38;
          b.vx = Math.cos(a) * s2;
          b.vy = Math.sin(a) * s2;
          b.lastTouch = trapper.team;
        } else {
          setPossession(state, trapper);
        }
      } else if (saver && (!blocker || saveD <= blockD)) {
        // GK save: parry it wide — but not every parry clears the
        // danger completely. A strong parry still leaves the area;
        // a softer one drops into the box, where the follow-up is a
        // genuine contest. The keeper's positioning and reactions
        // are unchanged; only the rebound is less sterile.
        const away = saver.team === 'home' ? 1 : -1;
        const ang = (away > 0 ? 0 : Math.PI) + (b.y > goalCentreY() ? 0.9 : -0.9);
        kick(b, ang, Math.max(300, speed * 0.55));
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
        // A pass cut out by a defender's block has FAILED, even if a
        // teammate later recovers the loose ball.
        if (state.pendingPass && blocker.team !== state.pendingPass.team) {
          state.pendingPass = null;
        }
      }
    }
  }

  // Out of bounds / goals — in open play, whether the ball is loose
  // or being dribbled: a carrier who runs the ball over the line has
  // put it out just the same. (The one exception is a keeper who has
  // just collected the ball on his own line — that is a save, not a
  // dribble, and his feet may be over the line as he gathers it.)
  if (state.phase === 'play' && !(b.owner && b.owner.role === 'GK')) {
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
