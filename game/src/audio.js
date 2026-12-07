// FINAL WHISTLE — sound.
// One job: WebAudio-synthesised effects only. No audio files, no network.
// The context is created lazily on first user gesture; everything is a
// no-op until then (and in Node, where AudioContext does not exist).

export class Sound {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = false;
  }

  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return true;
    }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.5;
      this.master.connect(this.ctx.destination);
      return true;
    } catch (e) {
      return false;
    }
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.value = m ? 0 : 0.5;
  }

  _tone(freq, dur, type, vol, slideTo) {
    if (!this.ctx || this.muted) return;
    const t0 = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    osc.connect(g);
    g.connect(this.master);
    osc.start(t0);
    osc.stop(t0 + dur);
  }

  _noise(dur, vol, filterFreq, type = 'bandpass') {
    if (!this.ctx || this.muted) return;
    const t0 = this.ctx.currentTime;
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = filterFreq;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    src.connect(filter);
    filter.connect(g);
    g.connect(this.master);
    src.start(t0);
  }

  // Short referee whistle: two quick peeps.
  whistle(short = false) {
    if (!this.ensure()) return;
    this._tone(2350, 0.16, 'square', 0.12);
    if (!short) {
      setTimeout(() => this._tone(2350, 0.34, 'square', 0.12), 190);
    }
  }

  // Boot hitting the ball: low thump.
  kick(soft = false) {
    if (!this.ensure()) return;
    this._tone(soft ? 120 : 95, 0.09, 'sine', soft ? 0.25 : 0.5, 55);
    this._noise(0.05, soft ? 0.08 : 0.18, 900, 'lowpass');
  }

  // Crowd cheer: swelling filtered noise, a few seconds long.
  cheer() {
    if (!this.ensure()) return;
    this._noise(2.2, 0.32, 1100);
    setTimeout(() => this._noise(1.4, 0.2, 1400), 250);
  }

  // Goalkeeper save: glove thud.
  save() {
    if (!this.ensure()) return;
    this._tone(160, 0.12, 'sine', 0.4, 70);
    this._noise(0.08, 0.15, 700, 'lowpass');
  }

  click() {
    if (!this.ensure()) return;
    this._tone(880, 0.05, 'sine', 0.15);
  }
}
