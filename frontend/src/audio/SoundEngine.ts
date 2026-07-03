/** Spark Rush sound engine — fully procedural (Web Audio API).
 *
 *  Every effect is synthesized at runtime: no audio files, no licensing,
 *  instant load. The forge "soundtrack" is a layered drone whose intensity
 *  follows the Heat Meter and Free Spins state. Swap individual methods for
 *  produced samples later without touching call sites.
 *
 *  Browsers require a user gesture before audio: call `sfx.unlock()` from
 *  the first pointer/key event (main.ts does this). All methods are no-ops
 *  until then. */

type Tier = "big" | "mega" | "max";

class SoundEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private heatLayer: GainNode | null = null;
  private fsLayer: GainNode | null = null;
  private duckFilter: BiquadFilterNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private lastCoinAt = 0;

  // ------------------------------------------------------------ lifecycle
  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === "suspended") void this.ctx.resume();
      return;
    }
    const Ctor = window.AudioContext
      ?? (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!Ctor) return;
    this.ctx = new Ctor();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.6;
    // master duck filter: sweat mode pulls this down for the
    // silence-before-impact effect
    this.duckFilter = this.ctx.createBiquadFilter();
    this.duckFilter.type = "lowpass";
    this.duckFilter.frequency.value = 18000;
    this.master.connect(this.duckFilter).connect(this.ctx.destination);
    this.sfxBus = this.ctx.createGain();
    this.sfxBus.gain.value = 1;
    this.sfxBus.connect(this.master);
    this.musicBus = this.ctx.createGain();
    this.musicBus.gain.value = 0.8;
    this.musicBus.connect(this.master);

    // reusable noise source material
    const seconds = 2;
    this.noiseBuffer = this.ctx.createBuffer(
      1, this.ctx.sampleRate * seconds, this.ctx.sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    this.startAmbience();
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(
        this.muted ? 0 : 0.6, this.ctx.currentTime, 0.03);
    }
    return this.muted;
  }

  get isMuted(): boolean {
    return this.muted;
  }

  // ---------------------------------------------------- ambient soundtrack
  private startAmbience(): void {
    const ctx = this.ctx!;
    const music = this.musicBus!;

    // deep forge drone
    const drone = ctx.createOscillator();
    drone.type = "sawtooth";
    drone.frequency.value = 55;
    const droneFilter = ctx.createBiquadFilter();
    droneFilter.type = "lowpass";
    droneFilter.frequency.value = 130;
    const droneGain = ctx.createGain();
    droneGain.gain.value = 0.05;
    drone.connect(droneFilter).connect(droneGain).connect(music);
    drone.start();
    // slow breathing on the drone
    const breathe = ctx.createOscillator();
    breathe.frequency.value = 0.11;
    const breatheDepth = ctx.createGain();
    breatheDepth.gain.value = 0.018;
    breathe.connect(breatheDepth).connect(droneGain.gain);
    breathe.start();

    // heat layer: grows with the Heat Meter (setHeatIntensity)
    const heat = ctx.createOscillator();
    heat.type = "sawtooth";
    heat.frequency.value = 110.5;
    const heat2 = ctx.createOscillator();
    heat2.type = "sawtooth";
    heat2.frequency.value = 109.4; // detune shimmer
    const heatFilter = ctx.createBiquadFilter();
    heatFilter.type = "bandpass";
    heatFilter.frequency.value = 500;
    heatFilter.Q.value = 1.4;
    this.heatLayer = ctx.createGain();
    this.heatLayer.gain.value = 0;
    heat.connect(heatFilter);
    heat2.connect(heatFilter);
    heatFilter.connect(this.heatLayer).connect(music);
    heat.start();
    heat2.start();

    // free-spins layer: pulsing low fifth
    const fs = ctx.createOscillator();
    fs.type = "triangle";
    fs.frequency.value = 82.4;
    const fsPulse = ctx.createGain();
    fsPulse.gain.value = 0;
    const pulse = ctx.createOscillator();
    pulse.frequency.value = 2.2;
    const pulseDepth = ctx.createGain();
    pulseDepth.gain.value = 0.5;
    this.fsLayer = ctx.createGain();
    this.fsLayer.gain.value = 0;
    pulse.connect(pulseDepth).connect(fsPulse.gain);
    fs.connect(fsPulse).connect(this.fsLayer).connect(music);
    fs.start();
    pulse.start();
  }

  setHeatIntensity(intensity: number): void {
    if (this.heatLayer && this.ctx) {
      this.heatLayer.gain.setTargetAtTime(
        intensity * 0.055, this.ctx.currentTime, 0.4);
    }
  }

  setFreeSpins(on: boolean): void {
    if (this.fsLayer && this.ctx) {
      this.fsLayer.gain.setTargetAtTime(
        on ? 0.12 : 0, this.ctx.currentTime, 0.6);
    }
  }

  /** Sweat-mode duck: muffle everything, drop the music — the world holds
   *  its breath until the column lands. */
  duck(on: boolean): void {
    if (!this.ctx) return;
    this.duckFilter?.frequency.setTargetAtTime(
      on ? 420 : 18000, this.ctx.currentTime, on ? 0.12 : 0.05);
    this.musicBus?.gain.setTargetAtTime(
      on ? 0.22 : 0.8, this.ctx.currentTime, 0.15);
  }

  // ----------------------------------------------------- synth primitives
  private tone(freq: number, durationS: number, type: OscillatorType,
               peak: number, opts: { slideTo?: number; delayS?: number;
                 filterFreq?: number; attackS?: number } = {}): void {
    if (!this.ctx || !this.sfxBus) return;
    const ctx = this.ctx;
    const start = ctx.currentTime + (opts.delayS ?? 0);
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    if (opts.slideTo) {
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(20, opts.slideTo), start + durationS);
    }
    const gain = ctx.createGain();
    const attack = opts.attackS ?? 0.004;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(peak, start + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + durationS);
    let head: AudioNode = osc;
    if (opts.filterFreq) {
      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = opts.filterFreq;
      osc.connect(filter);
      head = filter;
    }
    head.connect(gain).connect(this.sfxBus);
    osc.start(start);
    osc.stop(start + durationS + 0.05);
  }

  private noise(durationS: number, peak: number,
                opts: { type?: BiquadFilterType; freq?: number;
                  freqTo?: number; q?: number; delayS?: number } = {}): void {
    if (!this.ctx || !this.sfxBus || !this.noiseBuffer) return;
    const ctx = this.ctx;
    const start = ctx.currentTime + (opts.delayS ?? 0);
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = opts.type ?? "lowpass";
    filter.frequency.setValueAtTime(opts.freq ?? 800, start);
    if (opts.freqTo) {
      filter.frequency.exponentialRampToValueAtTime(
        Math.max(30, opts.freqTo), start + durationS);
    }
    filter.Q.value = opts.q ?? 0.8;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(peak, start + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + durationS);
    src.connect(filter).connect(gain).connect(this.sfxBus);
    src.start(start);
    src.stop(start + durationS + 0.05);
  }

  // -------------------------------------------------------------- one-shots
  uiClick(): void {
    this.tone(720, 0.05, "square", 0.05, { filterFreq: 1600 });
  }

  spinStart(): void {
    this.noise(0.3, 0.14, { type: "bandpass", freq: 320, freqTo: 1600, q: 1.2 });
    this.tone(140, 0.25, "sine", 0.1, { slideTo: 70 });
  }

  reelLand(heavy = false): void {
    this.noise(0.07, heavy ? 0.16 : 0.1, { freq: 500, freqTo: 120 });
    this.tone(heavy ? 75 : 95, 0.14, "sine", heavy ? 0.22 : 0.14, { slideTo: 45 });
  }

  explosion(intensity = 1): void {
    const boost = Math.min(2, intensity);
    this.noise(0.3 + boost * 0.1, 0.2 + boost * 0.12,
               { freq: 1100, freqTo: 130 });
    this.tone(150, 0.4, "sine", 0.24 + boost * 0.1, { slideTo: 40 });
    // crackle
    for (let i = 0; i < 3; i++) {
      this.noise(0.04, 0.07, { type: "bandpass", freq: 1800 + i * 700,
                               delayS: 0.05 + i * 0.05, q: 3 });
    }
  }

  /** Cluster win chime — pitch climbs with the Heat Meter. */
  winChime(heatMultiplier: number): void {
    const heatStep = [1, 2, 3, 5, 8, 12, 20, 30, 50].indexOf(heatMultiplier);
    const semitones = [0, 3, 5, 7, 10, 12, 15, 17, 19][Math.max(0, heatStep)];
    const base = 330 * Math.pow(2, semitones / 12);
    [0, 0.07, 0.14].forEach((delayS, i) => {
      const freq = base * Math.pow(2, [0, 4, 7][i] / 12);
      this.tone(freq, 0.35, "triangle", 0.16, { delayS });
      this.tone(freq * 2, 0.22, "sine", 0.06, { delayS });
    });
    this.noise(0.18, 0.045, { type: "highpass", freq: 5200, delayS: 0.02 });
  }

  coinCount(): void {
    // rate-limited sparkle for count-ups
    const now = performance.now();
    if (now - this.lastCoinAt < 55) return;
    this.lastCoinAt = now;
    this.tone(1250 + Math.random() * 500, 0.05, "triangle", 0.05);
  }

  /** Rising pluck as collected items (scatters, multipliers) fly home. */
  collectTick(nth: number): void {
    const freq = 620 * Math.pow(2, (nth * 2) / 12);
    this.tone(freq, 0.14, "triangle", 0.12);
    this.tone(freq * 2, 0.1, "sine", 0.05);
  }

  /** Cascade chain slam — harder and higher with every consecutive hit. */
  comboSlam(chain: number): void {
    const step = Math.min(chain, 8);
    const freq = 196 * Math.pow(2, (step * 2) / 12);
    this.tone(freq, 0.3, "sawtooth", 0.14, { filterFreq: 1600 });
    this.tone(freq / 2, 0.35, "sine", 0.2, { slideTo: freq / 4 });
    this.noise(0.16, 0.12, { freq: 2400, freqTo: 300 });
  }

  wildZap(): void {
    this.tone(1900, 0.16, "sawtooth", 0.12, { slideTo: 240, filterFreq: 2600 });
    this.noise(0.1, 0.08, { type: "highpass", freq: 3200 });
  }

  /** Scatter landing gong — each additional scatter hits harder. */
  scatterHit(nth: number): void {
    const freq = 132 * Math.pow(2, (nth - 1) * 2 / 12);
    this.tone(freq, 1.0, "sine", 0.3, { attackS: 0.008 });
    this.tone(freq * 2.01, 0.7, "sine", 0.1);
    this.tone(freq * 2.66, 0.45, "triangle", 0.06);
    this.noise(0.35, 0.05, { type: "highpass", freq: 4000 });
    if (nth >= 3) {
      this.tone(freq / 2, 1.1, "sine", 0.24, { delayS: 0.04 });
      // tension shepard-ish rub
      this.tone(freq * 1.06, 0.9, "sine", 0.05, { delayS: 0.05 });
    }
  }

  /** Suspense riser while a sweat column hangs in the air. */
  sweatRise(): void {
    this.tone(70, 0.85, "sawtooth", 0.1, { slideTo: 210, filterFreq: 420,
                                           attackS: 0.15 });
    this.tone(52, 0.4, "sine", 0.16, { slideTo: 48 });          // heartbeat 1
    this.tone(52, 0.4, "sine", 0.16, { slideTo: 48, delayS: 0.42 }); // beat 2
  }

  heatUp(multiplier: number): void {
    const level = [1, 2, 3, 5, 8, 12, 20, 30, 50].indexOf(multiplier);
    const freq = 520 * Math.pow(2, Math.max(0, level) / 9);
    this.tone(freq, 0.22, "square", 0.09, { filterFreq: freq * 2.2 });
    this.tone(freq * 1.5, 0.3, "sine", 0.06, { delayS: 0.03 });
    if (multiplier >= 12) {
      this.tone(90, 0.5, "sine", 0.24, { slideTo: 45 });
      this.noise(0.4, 0.12, { freq: 900, freqTo: 160 });
    }
    if (multiplier >= 50) {
      // MAX HEAT blast
      this.noise(0.9, 0.26, { freq: 1400, freqTo: 90 });
      this.tone(65, 1.0, "sine", 0.3, { slideTo: 32 });
      [0, 0.12, 0.24].forEach((delayS, i) => {
        this.tone(660 * Math.pow(2, i * 5 / 12), 0.5, "triangle", 0.12, { delayS });
      });
    }
  }

  featureTrigger(): void {
    // rising forge fanfare: A minor pentatonic sweep + boom
    [220, 261.6, 329.6, 440, 523.3, 659.3].forEach((freq, i) => {
      this.tone(freq, 0.42, "triangle", 0.16, { delayS: i * 0.09 });
      this.tone(freq * 2, 0.3, "sine", 0.05, { delayS: i * 0.09 });
    });
    this.tone(110, 0.9, "sine", 0.26, { slideTo: 55 });
    this.noise(0.7, 0.1, { freq: 1200, freqTo: 200 });
  }

  featureEnd(): void {
    [523.3, 440, 329.6, 220].forEach((freq, i) => {
      this.tone(freq, 0.5, "triangle", 0.13, { delayS: i * 0.12 });
    });
  }

  bigWin(tier: Tier): void {
    const stabs = tier === "big" ? 3 : 5;
    for (let i = 0; i < stabs; i++) {
      const delayS = i * 0.16;
      const base = 220 * Math.pow(2, i * 2 / 12);
      [1, 1.5, 2, 2.52].forEach((ratio) => {
        this.tone(base * ratio, 0.42, "sawtooth", 0.07,
                  { delayS, filterFreq: 2400 });
      });
      this.tone(base / 2, 0.4, "sine", 0.16, { delayS });
    }
    this.noise(0.8, 0.1, { type: "highpass", freq: 3800 });
    if (tier !== "big") {
      this.tone(55, 1.4, "sine", 0.3, { slideTo: 36 });
      this.noise(1.0, 0.16, { freq: 1600, freqTo: 120 });
    }
  }
}

/** Singleton — import anywhere, call unlock() once from a user gesture. */
export const sfx = new SoundEngine();
