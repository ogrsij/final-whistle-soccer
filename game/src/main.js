// FINAL WHISTLE — entry point and game loop.
// One job: wire everything together. Owns the screens (title / how-to /
// pause / full-time), the animation loop, button clicks, and the
// ?shot= screenshot mode. No rules and no drawing here.

import { createMatch, update } from './match.js';
import { autoInput } from './ai.js';
import { draw, buttonRects } from './render.js';
import { Input } from './input.js';
import { Sound } from './audio.js';
import { buildShot } from './shots.js';
import { tacticOf } from './tactics.js';

const DT = 1 / 60;

function boot() {
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const input = new Input(canvas);
  input.attach();
  const sound = new Sound();

  const params = new URLSearchParams(window.location.search);
  const shotName = params.get('shot');
  const shotSeed = params.get('seed');

  let state;
  let screen;
  let prevScreen = 'title';
  let shotMode = false;

  if (shotName) {
    shotMode = true;
    const built = buildShot(shotName, shotSeed);
    state = built.state;
    screen = built.screen;
    // Screenshot presets render their real state; the game stays paused.
    document.title = `FINAL WHISTLE — shot ${shotName}`;
  } else {
    state = createMatch(20261208);
    screen = 'title';
  }

  // Tactic-change toast: set on a 1/2/3 keypress, fades over ~1.6s.
  let toastText = '';
  let toastT = 0;

  const ui = {
    get screen() { return screen; },
    get muted() { return sound.muted; },
    get toast() {
      return toastT > 0 ? { text: toastText, alpha: Math.min(1, toastT / 0.35) } : null;
    },
    shootHold: 0,
    mouseX: 0,
    mouseY: 0,
  };

  function setTactic(name) {
    if (state.tactic === name) return;
    state.tactic = name;
    const t = tacticOf(name);
    // Name AND effect, briefly: the player should learn what the
    // switch actually does from the toast itself.
    toastText = `TACTIC — ${t.label}: ${t.blurb}`;
    toastT = 1.9;
  }

  function startMatch(seed) {
    state = createMatch(seed ?? Math.floor(Math.random() * 1000000000));
    screen = 'game';
    sound.ensure();
    sound.click();
  }

  function showHowTo() {
    prevScreen = screen === 'howto' ? prevScreen : screen;
    screen = 'howto';
    sound.click();
  }

  function closeHowTo() {
    screen = prevScreen === 'howto' ? 'title' : prevScreen;
    sound.click();
  }

  function handleButton(id) {
    if (id === 'play') startMatch();
    else if (id === 'howto') showHowTo();
    else if (id === 'close') closeHowTo();
    else if (id === 'resume') { screen = 'game'; sound.click(); }
    else if (id === 'title') { state = createMatch(20261208); screen = 'title'; sound.click(); }
    else if (id === 'rematch') startMatch();
  }

  canvas.addEventListener('click', (e) => {
    sound.ensure();
    const r = canvas.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * canvas.width;
    const y = ((e.clientY - r.top) / r.height) * canvas.height;
    for (const b of buttonRects(screen)) {
      if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) {
        handleButton(b.id);
        return;
      }
    }
  });

  window.addEventListener('keydown', () => sound.ensure(), { once: true });
  canvas.addEventListener('mousedown', () => sound.ensure(), { once: true });

  function drainEvents() {
    for (const ev of state.events) {
      if (ev.type === 'whistle') sound.whistle(ev.short);
      else if (ev.type === 'kick') sound.kick(ev.soft);
      else if (ev.type === 'cheer') sound.cheer();
      else if (ev.type === 'save') sound.save();
    }
    state.events.length = 0;
  }

  let last = performance.now();
  let acc = 0;

  function frame(now) {
    requestAnimationFrame(frame);
    const elapsed = Math.min(100, now - last);
    last = now;
    if (shotMode) {
      // Frozen frame: draw the preset state, never advance it.
      ui.shootHold = 0;
      ui.mouseX = state.ball.x;
      ui.mouseY = state.ball.y;
      draw(ctx, state, ui);
      return;
    }
    if (toastT > 0) toastT = Math.max(0, toastT - elapsed / 1000);
    acc += elapsed / 1000;
    let steps = 0;
    while (acc >= DT && steps < 5) {
      acc -= DT;
      steps += 1;
      // Global keys.
      if (input.wasPressed('KeyM')) {
        sound.setMuted(!sound.muted);
      }
      if (input.wasPressed('Digit1')) setTactic('BALANCED');
      if (input.wasPressed('Digit2')) setTactic('HIGH_PRESS');
      if (input.wasPressed('Digit3')) setTactic('COUNTER');
      if (input.wasPressed('Escape')) {
        if (screen === 'game') { screen = 'pause'; sound.click(); }
        else if (screen === 'pause') { screen = 'game'; sound.click(); }
        else if (screen === 'howto') closeHowTo();
      }
      if (input.wasPressed('Enter') && screen === 'title') startMatch();
      if (screen === 'game' && state.phase !== 'fulltime') {
        const fi = input.frameInput(state);
        update(state, fi, DT);
        drainEvents();
        if (state.phase === 'fulltime') {
          screen = 'fulltime';
        }
      } else if (screen === 'fulltime' && state.phase !== 'fulltime') {
        // Safety: never show full-time over a live match.
        screen = 'game';
      }
      input.clearPressed();
    }
    if (steps === 5) acc = 0; // drop backlog rather than spiral
    ui.shootHold = input.shootHold();
    ui.mouseX = input.mouse.x;
    ui.mouseY = input.mouse.y;
    draw(ctx, state, ui);
  }

  requestAnimationFrame(frame);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot);
} else {
  boot();
}
