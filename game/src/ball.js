// FINAL WHISTLE — ball physics.
// One job: the ball's motion. No players, no rules here — just integrate,
// friction, posts, and the goal-line test used by match.js.

import { BALL, GOAL, PITCH } from './config.js';

export function createBall(x, y) {
  return { x, y, vx: 0, vy: 0, owner: null, free: 0, lastTouch: null };
}

export function ballSpeed(b) {
  return Math.hypot(b.vx, b.vy);
}

// One physics step. dt is real seconds (already slow-mo scaled by caller).
export function updateBall(b, dt) {
  if (b.owner) return; // owned balls are placed by the carrier each tick
  const damp = Math.exp(-BALL.friction * dt);
  b.vx *= damp;
  b.vy *= damp;
  if (ballSpeed(b) < BALL.stopSpeed) {
    b.vx = 0;
    b.vy = 0;
  }
  b.x += b.vx * dt;
  b.y += b.vy * dt;
  bouncePosts(b);
}

// Goal posts are small circles at each mouth corner; the ball bounces off.
function bouncePosts(b) {
  const cy = PITCH.y + PITCH.h / 2;
  for (const gx of [PITCH.x, PITCH.x + PITCH.w]) {
    for (const gy of [cy - GOAL.half, cy + GOAL.half]) {
      const dx = b.x - gx;
      const dy = b.y - gy;
      const d = Math.hypot(dx, dy);
      const min = BALL.r + GOAL.postR;
      if (d > 0.001 && d < min) {
        const nx = dx / d;
        const ny = dy / d;
        const dot = b.vx * nx + b.vy * ny;
        if (dot < 0) {
          b.vx -= 2 * dot * nx;
          b.vy -= 2 * dot * ny;
          b.vx *= 0.82;
          b.vy *= 0.82;
        }
        b.x = gx + nx * min;
        b.y = gy + ny * min;
      }
    }
  }
}

export function kick(b, angle, power) {
  b.vx = Math.cos(angle) * power;
  b.vy = Math.sin(angle) * power;
  b.owner = null;
  b.free = 0;
}

// Place the ball ahead of its carrier while dribbling: a natural gap,
// never glued to the carrier's centre.
export function placeOwnedBall(b, carrier) {
  const gap = BALL.dribbleGap;
  b.x = carrier.x + Math.cos(carrier.facing) * gap;
  b.y = carrier.y + Math.sin(carrier.facing) * gap;
  b.vx = carrier.vx * 0.55;
  b.vy = carrier.vy * 0.55;
}

// Which goal line (if any) has the ball fully crossed, and was it inside
// the mouth? Returns 'goal-home' | 'goal-away' | 'out-left' | 'out-right' |
// 'out-top' | 'out-bottom' | null. 'goal-home' means a goal was scored
// AGAINST home (ball crossed home's line) — i.e. away scores.
export function ballOutStatus(b) {
  const cy = PITCH.y + PITCH.h / 2;
  const inMouth = b.y > cy - GOAL.half && b.y < cy + GOAL.half;
  if (b.x < PITCH.x - BALL.r) {
    return inMouth ? 'goal-home' : 'out-left';
  }
  if (b.x > PITCH.x + PITCH.w + BALL.r) {
    return inMouth ? 'goal-away' : 'out-right';
  }
  if (b.y < PITCH.y - BALL.r) return 'out-top';
  if (b.y > PITCH.y + PITCH.h + BALL.r) return 'out-bottom';
  return null;
}
