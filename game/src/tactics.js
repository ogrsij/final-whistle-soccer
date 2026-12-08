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
    pressR: 1.08,     // press radius multiplier
    pressDrain: 1.0,  // stamina drain multiplier while pressing
    runForward: 0.5,  // urge to sprint forward after winning the ball
    shootBias: 1.0,
  },
  HIGH_PRESS: {
    key: '2',
    label: 'HIGH PRESS',
    blurb: 'Hunt the ball high up the pitch',
    pushUp: 0.4,
    compact: 0.0,
    lean: 1.35,
    // Round-4 rebalance: the press was simply the best tactic —
    // a 1.6 radius with a second presser won the ball so often that
    // no other choice competed. The radius is trimmed and the
    // stamina price raised, so the press is a weapon with a cost
    // curve, not a default.
    pressR: 1.25,
    pressDrain: 2.5,
    runForward: 0.7,
    shootBias: 1.1,
  },
  COUNTER: {
    key: '3',
    label: 'COUNTER',
    blurb: 'Stay compact, then break fast',
    pushUp: -0.35,
    compact: 0.58,
    lean: 0.85,
    // Round-4 rebalance: COUNTER sat off so passively that it
    // rarely won the ball, and its breaks fizzled. It now engages a
    // little more to actually win possession, and the break itself
    // is faster and more willing to shoot — the transition is the
    // tactic's clear, identifiable payoff.
    pressR: 0.75,
    pressDrain: 0.7,
    runForward: 1.9,
    shootBias: 1.1,
  },
};

export const TACTIC_ORDER = ['BALANCED', 'HIGH_PRESS', 'COUNTER'];

export function tacticOf(name) {
  return TACTICS[name] || TACTICS.BALANCED;
}

// The away team plays BALANCED with a slight press — the opponent must be
// beatable, not unfairly strong.
export const AWAY_TACTIC = 'BALANCED';
