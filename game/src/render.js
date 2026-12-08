// FINAL WHISTLE — rendering.
// One job: draw everything on the canvas. Reads state, writes pixels.
// No game logic here. Font stack is generic system fonts only.

import { BALL, BOX, CENTRE_R, COLOURS, CORNER_R, GOAL, MATCH_SECONDS, PITCH, PLAYER, SIX, VIEW } from './config.js';
import { allPlayers, speedFactor } from './players.js';
import { passLaneTargets } from './ai.js';
import { goalCentreY } from './config.js';
import { passAccuracy, possessionPct } from './match.js';
import { TACTIC_ORDER, tacticOf } from './tactics.js';

const FONT = 'Arial, Helvetica, sans-serif';

function fmtClock(seconds) {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// Deterministic crowd dots (fixed seed, computed once at load).
const CROWD = (() => {
  let a = 1234567;
  const next = () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const dots = [];
  for (let i = 0; i < 900; i++) {
    dots.push({ x: next() * VIEW.W, y: next() * VIEW.H, c: next() });
  }
  return dots;
})();

function drawStands(ctx, cheerT = -1) {
  ctx.fillStyle = COLOURS.bg;
  ctx.fillRect(0, 0, VIEW.W, VIEW.H);
  // Stand tiers: faint horizontal bands with darker separator lines,
  // so the surround reads as raked seating rather than flat darkness.
  // The pitch is drawn over the middle afterwards.
  for (let y = 0; y < VIEW.H; y += 44) {
    ctx.fillStyle = 'rgba(255,255,255,0.022)';
    ctx.fillRect(0, y, VIEW.W, 21);
    ctx.fillStyle = 'rgba(0,0,0,0.20)';
    ctx.fillRect(0, y + 21, VIEW.W, 2);
  }
  // Crowd: faint dots everywhere outside the pitch. While a goal is
  // being celebrated the crowd bounces — dots grow and brighten in a
  // deterministic wave (driven by the celebration timer, no clocks).
  for (const d of CROWD) {
    if (d.x > PITCH.x - 8 && d.x < PITCH.x + PITCH.w + 8
      && d.y > PITCH.y - 8 && d.y < PITCH.y + PITCH.h + 8) continue;
    let size = 2;
    let bright = 1;
    if (cheerT >= 0) {
      const wave = Math.sin(cheerT * 16 + d.c * 41) > 0.1;
      size = wave ? 3.4 : 2.2;
      bright = wave ? 2.1 : 1.3;
    }
    // Mostly neutrals, with a sprinkling of the two team colours.
    if (d.c < 0.42) ctx.fillStyle = `rgba(233,204,134,${0.16 * bright})`;
    else if (d.c < 0.74) ctx.fillStyle = `rgba(180,210,230,${0.13 * bright})`;
    else if (d.c < 0.87) ctx.fillStyle = `rgba(56,199,228,${0.15 * bright})`;
    else ctx.fillStyle = `rgba(243,138,82,${0.15 * bright})`;
    ctx.fillRect(d.x, d.y, size, size);
  }
  drawAdBoards(ctx);
  // Floodlight glow in the corners.
  const glow = (x, y) => {
    const g = ctx.createRadialGradient(x, y, 4, x, y, 260);
    g.addColorStop(0, 'rgba(240,244,255,0.14)');
    g.addColorStop(1, 'rgba(240,244,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - 260, y - 260, 520, 520);
  };
  glow(60, 60);
  glow(VIEW.W - 60, 60);
  glow(60, VIEW.H - 60);
  glow(VIEW.W - 60, VIEW.H - 60);
}

// LED-style ad boards along the top and bottom edges of the pitch —
// part of the broadcast look. Static decoration; no game meaning.
function drawAdBoards(ctx) {
  const x0 = PITCH.x - 16;
  const x1 = PITCH.x + PITCH.w + 16;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = `bold 9px ${FONT}`;
  for (const y of [PITCH.y - 18, PITCH.y + PITCH.h + 5]) {
    ctx.fillStyle = '#0B1521';
    ctx.fillRect(x0, y, x1 - x0, 13);
    ctx.strokeStyle = 'rgba(233,204,134,0.45)';
    ctx.lineWidth = 1;
    ctx.strokeRect(x0, y, x1 - x0, 13);
    ctx.fillStyle = 'rgba(233,204,134,0.78)';
    for (let tx = x0 + 14; tx < x1 - 90; tx += 172) {
      ctx.fillText('FINAL WHISTLE', tx, y + 7);
    }
    ctx.fillStyle = 'rgba(56,199,228,0.65)';
    for (let tx = x0 + 100; tx < x1 - 40; tx += 172) {
      ctx.fillText('5 v 5', tx, y + 7);
    }
  }
}

// Deterministic grass speckle inside the pitch (same fixed-seed trick
// as the crowd), so the turf has a faint texture instead of flat bands.
const GRASS = (() => {
  let a = 987654321;
  const next = () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const dots = [];
  for (let i = 0; i < 700; i++) {
    dots.push({
      x: PITCH.x + next() * PITCH.w,
      y: PITCH.y + next() * PITCH.h,
      c: next(),
    });
  }
  return dots;
})();

function drawPitch(ctx) {
  const { x, y, w, h } = PITCH;
  // Mowing stripes.
  const bands = 10;
  for (let i = 0; i < bands; i++) {
    ctx.fillStyle = i % 2 === 0 ? COLOURS.pitchA : COLOURS.pitchB;
    ctx.fillRect(x + (w / bands) * i, y, w / bands + 1, h);
  }
  // Turf speckle.
  for (const d of GRASS) {
    ctx.fillStyle = d.c < 0.5 ? 'rgba(0,0,0,0.05)' : 'rgba(255,255,255,0.035)';
    ctx.fillRect(d.x, d.y, 2, 2);
  }
  ctx.strokeStyle = COLOURS.line;
  ctx.lineWidth = 2.5;
  ctx.strokeRect(x, y, w, h);
  // Halfway line + centre circle + spot.
  ctx.beginPath();
  ctx.moveTo(x + w / 2, y);
  ctx.lineTo(x + w / 2, y + h);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x + w / 2, y + h / 2, CENTRE_R, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = COLOURS.line;
  ctx.beginPath();
  ctx.arc(x + w / 2, y + h / 2, 4, 0, Math.PI * 2);
  ctx.fill();
  const cy = y + h / 2;
  // Penalty boxes, goal areas, spots, corner arcs — both ends.
  for (const side of [0, 1]) {
    const gx = side === 0 ? x : x + w;
    const dir = side === 0 ? 1 : -1;
    ctx.strokeRect(
      side === 0 ? x : x + w - BOX.depth, cy - BOX.half, BOX.depth, BOX.half * 2,
    );
    ctx.strokeRect(
      side === 0 ? x : x + w - SIX.depth, cy - SIX.half, SIX.depth, SIX.half * 2,
    );
    ctx.beginPath();
    ctx.arc(gx + dir * (BOX.depth - 34), cy, 4, 0, Math.PI * 2);
    ctx.fill();
    // Corner arcs.
    for (const cy2 of [y, y + h]) {
      ctx.beginPath();
      ctx.arc(side === 0 ? x : x + w, cy2, CORNER_R, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
}

function drawGoals(ctx, state) {
  const cy = goalCentreY();
  for (const side of [0, 1]) {
    const gx = side === 0 ? PITCH.x : PITCH.x + PITCH.w;
    const dir = side === 0 ? -1 : 1;
    // Net bulge + ripple: while a goal celebration runs, the net of
    // the goal that was scored in swells outward and shivers — the
    // horizontal strands bow with a travelling wave — then settles.
    let bulge = 0;
    let ripple = 0;
    if (state && state.phase === 'goal' && state.goalInfo) {
      const scoredRight = state.goalInfo.team === 'home';
      if ((side === 1) === scoredRight) {
        bulge = Math.sin(Math.min(1, state.phaseT / 0.5) * Math.PI) * 11;
        ripple = Math.sin(state.phaseT * 17) * 2.2 * Math.max(0, 1 - state.phaseT / 1.6);
      }
    }
    const nx = gx + dir * (GOAL.depth + bulge);
    // Net.
    ctx.fillStyle = bulge > 0 ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.10)';
    ctx.fillRect(Math.min(gx, nx), cy - GOAL.half, GOAL.depth + bulge, GOAL.half * 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 1;
    for (let i = 1; i < 4; i++) {
      const yy = cy - GOAL.half + (GOAL.half * 2 * i) / 4;
      ctx.beginPath();
      ctx.moveTo(gx, yy);
      ctx.lineTo((gx + nx) / 2, yy + ripple * (i % 2 === 0 ? 1 : -1));
      ctx.lineTo(nx, yy);
      ctx.stroke();
    }
    for (let i = 1; i < 3; i++) {
      const xx = gx + dir * (GOAL.depth * i) / 3;
      ctx.beginPath();
      ctx.moveTo(xx, cy - GOAL.half);
      ctx.lineTo(xx, cy + GOAL.half);
      ctx.stroke();
    }
    // Frame.
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(gx, cy - GOAL.half);
    ctx.lineTo(nx, cy - GOAL.half);
    ctx.lineTo(nx, cy + GOAL.half);
    ctx.lineTo(gx, cy + GOAL.half);
    ctx.stroke();
    // Posts.
    ctx.fillStyle = '#FFFFFF';
    for (const py of [cy - GOAL.half, cy + GOAL.half]) {
      ctx.beginPath();
      ctx.arc(gx, py, GOAL.postR, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawPlayer(ctx, p, isControlled, others = [], t = 0) {
  const r = PLAYER.r;
  // Shadow.
  ctx.fillStyle = COLOURS.shadow;
  ctx.beginPath();
  ctx.ellipse(p.x + 3, p.y + r * 0.75, r * 0.95, r * 0.45, 0, 0, Math.PI * 2);
  ctx.fill();
  // Selection ring.
  if (isControlled) {
    // Soft pulsing outer glow so the controlled player reads at a
    // glance even in a crowd.
    ctx.strokeStyle = 'rgba(233,204,134,0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r + 11 + Math.sin(t * 4) * 1.6, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = COLOURS.accent;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r + 6, 0, Math.PI * 2);
    ctx.stroke();
    // Small marker above the controlled player.
    ctx.fillStyle = COLOURS.accent;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y - r - 14);
    ctx.lineTo(p.x - 6, p.y - r - 24);
    ctx.lineTo(p.x + 6, p.y - r - 24);
    ctx.closePath();
    ctx.fill();
  }
  // Body.
  const body = p.team === 'home' ? COLOURS.home : COLOURS.away;
  const dark = p.team === 'home' ? COLOURS.homeDark : COLOURS.awayDark;
  const g = ctx.createRadialGradient(p.x - 5, p.y - 6, 2, p.x, p.y, r + 2);
  g.addColorStop(0, '#FFFFFF');
  g.addColorStop(0.25, body);
  g.addColorStop(1, dark);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.45)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  // Shirt number.
  ctx.fillStyle = '#FFFFFF';
  ctx.strokeStyle = 'rgba(0,0,0,0.55)';
  ctx.lineWidth = 3;
  ctx.font = `bold 14px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.strokeText(String(p.num), p.x, p.y + 0.5);
  ctx.fillText(String(p.num), p.x, p.y + 0.5);
  // Stamina: full bar under the controlled player, slim bar for anyone low.
  const showBar = isControlled || p.stamina < PLAYER.lowStamina;
  if (showBar) {
    const w = isControlled ? 40 : 30;
    const frac = p.stamina / PLAYER.staminaMax;
    const bx = p.x - w / 2;
    let by = p.y + r + (isControlled ? 7 : 5);
    // If another player is crowding the space below, flip the bar
    // above the player instead of painting it across a shirt.
    const blockedBelow = others.some((q) => q !== p
      && Math.abs(q.x - p.x) < 32 && q.y - p.y > 4 && q.y - p.y < 46);
    if (blockedBelow) by = p.y - r - (isControlled ? 12 : 10);
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(bx - 1, by - 1, w + 2, 6);
    ctx.fillStyle = frac > 0.5 ? COLOURS.ok : frac > 0.25 ? COLOURS.accent : COLOURS.danger;
    ctx.fillRect(bx, by, w * frac, 4);
  }
}

// Recent ball positions for the shot/pass trail (rendering only; the
// frozen screenshot mode never moves the ball, so no trail builds up).
const ballTrail = [];

function drawBall(ctx, b) {
  const last = ballTrail[ballTrail.length - 1];
  if (!last || Math.hypot(b.x - last.x, b.y - last.y) > 3) {
    ballTrail.push({ x: b.x, y: b.y });
    if (ballTrail.length > 18) ballTrail.shift();
  }
  // Trail: only while the ball is loose and travelling fast (a shot or
  // a driven pass) — a fading comet behind the ball, longer and
  // brighter the harder the ball was struck.
  const speed = Math.hypot(b.vx, b.vy);
  if (!b.owner && speed > 260) {
    const heat = Math.min(1, (speed - 260) / 500);
    for (let i = 0; i < ballTrail.length - 1; i++) {
      const t = ballTrail[i];
      const f = (i + 1) / ballTrail.length;
      ctx.fillStyle = `rgba(245,242,232,${(0.20 + 0.13 * heat) * f})`;
      ctx.beginPath();
      ctx.arc(t.x, t.y, BALL.r * (0.35 + 0.55 * f), 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (b.owner) {
    ballTrail.length = 0;
  }
  ctx.fillStyle = COLOURS.shadow;
  ctx.beginPath();
  ctx.ellipse(b.x + 3, b.y + 5, BALL.r, BALL.r * 0.5, 0, 0, Math.PI * 2);
  ctx.fill();
  // The ball is drawn after every player, and gets a light halo plus
  // a firm dark outline, so it can never be swallowed by a crowd of
  // shirts — in a goalmouth scramble the ball is the one thing the
  // eye must keep.
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(b.x, b.y, BALL.r + 2, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = COLOURS.ball;
  ctx.beginPath();
  ctx.arc(b.x, b.y, BALL.r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.65)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = '#222222';
  ctx.beginPath();
  ctx.arc(b.x, b.y, 2.5, 0, Math.PI * 2);
  ctx.fill();
}

// BALANCED pass lanes: while the home carrier has the ball, the
// game's own best passing options (the same ranking applyPass uses)
// are drawn as faint dotted lanes, so the shape of the attack reads
// at a glance. Only in BALANCED — the other tactics have their own
// visual language (press rings, counter arrows). Drawn before the
// players, behind the shirt numbers.
function drawPassLanes(ctx, state) {
  if (state.tactic !== 'BALANCED') return;
  if (state.phase !== 'play') return;
  const carrier = state.ball.owner;
  if (!carrier || carrier.team !== 'home') return;
  const targets = passLaneTargets(state, carrier, 3);
  // Round-4: at 0.30 alpha / 1.5px the lanes were too faint to read
  // in a still frame — raised to 0.55 / 2px, still clearly a guide
  // rather than scenery.
  ctx.strokeStyle = 'rgba(233,204,134,0.55)';
  ctx.lineWidth = 2;
  ctx.setLineDash([3, 8]);
  for (const t of targets) {
    ctx.beginPath();
    ctx.moveTo(carrier.x, carrier.y);
    ctx.lineTo(t.x, t.y);
    ctx.stroke();
  }
  ctx.setLineDash([]);
}

// Press rings: a translucent ring at the feet of every player the AI
// has actually sent to press (p.pressing is set from the real press
// decisions in match.js — in HIGH PRESS that is the nearest man plus
// support; in other tactics it is whoever is engaging). Team colour,
// so a high press reads as a wave of rings closing on the carrier.
function drawPressRings(ctx, state, t) {
  if (state.phase !== 'play' && state.phase !== 'kickoff') return;
  for (const p of allPlayers(state)) {
    if (!p.pressing) continue;
    const col = p.team === 'home' ? '56,199,228' : '243,138,82';
    const pulse = 1 + Math.sin(t * 5 + p.x * 0.05) * 0.06;
    // Round-4: a soft filled disc under a stronger ring, so a press
    // reads unmistakably even in a single screenshot frame.
    ctx.fillStyle = `rgba(${col},0.13)`;
    ctx.beginPath();
    ctx.ellipse(p.x, p.y + PLAYER.r * 0.55, (PLAYER.r + 8) * pulse, (PLAYER.r + 8) * 0.45 * pulse, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = `rgba(${col},0.65)`;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.ellipse(p.x, p.y + PLAYER.r * 0.55, (PLAYER.r + 7) * pulse, (PLAYER.r + 7) * 0.45 * pulse, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = `rgba(${col},0.30)`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(p.x, p.y + PLAYER.r * 0.55, (PLAYER.r + 13) * pulse, (PLAYER.r + 13) * 0.45 * pulse, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
}

// Counter-attack arrows: the COUNTER tactic's visual signature. In
// the moments right after the home team wins the ball (state.justWon,
// set by the real possession change), teammates who are genuinely
// sprinting forward — actual velocity toward the attacked goal —
// get a chevron ahead of them. COUNTER only: the other tactics have
// their own language (BALANCED lanes, press rings), and the away
// team always plays BALANCED.
function drawCounterArrows(ctx, state) {
  if (state.phase !== 'play' || state.justWon <= 0 || !state.justWonTeam) return;
  if (state.justWonTeam !== 'home' || state.tactic !== 'COUNTER') return;
  const team = state.justWonTeam;
  const dir = team === 'home' ? 1 : -1;
  const col = team === 'home' ? '56,199,228' : '243,138,82';
  const alpha = Math.min(1, state.justWon / 1.4) * 0.9;
  ctx.fillStyle = `rgba(${col},${alpha})`;
  for (const p of allPlayers(state)) {
    if (p.team !== team || p.role === 'GK') continue;
    if (state.ball.owner === p) continue;
    if (p.vx * dir < 70) continue; // only real forward runs
    // Round-4: a longer, larger chevron — the break should read at a
    // glance, in motion and in a still frame alike.
    const ax = p.x + dir * (PLAYER.r + 24);
    const ay = p.y;
    ctx.beginPath();
    ctx.moveTo(ax + dir * 14, ay);
    ctx.lineTo(ax - dir * 8, ay - 12);
    ctx.lineTo(ax - dir * 2, ay);
    ctx.lineTo(ax - dir * 8, ay + 12);
    ctx.closePath();
    ctx.fill();
  }
}

// Pass in flight, part 1: the dashed path. Drawn BEFORE the players
// so the line passes behind shirt numbers instead of across them.
function drawPassPath(ctx, state) {
  const b = state.ball;
  if (state.pendingPass && !b.owner) {
    const t = state.pendingPass.to;
    ctx.strokeStyle = 'rgba(233,204,134,0.85)';
    ctx.lineWidth = 2.5;
    ctx.setLineDash([8, 7]);
    ctx.beginPath();
    ctx.moveTo(b.x, b.y);
    ctx.lineTo(t.x, t.y);
    ctx.stroke();
    ctx.setLineDash([]);
  }
}

function drawGuides(ctx, state, ui) {
  const p = state.controlled;
  const b = state.ball;
  // Pass in flight, part 2: the receiver marker — an open ring AROUND
  // the receiver, never a dot over the shirt number.
  if (state.pendingPass && !b.owner) {
    const t = state.pendingPass.to;
    ctx.strokeStyle = COLOURS.accent;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(t.x, t.y, PLAYER.r + 5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(233,204,134,0.45)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(t.x, t.y, PLAYER.r + 10, 0, Math.PI * 2);
    ctx.stroke();
  }
  // Shoot guide: while the mouse is held and we have the ball, show the
  // aim arrow and a power bar.
  if (ui.shootHold > 0 && b.owner === p && state.phase === 'play') {
    const ang = Math.atan2(ui.mouseY - p.y, ui.mouseX - p.x);
    const len = 50 + ui.shootHold * 130;
    const ex = p.x + Math.cos(ang) * len;
    const ey = p.y + Math.sin(ang) * len;
    ctx.strokeStyle = 'rgba(233,204,134,0.95)';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(p.x + Math.cos(ang) * 22, p.y + Math.sin(ang) * 22);
    ctx.lineTo(ex, ey);
    ctx.stroke();
    // Arrowhead.
    ctx.fillStyle = COLOURS.accent;
    ctx.beginPath();
    ctx.moveTo(ex + Math.cos(ang) * 12, ey + Math.sin(ang) * 12);
    ctx.lineTo(ex + Math.cos(ang + 2.6) * 12, ey + Math.sin(ang + 2.6) * 12);
    ctx.lineTo(ex + Math.cos(ang - 2.6) * 12, ey + Math.sin(ang - 2.6) * 12);
    ctx.closePath();
    ctx.fill();
    // Power bar above the player.
    const bw = 54;
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(p.x - bw / 2 - 1, p.y - 34, bw + 2, 9);
    ctx.fillStyle = ui.shootHold > 0.75 ? COLOURS.danger : COLOURS.accent;
    ctx.fillRect(p.x - bw / 2, p.y - 33, bw * ui.shootHold, 7);
  }
}

function drawHUD(ctx, state, ui) {
  // Scoreboard, top centre.
  const bw = 340;
  const bx = (VIEW.W - bw) / 2;
  ctx.fillStyle = COLOURS.hudBg;
  roundRect(ctx, bx, 10, bw, 62, 10);
  ctx.fill();
  ctx.strokeStyle = COLOURS.hudLine;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  // Team colour chips flanking the score, broadcast-bug style.
  ctx.fillStyle = COLOURS.home;
  ctx.fillRect(bx + 26, 24, 10, 16);
  ctx.fillStyle = COLOURS.away;
  ctx.fillRect(bx + bw - 36, 24, 10, 16);
  ctx.font = `bold 28px ${FONT}`;
  ctx.fillStyle = '#FFFFFF';
  const score = `${state.score.home}  :  ${state.score.away}`;
  ctx.fillText(score, VIEW.W / 2, 32);
  ctx.font = `bold 15px ${FONT}`;
  ctx.fillStyle = COLOURS.home;
  ctx.textAlign = 'right';
  ctx.fillText('YOU', bx + 78, 32);
  ctx.fillStyle = COLOURS.away;
  ctx.textAlign = 'left';
  ctx.fillText('CPU', bx + bw - 78, 32);
  // Gold hairline between the score row and the clock.
  ctx.fillStyle = 'rgba(233,204,134,0.5)';
  ctx.fillRect(bx + 100, 44, bw - 200, 1.5);
  // Clock under the score, with a small red tint in the final 30s.
  ctx.font = `bold 20px ${FONT}`;
  ctx.fillStyle = state.timeLeft <= 30 && state.phase === 'play' ? '#FF9A7A' : '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.fillText(fmtClock(state.timeLeft), VIEW.W / 2, 58);
  // Tactic badge, top left — opaque panel with a gold edge strip and
  // the tactic's key number, so the active tactic reads instantly.
  const t = tacticOf(state.tactic);
  ctx.fillStyle = COLOURS.hudBg;
  roundRect(ctx, 14, 10, 218, 62, 10);
  ctx.fill();
  ctx.strokeStyle = COLOURS.hudLine;
  ctx.stroke();
  ctx.fillStyle = COLOURS.accent;
  ctx.fillRect(14, 16, 5, 50);
  ctx.textAlign = 'left';
  ctx.font = `bold 17px ${FONT}`;
  ctx.fillStyle = COLOURS.accent;
  const keyNum = TACTIC_ORDER.indexOf(state.tactic) + 1;
  ctx.fillText(`${keyNum} · ${t.label}`, 30, 30);
  ctx.font = `15px ${FONT}`;
  ctx.fillStyle = '#D7E4EA';
  ctx.fillText(t.blurb, 28, 54);
  // Keys hint, top right.
  ctx.fillStyle = COLOURS.hudBg;
  roundRect(ctx, VIEW.W - 232, 10, 218, 62, 10);
  ctx.fill();
  ctx.strokeStyle = COLOURS.hudLine;
  ctx.stroke();
  ctx.textAlign = 'left';
  ctx.font = `15px ${FONT}`;
  ctx.fillStyle = '#D7E4EA';
  ctx.fillText('1/2/3  Tactics', VIEW.W - 218, 30);
  ctx.fillText(`Esc  Pause    M  ${ui.muted ? 'Unmute' : 'Mute'}`, VIEW.W - 218, 54);
  // Bottom hint line.
  ctx.font = `15px ${FONT}`;
  ctx.fillStyle = 'rgba(215,228,234,0.85)';
  ctx.textAlign = 'center';
  ctx.fillText(
    'WASD move  ·  Shift dash  ·  Space pass  ·  Hold mouse to shoot  ·  E tackle  ·  Q switch player',
    VIEW.W / 2, VIEW.H - 14,
  );
}

function drawPassFx(ctx, state) {
  const fx = state.passFx;
  if (!fx) return;
  const life = 0.55;
  const f = 1 - Math.max(0, fx.t) / life; // 0 → 1 over the effect
  ctx.strokeStyle = `rgba(123,211,137,${0.85 * (1 - f)})`;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(fx.x, fx.y, 10 + f * 26, 0, Math.PI * 2);
  ctx.stroke();
}

// Brief centre-top notification when the tactic changes (ui.toast is
// {text, alpha} managed by main.js; absent in screenshot mode).
function drawToast(ctx, ui) {
  const toast = ui.toast;
  if (!toast) return;
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, toast.alpha));
  const text = toast.text;
  ctx.font = `bold 17px ${FONT}`;
  const w = ctx.measureText(text).width + 44;
  const x = (VIEW.W - w) / 2;
  ctx.fillStyle = COLOURS.hudBg;
  roundRect(ctx, x, 84, w, 36, 18);
  ctx.fill();
  ctx.strokeStyle = COLOURS.hudLine;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = COLOURS.accent;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, VIEW.W / 2, 103);
  ctx.restore();
}

// Confetti for the goal celebration: deterministic particles (fixed
// seed, positions a function of the celebration timer — no clocks, so
// screenshot mode shows the same frame every time).
const CONFETTI = (() => {
  let a = 424242;
  const next = () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const palette = ['#E9CC86', '#38C7E4', '#F38A52', '#FFFFFF'];
  const parts = [];
  for (let i = 0; i < 130; i++) {
    parts.push({
      x: next() * VIEW.W,
      y: next() * VIEW.H,
      fall: 130 + next() * 190,
      sway: 6 + next() * 14,
      ph: next() * Math.PI * 2,
      s: 3 + next() * 3.5,
      c: palette[i % palette.length],
    });
  }
  return parts;
})();

function drawConfetti(ctx, state) {
  const t = state.phaseT;
  for (const p of CONFETTI) {
    const yy = ((p.y + t * p.fall) % (VIEW.H + 24)) - 12;
    const xx = p.x + Math.sin(t * 2.4 + p.ph) * p.sway;
    ctx.fillStyle = p.c;
    ctx.globalAlpha = 0.85;
    ctx.fillRect(xx, yy, p.s, p.s * 0.62);
  }
  ctx.globalAlpha = 1;
}

function drawGoalBanner(ctx, state) {
  const info = state.goalInfo;
  if (!info) return;
  const a = Math.min(1, state.phaseT * 3);
  ctx.save();
  ctx.globalAlpha = a;
  // Nearly opaque band: the pitch and players behind the letters must
  // not show through the letter counters.
  ctx.fillStyle = 'rgba(13,24,36,0.88)';
  ctx.fillRect(0, 210, VIEW.W, 190);
  ctx.fillStyle = 'rgba(233,204,134,0.75)';
  ctx.fillRect(0, 210, VIEW.W, 3);
  ctx.fillRect(0, 397, VIEW.W, 3);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  // The word pops in over the first quarter second, then settles.
  const pop = 0.84 + 0.16 * Math.min(1, state.phaseT * 4);
  ctx.font = `bold ${Math.round(92 * pop)}px ${FONT}`;
  ctx.fillStyle = info.team === 'home' ? COLOURS.home : COLOURS.away;
  ctx.strokeStyle = 'rgba(0,0,0,0.6)';
  ctx.lineWidth = 8;
  ctx.strokeText('GOAL!', VIEW.W / 2, 272);
  ctx.fillText('GOAL!', VIEW.W / 2, 272);
  ctx.font = `bold 34px ${FONT}`;
  ctx.fillStyle = COLOURS.accent;
  ctx.fillText(info.classification, VIEW.W / 2, 348);
  ctx.restore();
}

// ---------- overlays ----------

export function buttonRects(screen) {
  if (screen === 'title') {
    return [
      { id: 'play', x: VIEW.W / 2 - 130, y: 452, w: 260, h: 58, label: 'PLAY' },
      { id: 'howto', x: VIEW.W / 2 - 130, y: 524, w: 260, h: 58, label: 'HOW TO PLAY' },
    ];
  }
  if (screen === 'howto') {
    return [
      { id: 'close', x: VIEW.W / 2 - 130, y: 596, w: 260, h: 52, label: 'GOT IT' },
    ];
  }
  if (screen === 'pause') {
    return [
      { id: 'resume', x: VIEW.W / 2 - 130, y: 380, w: 260, h: 54, label: 'RESUME' },
      { id: 'howto', x: VIEW.W / 2 - 130, y: 446, w: 260, h: 54, label: 'HOW TO PLAY' },
      { id: 'title', x: VIEW.W / 2 - 130, y: 512, w: 260, h: 54, label: 'QUIT TO TITLE' },
    ];
  }
  if (screen === 'fulltime') {
    return [
      { id: 'rematch', x: VIEW.W / 2 - 270, y: 596, w: 250, h: 56, label: 'REMATCH' },
      { id: 'title', x: VIEW.W / 2 + 20, y: 596, w: 250, h: 56, label: 'TITLE' },
    ];
  }
  return [];
}

function drawButton(ctx, b, primary) {
  ctx.fillStyle = primary ? COLOURS.accent : 'rgba(16,29,43,0.9)';
  roundRect(ctx, b.x, b.y, b.w, b.h, 10);
  ctx.fill();
  ctx.strokeStyle = primary ? COLOURS.accent : 'rgba(233,204,134,0.6)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.font = `bold 21px ${FONT}`;
  ctx.fillStyle = primary ? '#101D2B' : '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(b.label, b.x + b.w / 2, b.y + b.h / 2 + 1);
}

function drawTitle(ctx, state) {
  ctx.fillStyle = 'rgba(16,29,43,0.72)';
  ctx.fillRect(0, 0, VIEW.W, VIEW.H);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  // Crest: a ball emblem on a gold rule, above the wordmark.
  const ey = 106;
  ctx.strokeStyle = 'rgba(233,204,134,0.8)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(VIEW.W / 2 - 196, ey);
  ctx.lineTo(VIEW.W / 2 - 40, ey);
  ctx.moveTo(VIEW.W / 2 + 40, ey);
  ctx.lineTo(VIEW.W / 2 + 196, ey);
  ctx.stroke();
  ctx.fillStyle = COLOURS.ball;
  ctx.beginPath();
  ctx.arc(VIEW.W / 2, ey, 24, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = COLOURS.accent;
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.fillStyle = '#101D2B';
  ctx.beginPath();
  for (let i = 0; i < 5; i++) {
    const a = -Math.PI / 2 + (i * Math.PI * 2) / 5;
    const px = VIEW.W / 2 + Math.cos(a) * 9.5;
    const py = ey + Math.sin(a) * 9.5;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(16,29,43,0.65)';
  ctx.lineWidth = 1.5;
  for (let i = 0; i < 5; i++) {
    const a = -Math.PI / 2 + (i * Math.PI * 2) / 5;
    ctx.beginPath();
    ctx.moveTo(VIEW.W / 2 + Math.cos(a) * 9.5, ey + Math.sin(a) * 9.5);
    ctx.lineTo(VIEW.W / 2 + Math.cos(a) * 22, ey + Math.sin(a) * 22);
    ctx.stroke();
  }
  // Wordmark: white-to-gold gradient with a gold underline flourish.
  ctx.font = `bold 92px ${FONT}`;
  try { ctx.letterSpacing = '3px'; } catch { /* older engines: no-op */ }
  const grad = ctx.createLinearGradient(0, 158, 0, 256);
  grad.addColorStop(0, '#FFFFFF');
  grad.addColorStop(1, '#E9CC86');
  ctx.fillStyle = grad;
  ctx.strokeStyle = 'rgba(0,0,0,0.55)';
  ctx.lineWidth = 6;
  ctx.strokeText('FINAL WHISTLE', VIEW.W / 2, 208);
  ctx.fillText('FINAL WHISTLE', VIEW.W / 2, 208);
  try { ctx.letterSpacing = '0px'; } catch { /* no-op */ }
  ctx.fillStyle = COLOURS.accent;
  roundRect(ctx, VIEW.W / 2 - 110, 256, 220, 5, 2.5);
  ctx.fill();
  ctx.font = `bold 26px ${FONT}`;
  ctx.fillStyle = COLOURS.accent;
  ctx.fillText('Five players. Three minutes. One last chance.', VIEW.W / 2, 282);
  ctx.font = `19px ${FONT}`;
  ctx.fillStyle = '#D7E4EA';
  ctx.fillText('Outscore the CPU before the clock runs out. Tactics win matches.', VIEW.W / 2, 330);
  // Tactic chips.
  const chips = TACTIC_ORDER.map((n) => tacticOf(n).label);
  ctx.font = `bold 16px ${FONT}`;
  let cx = VIEW.W / 2 - 190;
  for (const c of chips) {
    const w = ctx.measureText(c).width + 34;
    // Opaque chip: players behind the title backdrop must never show
    // through a label.
    ctx.fillStyle = '#1C3648';
    roundRect(ctx, cx, 372, w, 36, 18);
    ctx.fill();
    ctx.strokeStyle = COLOURS.hudLine;
    ctx.stroke();
    ctx.fillStyle = COLOURS.accent;
    ctx.fillText(c, cx + w / 2, 391);
    cx += w + 14;
  }
  for (const b of buttonRects('title')) drawButton(ctx, b, b.id === 'play');
  ctx.font = `15px ${FONT}`;
  ctx.fillStyle = 'rgba(215,228,234,0.8)';
  ctx.fillText('WASD move  ·  Space pass  ·  Hold mouse to shoot  ·  1/2/3 tactics', VIEW.W / 2, 622);
}

const HOWTO_ROWS = [
  ['WASD / Arrows', 'Move the ringed player'],
  ['Shift', 'Dash (drains stamina)'],
  ['Space', 'Pass to the best open teammate'],
  ['Mouse hold + release', 'Aim and shoot — longer hold, harder shot'],
  ['E', 'Tackle the ball carrier'],
  ['Q', 'Switch player (nearest first, then cycles)'],
  ['1 / 2 / 3', 'BALANCED / HIGH PRESS / COUNTER'],
  ['Esc', 'Pause'],
  ['M', 'Mute / unmute'],
];

function drawHowTo(ctx) {
  ctx.fillStyle = 'rgba(16,29,43,0.82)';
  ctx.fillRect(0, 0, VIEW.W, VIEW.H);
  const px = VIEW.W / 2 - 330;
  ctx.fillStyle = 'rgba(24,44,62,0.98)';
  roundRect(ctx, px, 78, 660, 496, 14);
  ctx.fill();
  ctx.strokeStyle = COLOURS.hudLine;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `bold 36px ${FONT}`;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText('HOW TO PLAY', VIEW.W / 2, 122);
  ctx.font = `17px ${FONT}`;
  ctx.fillStyle = COLOURS.accent;
  ctx.fillText('You are the cyan team. Attack the goal on the right.', VIEW.W / 2, 160);
  ctx.textAlign = 'left';
  let y = 206;
  for (const [key, desc] of HOWTO_ROWS) {
    ctx.font = `bold 17px ${FONT}`;
    ctx.fillStyle = COLOURS.accent;
    ctx.fillText(key, px + 36, y);
    ctx.font = `17px ${FONT}`;
    ctx.fillStyle = '#E8F0F3';
    ctx.fillText(desc, px + 250, y);
    y += 34;
  }
  ctx.font = `16px ${FONT}`;
  ctx.fillStyle = '#D7E4EA';
  ctx.textAlign = 'center';
  ctx.fillText('Stamina matters: dashing and pressing tire players out.', VIEW.W / 2, y + 8);
  ctx.fillText('Win the ball in your own half and score fast for a LIGHTNING COUNTER.', VIEW.W / 2, y + 34);
  for (const b of buttonRects('howto')) drawButton(ctx, b, true);
}

function drawPause(ctx) {
  ctx.fillStyle = 'rgba(16,29,43,0.66)';
  ctx.fillRect(0, 0, VIEW.W, VIEW.H);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `bold 64px ${FONT}`;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText('PAUSED', VIEW.W / 2, 300);
  for (const b of buttonRects('pause')) drawButton(ctx, b, b.id === 'resume');
}

function drawFullTime(ctx, state) {
  ctx.fillStyle = 'rgba(16,29,43,0.78)';
  ctx.fillRect(0, 0, VIEW.W, VIEW.H);
  const px = VIEW.W / 2 - 340;
  ctx.fillStyle = 'rgba(24,44,62,0.98)';
  roundRect(ctx, px, 60, 680, 516, 14);
  ctx.fill();
  ctx.strokeStyle = COLOURS.hudLine;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `bold 44px ${FONT}`;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText('FULL TIME', VIEW.W / 2, 106);
  ctx.font = `bold 52px ${FONT}`;
  ctx.fillStyle = COLOURS.accent;
  ctx.fillText(`${state.score.home}  :  ${state.score.away}`, VIEW.W / 2, 172);
  const result = state.winner === 'home' ? 'YOU WIN'
    : state.winner === 'away' ? 'YOU LOSE' : 'DRAW';
  ctx.font = `bold 30px ${FONT}`;
  ctx.fillStyle = state.winner === 'home' ? COLOURS.ok : state.winner === 'away' ? '#FF9A7A' : COLOURS.accent;
  ctx.fillText(result, VIEW.W / 2, 226);
  const poss = possessionPct(state);
  const accH = passAccuracy(state.stats.home);
  const accA = passAccuracy(state.stats.away);
  // Each row: label, home display, away display, home number, away
  // number (the numbers drive the comparison bar under the row).
  const rows = [
    ['Shots', state.stats.home.shots, state.stats.away.shots, state.stats.home.shots, state.stats.away.shots],
    ['Shots on target', state.stats.home.onTarget, state.stats.away.onTarget, state.stats.home.onTarget, state.stats.away.onTarget],
    ['Possession', `${poss.home}%`, `${poss.away}%`, poss.home, poss.away],
    ['Pass accuracy', `${accH}%`, `${accA}%`, accH, accA],
    ['Tackles won', state.stats.home.tackles, state.stats.away.tackles, state.stats.home.tackles, state.stats.away.tackles],
  ];
  ctx.font = `bold 19px ${FONT}`;
  ctx.fillStyle = COLOURS.accent;
  ctx.textAlign = 'center';
  ctx.fillText('YOU', VIEW.W / 2 - 110, 282);
  ctx.fillText('CPU', VIEW.W / 2 + 110, 282);
  ctx.textAlign = 'left';
  let y = 318;
  for (const [label, h, a, hn, an] of rows) {
    ctx.font = `18px ${FONT}`;
    ctx.fillStyle = '#D7E4EA';
    ctx.fillText(label, px + 48, y);
    ctx.font = `bold 20px ${FONT}`;
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.fillText(String(h), VIEW.W / 2 - 110, y);
    ctx.fillText(String(a), VIEW.W / 2 + 110, y);
    ctx.textAlign = 'left';
    // Comparison bar: the home share in cyan, the rest in orange.
    const total = hn + an;
    const share = total > 0 ? hn / total : 0.5;
    const barX = px + 48;
    const barW = 584;
    const homeW = Math.round(barW * share);
    ctx.fillStyle = COLOURS.home;
    ctx.fillRect(barX, y + 13, Math.max(0, homeW - 2), 5);
    ctx.fillStyle = COLOURS.away;
    ctx.fillRect(barX + homeW + 2, y + 13, barW - homeW - 2, 5);
    y += 38;
  }
  // Goal log: every goal with its classification, as it happened.
  // The log area has room for exactly three text rows inside the
  // panel — in a goal-fest the summary line takes the third row, so
  // the text can never spill past the panel's bottom edge.
  const log = state.goalLog || [];
  if (log.length) {
    ctx.textAlign = 'center';
    let gy = y + 4;
    const shown = log.length > 3 ? log.slice(0, 2) : log;
    for (const g of shown) {
      const mm = `${Math.floor(g.at / 60)}:${String(g.at % 60).padStart(2, '0')}`;
      ctx.font = `15px ${FONT}`;
      ctx.fillStyle = g.team === 'home' ? COLOURS.home : COLOURS.away;
      ctx.fillText(
        `${mm}  ${g.team === 'home' ? 'YOU' : 'CPU'}  ·  ${g.classification}`,
        VIEW.W / 2, gy,
      );
      gy += 22;
    }
    if (log.length > 3) {
      ctx.font = `14px ${FONT}`;
      ctx.fillStyle = 'rgba(215,228,234,0.75)';
      ctx.fillText(`+ ${log.length - 2} more goal${log.length - 2 > 1 ? 's' : ''}`, VIEW.W / 2, gy);
    }
  }
  for (const b of buttonRects('fulltime')) drawButton(ctx, b, b.id === 'rematch');
}

// ---------- main entry ----------

export function draw(ctx, state, ui) {
  drawStands(ctx, state.phase === 'goal' ? state.phaseT : -1);
  drawPitch(ctx);
  drawGoals(ctx, state);
  drawPassPath(ctx, state);
  drawPassLanes(ctx, state);
  drawPressRings(ctx, state, state.elapsed);
  const players = allPlayers(state);
  // Draw away players first, then home, then the ball on top.
  for (const p of players.filter((p) => p.team === 'away')) {
    drawPlayer(ctx, p, false, players, state.elapsed);
  }
  for (const p of players.filter((p) => p.team === 'home')) {
    drawPlayer(ctx, p, p === state.controlled && ui.screen === 'game', players, state.elapsed);
  }
  drawBall(ctx, state.ball);
  drawPassFx(ctx, state);
  drawGuides(ctx, state, ui);
  drawCounterArrows(ctx, state);
  if (state.phase === 'goal') drawConfetti(ctx, state);
  if (ui.screen === 'game' || ui.screen === 'pause') {
    drawHUD(ctx, state, ui);
    drawToast(ctx, ui);
  }
  if (state.phase === 'goal' && ui.screen === 'game') {
    drawGoalBanner(ctx, state);
  }
  if (ui.screen === 'title') drawTitle(ctx, state);
  else if (ui.screen === 'howto') drawHowTo(ctx);
  else if (ui.screen === 'pause') drawPause(ctx);
  else if (ui.screen === 'fulltime') drawFullTime(ctx, state);
}
