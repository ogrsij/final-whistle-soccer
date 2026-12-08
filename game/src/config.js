// FINAL WHISTLE — shared constants.
// One job: every number the rest of the game agrees on lives here.

export const VIEW = { W: 1280, H: 720 };

export const COLOURS = {
  bg: '#101D2B',
  pitchA: '#286B49',
  pitchB: '#2B7350',
  line: '#EAF4EC',
  home: '#38C7E4',
  homeDark: '#1E7FA0',
  away: '#F38A52',
  awayDark: '#B85A24',
  accent: '#E9CC86',
  white: '#FFFFFF',
  ball: '#F5F2E8',
  shadow: 'rgba(0,0,0,0.35)',
  hudBg: 'rgba(16,29,43,0.88)',
  hudLine: 'rgba(233,204,134,0.55)',
  danger: '#E4572E',
  ok: '#7BD389',
};

// Pitch rectangle (canvas coordinates). Goals sit on the left/right edges.
export const PITCH = { x: 70, y: 96, w: 1140, h: 568 };
export const GOAL = {
  half: 56,          // half height of the goal mouth
  depth: 20,         // how far the net sticks out past the goal line
  postR: 5,
};
export const BOX = { depth: 118, half: 150 };   // penalty box
export const SIX = { depth: 48, half: 92 };     // goal area
export const CENTRE_R = 72;
export const CORNER_R = 14;

export const MATCH_SECONDS = 180;

export const PLAYER = {
  r: 15,
  baseSpeed: 168,
  dashSpeed: 252,
  gkSpeed: 168,
  accel: 1400,          // px/s^2 toward desired velocity
  separation: 30,       // min distance between players
  trapR: 18,            // radius to trap a slow ball
  tackleR: 34,
  tackleCd: 1.1,
  passCd: 0.45,
  shootCd: 0.6,
  staminaMax: 100,
  dashDrain: 24,        // per second while dashing
  pressDrain: 9,        // per second while AI pressing
  tackleCost: 12,
  regen: 11,            // per second while not sprinting/pressing
  regenIdle: 18,
  lowStamina: 35,       // below this, speed/accuracy suffer
};

export const BALL = {
  r: 7,
  friction: 1.05,       // exponential damping per second
  stopSpeed: 9,
  dribbleGap: 19,        // ball sits this far ahead of the carrier
  passSpeed: 520,
  passMax: 580,
  shootMin: 380,
  shootMax: 980,
  trapSpeed: 315,        // balls faster than this cannot be trapped
  saveSpeed: 620,        // balls faster than this need a GK dive to stop
};

export const AI = {
  thinkEvery: 0.12,     // seconds between AI decisions
  pressR: 190,           // how close a defender must be to press
  shootR: 275,           // AI shoots inside this distance to goal
  shootChance: 0.30,     // per decision tick when in range and lane is open
  passChance: 0.22,      // per decision tick when pressed and a lane is open
  reaction: 0,           // away-team reaction handicap (seconds of delay)
  awaySpeed: 1.0,        // away team runs at full speed — even contest
  awayError: 1.1,        // away shooting error multiplier (small human edge)
};

export const TIMING = {
  kickoff: 1.1,          // seconds of kickoff pause before play resumes
  goalCelebrate: 2.4,    // goal banner / slow-mo duration
  restart: 1.0,          // throw-in / corner / goal-kick pause
  slowmo: 0.45,          // time scale during goal celebration
};

export function goalCentreY() {
  return PITCH.y + PITCH.h / 2;
}

export function goalMouth(team) {
  // Returns {x, y0, y1} of the goal line the given team DEFENDS.
  const cy = goalCentreY();
  const x = team === 'home' ? PITCH.x : PITCH.x + PITCH.w;
  return { x, y0: cy - GOAL.half, y1: cy + GOAL.half };
}

export function attackGoalX(team) {
  // Goal line x the given team ATTACKS.
  return team === 'home' ? PITCH.x + PITCH.w : PITCH.x;
}
