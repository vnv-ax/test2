// audio.js — процедурный звук: залп, скрип, ветер, попадания (WebAudio, без файлов)
export class Audio {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.master = null;
    this.windGain = null;
  }

  init() {
    if (this.ctx) return;
    this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.55;
    this.master.connect(this.ctx.destination);

    // ---- фоновый ветер (шум через фильтр) ----
    const buf = this.ctx.createBuffer(1, this.ctx.sampleRate * 2, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < d.length; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02; // броуновский шум
      d[i] = last * 3.2;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf; src.loop = true;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 420;
    this.windGain = this.ctx.createGain();
    this.windGain.gain.value = 0.1;
    src.connect(lp); lp.connect(this.windGain); this.windGain.connect(this.master);
    src.start();
    this.windSrc = src;

    // ---- шум моря ----
    const src2 = this.ctx.createBufferSource();
    src2.buffer = buf; src2.loop = true;
    const lp2 = this.ctx.createBiquadFilter();
    lp2.type = 'lowpass'; lp2.frequency.value = 240;
    this.seaGain = this.ctx.createGain();
    this.seaGain.gain.value = 0.18;
    src2.connect(lp2); lp2.connect(this.seaGain); this.seaGain.connect(this.master);
    src2.start();
  }

  resume() { if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume(); }

  setWind(speed) {
    if (!this.windGain) return;
    const v = Math.min(0.4, 0.02 + speed * 0.02);
    this.windGain.gain.setTargetAtTime(v, this.ctx.currentTime, 0.5);
    this.windSrc && (this.windSrc.playbackRate.value = 0.9 + speed * 0.03);
  }

  // одиночный выстрел (низкий бум)
  shot(volume = 1) {
    if (!this.ctx || !this.enabled) return;
    const t = this.ctx.currentTime;
    const dur = 0.5;
    const buf = this.ctx.createBuffer(1, this.ctx.sampleRate * dur, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) {
      const env = Math.pow(1 - i / d.length, 2.6);
      d[i] = (Math.random() * 2 - 1) * env;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(900, t);
    lp.frequency.exponentialRampToValueAtTime(120, t + 0.4);
    const g = this.ctx.createGain();
    g.gain.value = 0.7 * volume;
    src.connect(lp); lp.connect(g); g.connect(this.master);
    src.start();
    // подстройка
    const dist = 0.3;
    g.gain.setValueAtTime(0.7 * volume, t);
  }

  // залп (несколько с расстановкой)
  broadside(n = 9, volume = 1) {
    for (let i = 0; i < Math.min(n, 9); i++) {
      setTimeout(() => this.shot(volume * (0.8 + Math.random() * 0.3)), i * (60 + Math.random() * 110));
    }
  }

  // попадание в корабль (глухой удар + треск)
  hit(volume = 1) {
    if (!this.ctx || !this.enabled) return;
    const t = this.ctx.currentTime;
    const dur = 0.3;
    const buf = this.ctx.createBuffer(1, this.ctx.sampleRate * dur, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) {
      d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 1.8);
    }
    const src = this.ctx.createBufferSource(); src.buffer = buf;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 300;
    const g = this.ctx.createGain(); g.gain.value = 0.9 * volume;
    src.connect(lp); lp.connect(g); g.connect(this.master);
    src.start();
  }

  // свист снаряда
  whistle() {
    if (!this.ctx || !this.enabled) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(1400, t);
    o.frequency.exponentialRampToValueAtTime(340, t + 0.8);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.06, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.85);
    o.connect(g); g.connect(this.master);
    o.start(t); o.stop(t + 0.9);
  }
}
