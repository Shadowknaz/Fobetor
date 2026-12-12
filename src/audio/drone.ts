import {CutterModeId} from '../core/config';

/**
 * Procedural Web Audio API Sub-Bass Megastructure Ambient Drone & Multi-Layered Industrial G.B.E. Combat Synth.
 * Boots strictly SILENT / MUTED (`muted = true`) to honor "без звука" by default,
 * while enabling visceral industrial weapon & impact audio whenever the user unmutes [M].
 */
export class MegastructureAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = true;
  private initialized = false;

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (!muted && !this.initialized) {
      this.initGraph();
    }
    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      if (!muted && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(muted ? 0.0 : 0.24, now, 0.16);
    }
  }

  private initGraph(): void {
    if (typeof window === 'undefined') return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as {webkitAudioContext: typeof AudioContext}).webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = 0.0;
    this.masterGain.connect(this.ctx.destination);

    // Pre-allocate reusable 0.4s industrial transient noise buffer (Zero per-shot buffer allocation)
    const sampleRate = this.ctx.sampleRate;
    const length = Math.floor(sampleRate * 0.4);
    this.noiseBuffer = this.ctx.createBuffer(1, length, sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      // Blend crisp white transient crack with punchy brown/pink body
      lastOut = (lastOut + 0.08 * white) / 1.08;
      data[i] = white * 0.58 + lastOut * 1.45;
    }

    // Dual detuned sub-bass cavernous drone oscillators (41.2 Hz E1 + 61.7 Hz B1 fifth)
    const lowpass = this.ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = 145;
    lowpass.Q.value = 1.8;
    lowpass.connect(this.masterGain);

    const freqs = [41.2, 41.55, 61.74, 82.41];
    for (const f of freqs) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = f < 50 ? 'sawtooth' : 'triangle';
      osc.frequency.value = f;
      g.gain.value = f < 50 ? 0.16 : 0.07;
      osc.connect(g);
      g.connect(lowpass);
      osc.start();
    }

    // Slow LFO breathing modulation on filter cutoff (vast air shaft resonance)
    const lfo = this.ctx.createOscillator();
    const lfoGain = this.ctx.createGain();
    lfo.frequency.value = 0.07;
    lfoGain.gain.value = 55;
    lfo.connect(lfoGain);
    lfoGain.connect(lowpass.frequency);
    lfo.start();

    this.initialized = true;
  }

  /**
   * Multi-layered industrial Gravitational Beam Emitter discharge tailored per aperture mode:
   * - PRECISION (1x1): High-voltage capacitor snap + tight sub punch + rail zing
   * - BREACH (3x3): Massive seismic sub-bass drop + filtered blast roar + breech bolt clack
   * - LANCE (BEAM): Tectonic railgun discharge + harmonic singularity sweep + delayed chamber lock
   */
  playCutterPulse(mode: CutterModeId = CutterModeId.PRECISION): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const jitter = 0.94 + Math.random() * 0.12;

    const isBreach = mode === CutterModeId.BREACH;
    const isLance = mode === CutterModeId.LANCE;
    const dur = isLance ? 0.36 : isBreach ? 0.29 : 0.15;

    // Layer 1: Sub-Bass Kinetic Recoil Thump
    const subOsc = this.ctx.createOscillator();
    const subGain = this.ctx.createGain();
    subOsc.type = isLance ? 'sawtooth' : 'sine';
    const startSub = (isLance ? 112 : isBreach ? 132 : 195) * jitter;
    const endSub = isLance ? 22 : isBreach ? 26 : 42;
    subOsc.frequency.setValueAtTime(startSub, now);
    subOsc.frequency.exponentialRampToValueAtTime(endSub, now + dur);

    subGain.gain.setValueAtTime(isLance ? 0.44 : isBreach ? 0.42 : 0.26, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    subOsc.connect(subGain);
    subGain.connect(this.masterGain);
    subOsc.start(now);
    subOsc.stop(now + dur + 0.02);

    // Layer 2: Magnetic Rail Harmonic Bite
    const railOsc = this.ctx.createOscillator();
    const railGain = this.ctx.createGain();
    railOsc.type = isBreach ? 'square' : 'sawtooth';
    railOsc.frequency.setValueAtTime((isLance ? 620 : isBreach ? 310 : 540) * jitter, now);
    railOsc.frequency.exponentialRampToValueAtTime(
      (isLance ? 92 : isBreach ? 58 : 145) * jitter,
      now + dur * 0.82,
    );
    railGain.gain.setValueAtTime(isLance ? 0.2 : isBreach ? 0.17 : 0.12, now);
    railGain.gain.exponentialRampToValueAtTime(0.001, now + dur * 0.85);
    railOsc.connect(railGain);
    railGain.connect(this.masterGain);
    railOsc.start(now);
    railOsc.stop(now + dur);

    // Layer 3: Filtered Plasma / Concrete Shatter Noise Transient
    if (this.noiseBuffer) {
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = isBreach ? 'lowpass' : 'bandpass';
      filter.frequency.setValueAtTime(isLance ? 1350 : isBreach ? 920 : 2100, now);
      filter.frequency.exponentialRampToValueAtTime(220, now + dur * 0.9);
      filter.Q.value = isLance ? 2.4 : 1.3;

      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(isLance ? 0.3 : isBreach ? 0.34 : 0.18, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + dur * 0.9);

      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(this.masterGain);
      noise.start(now);
      noise.stop(now + dur);
    }

    // Layer 4: Mechanical Breech Bolt Return Click on Heavy Modes
    if (isBreach || isLance) {
      const clickTime = now + (isLance ? 0.085 : 0.055);
      const clickOsc = this.ctx.createOscillator();
      const clickGain = this.ctx.createGain();
      clickOsc.type = 'triangle';
      clickOsc.frequency.setValueAtTime(1180 * jitter, clickTime);
      clickOsc.frequency.exponentialRampToValueAtTime(340, clickTime + 0.032);
      clickGain.gain.setValueAtTime(0.11, clickTime);
      clickGain.gain.exponentialRampToValueAtTime(0.001, clickTime + 0.036);
      clickOsc.connect(clickGain);
      clickGain.connect(this.masterGain);
      clickOsc.start(clickTime);
      clickOsc.stop(clickTime + 0.04);
    }
  }

  playModeSwitch(mode: CutterModeId): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const baseFreq = mode === CutterModeId.PRECISION ? 680 : mode === CutterModeId.BREACH ? 460 : 860;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.35, now + 0.042);
    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.055);
  }

  playGrappleLatch(): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(320, now);
    osc.frequency.exponentialRampToValueAtTime(680, now + 0.06);

    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  playGhostHit(killed: boolean, isCrit = false): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const pitchJitter = 0.93 + Math.random() * 0.14;

    // Crisp transient meaty/ectoplasmic hit punch
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = killed ? 'sawtooth' : isCrit ? 'square' : 'triangle';
    const startF = (killed ? 590 : isCrit ? 740 : 420) * pitchJitter;
    const endF = (killed ? 82 : isCrit ? 260 : 175) * pitchJitter;
    const dur = killed ? 0.25 : isCrit ? 0.13 : 0.085;

    osc.frequency.setValueAtTime(startF, now);
    osc.frequency.exponentialRampToValueAtTime(endF, now + dur);
    gain.gain.setValueAtTime(killed ? 0.32 : isCrit ? 0.24 : 0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur + 0.01);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + dur + 0.02);

    // High-impact transient crack noise on every hit
    if (this.noiseBuffer) {
      const nSrc = this.ctx.createBufferSource();
      nSrc.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = killed ? 1550 : 2400;
      bp.Q.value = 1.6;
      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(killed ? 0.24 : 0.14, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + (killed ? 0.16 : 0.055));
      nSrc.connect(bp);
      bp.connect(nGain);
      nGain.connect(this.masterGain);
      nSrc.start(now);
      nSrc.stop(now + (killed ? 0.17 : 0.06));
    }

    // Resonant banishment bell overtone on kill or counter-crit!
    if (killed || isCrit) {
      const chime = this.ctx.createOscillator();
      const cGain = this.ctx.createGain();
      chime.type = 'sine';
      chime.frequency.setValueAtTime((killed ? 980 : 1180) * pitchJitter, now + 0.01);
      chime.frequency.exponentialRampToValueAtTime(
        (killed ? 310 : 880) * pitchJitter,
        now + (killed ? 0.24 : 0.11),
      );
      cGain.gain.setValueAtTime(0.16, now + 0.01);
      cGain.gain.exponentialRampToValueAtTime(0.001, now + (killed ? 0.25 : 0.12));
      chime.connect(cGain);
      cGain.connect(this.masterGain);
      chime.start(now + 0.01);
      chime.stop(now + (killed ? 0.26 : 0.13));
    }
  }

  playGhostTelegraph(isBanshee: boolean): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = isBanshee ? 'sawtooth' : 'sine';
    osc.frequency.setValueAtTime(isBanshee ? 290 : 190, now);
    osc.frequency.exponentialRampToValueAtTime(isBanshee ? 760 : 410, now + 0.28);

    gain.gain.setValueAtTime(0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.31);
  }

  playPlayerHurt(): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(125, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.24);

    gain.gain.setValueAtTime(0.42, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.27);
  }

  playSoulPickup(leveledUp: boolean): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(leveledUp ? 440 : 587, now);
    osc.frequency.exponentialRampToValueAtTime(
      leveledUp ? 880 : 784,
      now + (leveledUp ? 0.22 : 0.09),
    );

    gain.gain.setValueAtTime(leveledUp ? 0.24 : 0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (leveledUp ? 0.25 : 0.11));

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + (leveledUp ? 0.26 : 0.12));
  }

  dispose(): void {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
      this.masterGain = null;
      this.noiseBuffer = null;
      this.initialized = false;
    }
  }
}

export const audioEngine = new MegastructureAudioEngine();
