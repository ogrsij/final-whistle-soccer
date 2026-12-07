// FINAL WHISTLE — tactics.
// One job: what the three tactics mean, as numbers. ai.js and players.js
// read these modifiers; the HUD reads the label and description.

export const TACTICS = {
  BALANCED: {
    key: '1',
    label: 'BALANCED',
    blurb: 'Balanced shape, steady press',
    pushUp: 0.0,      // formation shift toward the attack
    compact: 0.0,     // formation shift toward own goal
    lean: 1.0,        // how much the team follows the ball
    pressR: 1.0,      // press radius multiplier
    pressDrain: 1.0,  // stamina drain multiplier while pressing
    runForward: 0.5,  // urge to sprint forward after winning the ball
    shootBias: 1.0,
  },
  HIGH_PRESS: {
    key: '2',
    label: 'HIGH PRESS',
    blurb: 'Hunt the ball high up the pitch',
    pushUp: 0.55,
    compact: 0.0,
    lean: 1.35,
    pressR: 1.6,
    pressDrain: 1.9,
    runForward: 0.7,
    shootBias: 1.1,
  },
  COUNTER: {
    key: '3',
    label: 'COUNTER',
    blurb: 'Stay compact, then break fast',
    pushUp: -0.35,
    compact: 0.55,
    lean: 0.75,
    pressR: 0.7,
    pressDrain: 0.7,
    runForward: 1.6,
    shootBias: 0.9,
  },
};

export const TACTIC_ORDER = ['BALANCED', 'HIGH_PRESS', 'COUNTER'];

export function tacticOf(name) {
  return TACTICS[name] || TACTICS.BALANCED;
}

// The away team plays BALANCED with a slight press — the opponent must be
// beatable, not unfairly strong.
export const AWAY_TACTIC = 'BALANCED';
