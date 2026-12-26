export class Sound {
  on = false;
  c: AudioContext | null = null;
  out: GainNode | null = null;
  buf: AudioBuffer | null = null;
  layers: Record<string, GainNode> = {};
  night = 0;
  isRain = false;
  want: string | null = null;
  private chirpTimer: ReturnType<typeof setInterval> | null = null;
  private chirpTimeouts: ReturnType<typeof setTimeout>[] = [];
  private disposed = false;

  boot() {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    const c = (this.c = new AudioCtx());
    const out = (this.out = c.createGain());
    out.gain.value = 0;
    out.connect(c.destination);

    const b = (this.buf = c.createBuffer(2, c.sampleRate * 5, c.sampleRate));
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }

    const L = this.layers;
    L.water = this.noise('lowpass', 420, 0.7, 0.25, 0.11);
    L.night = this.crickets(4300, 15);
    L.rainOut = this.noise('highpass', 1800, 0.4, 0.1, 0.05);
    L.rain = this.noise('bandpass', 2600, 0.4, 0.2, 0.13);
    L.stream = this.noise('bandpass', 900, 0.5, 0.45, 0.6);
    L.leaves = this.noise('bandpass', 3400, 0.6, 0.8, 0.23);
    L.wind = this.noise('bandpass', 380, 1.6, 0.75, 0.12);
    L.cicadas = this.crickets(5600, 38);
    L.purr = this.purr();
    L.birds = c.createGain();
    L.birds.gain.value = 0;
    L.birds.connect(out);

    this.chirpTimer = setInterval(() => {
      if (this.on && !this.disposed && Math.random() < 0.6) this.chirp();
    }, 900);
  }

  private noise(
    type: BiquadFilterType,
    f: number,
    q: number,
    depth: number,
    rate: number,
  ) {
    const c = this.c!;
    const s = c.createBufferSource();
    const fl = c.createBiquadFilter();
    const am = c.createGain();
    const g = c.createGain();
    const o = c.createOscillator();
    const og = c.createGain();

    s.buffer = this.buf;
    s.loop = true;
    fl.type = type;
    fl.frequency.value = f;
    fl.Q.value = q;
    am.gain.value = 1 - depth / 2;
    o.frequency.value = rate;
    og.gain.value = depth / 2;
    g.gain.value = 0;

    o.connect(og).connect(am.gain);
    s.connect(fl).connect(am).connect(g).connect(this.out!);
    s.start(0, Math.random() * 4);
    o.start();
    return g;
  }

  private crickets(f: number, rate: number) {
    const c = this.c!;
    const o = c.createOscillator();
    const am = c.createGain();
    const l = c.createOscillator();
    const lg = c.createGain();
    const s = c.createGain();
    const sl = c.createOscillator();
    const slg = c.createGain();
    const g = c.createGain();

    o.frequency.value = f;
    am.gain.value = 0.5;
    l.frequency.value = rate;
    lg.gain.value = 0.5;
    s.gain.value = 0.5;
    sl.frequency.value = 0.45;
    slg.gain.value = 0.5;
    g.gain.value = 0;

    l.connect(lg).connect(am.gain);
    sl.connect(slg).connect(s.gain);
    o.connect(am).connect(s).connect(g).connect(this.out!);
    o.start();
    l.start();
    sl.start();
    return g;
  }

  private purr() {
    const c = this.c!;
    const s = c.createBufferSource();
    const f = c.createBiquadFilter();
    const am = c.createGain();
    const l = c.createOscillator();
    const lg = c.createGain();
    const br = c.createGain();
    const b = c.createOscillator();
    const bg = c.createGain();
    const g = c.createGain();

    s.buffer = this.buf;
    s.loop = true;
    f.type = 'lowpass';
    f.frequency.value = 260;
    am.gain.value = 0.5;
    l.frequency.value = 25;
    lg.gain.value = 0.5;
    br.gain.value = 0.65;
    b.frequency.value = 0.42;
    bg.gain.value = 0.35;
    g.gain.value = 0;

    l.connect(lg).connect(am.gain);
    b.connect(bg).connect(br.gain);
    s.connect(f).connect(am).connect(br).connect(g).connect(this.out!);
    s.start();
    l.start();
    b.start();
    return g;
  }

  set(k: string, v: number, t = 0.9) {
    if (!this.c) return;
    this.layers[k]?.gain.setTargetAtTime(v, this.c.currentTime, t);
  }

  toggle() {
    if (this.disposed) return false;
    if (!this.c) this.boot();
    void this.c!.resume();
    this.on = !this.on;
    this.out!.gain.setTargetAtTime(this.on ? 0.9 : 0, this.c!.currentTime, 0.3);
    this.mix();
    return this.on;
  }

  mix() {
    if (!this.c) return;
    const a = this.want;
    const V: Record<string, number> = {
      rain: 0.5,
      stream: 0.5,
      leaves: 0.16,
      wind: 0.9,
      cicadas: 0.012,
      purr: 1.5,
      birds: 1,
    };
    for (const k in V) {
      this.set(
        k,
        a === k ? V[k] : k === 'birds' && !a ? 0.3 * (1 - this.night) : 0,
      );
    }
    this.set('water', a ? 0.05 : 0.2);
    this.set('rainOut', this.isRain ? (a ? 0.03 : 0.11) : 0);
    this.set('night', this.night * (a ? 0.003 : 0.011));
  }

  amb(k: string | null) {
    this.want = k;
    this.mix();
  }

  rain(v: boolean) {
    this.isRain = v;
    this.mix();
  }

  time(n: number) {
    if (
      Math.abs(n - this.night) > 0.05 ||
      (n !== this.night && (n === 0 || n === 1))
    ) {
      this.night = n;
      this.mix();
    }
  }

  private tone(
    f0: number,
    f1: number,
    len: number,
    vol: number,
    to: AudioNode = this.out!,
  ) {
    if (!this.c || !this.out) return;
    const c = this.c;
    const t = c.currentTime;
    const o = c.createOscillator();
    const g = c.createGain();
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + len);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.connect(g).connect(to);
    o.start(t);
    o.stop(t + len + 0.02);
  }

  plop(p = 1) {
    if (this.on && this.c) {
      const f = 360 * p * (0.85 + Math.random() * 0.3);
      this.tone(f, f * 2.3, 0.13, 0.11);
    }
  }

  private chirp() {
    if (!this.layers.birds) return;
    const n = 1 + Math.floor(Math.random() * 4);
    const f = 2300 + Math.random() * 1700;
    for (let i = 0; i < n; i++) {
      const id = setTimeout(() => {
        if (this.on && !this.disposed && this.c) {
          this.tone(f, f * (1.15 + Math.random() * 0.25), 0.09, 0.03, this.layers.birds);
        }
      }, i * 130);
      this.chirpTimeouts.push(id);
    }
  }

  private whoosh(f: number, len: number, v: number) {
    if (!this.on || !this.c || !this.buf || !this.out) return;
    const c = this.c;
    const t = c.currentTime;
    const s = c.createBufferSource();
    const b = c.createBiquadFilter();
    const g = c.createGain();
    s.buffer = this.buf;
    b.type = 'bandpass';
    b.Q.value = 1.4;
    b.frequency.setValueAtTime(f, t);
    b.frequency.exponentialRampToValueAtTime(f * 2.6, t + len);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(v, t + len * 0.4);
    g.gain.linearRampToValueAtTime(0, t + len);
    s.connect(b).connect(g).connect(this.out);
    s.start(t, Math.random() * 3);
    s.stop(t + len);
  }

  cast() {
    this.whoosh(700, 0.45, 0.22);
  }

  flick() {
    this.whoosh(1500, 0.2, 0.14);
  }

  dispose() {
    this.disposed = true;
    this.on = false;
    if (this.chirpTimer !== null) {
      clearInterval(this.chirpTimer);
      this.chirpTimer = null;
    }
    this.chirpTimeouts.forEach(clearTimeout);
    this.chirpTimeouts = [];
    if (this.c) {
      void this.c.close().catch(() => {});
      this.c = null;
    }
  }
}
