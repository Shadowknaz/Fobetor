/**
 * Procedural Web Audio API Sub-Bass Megastructure Ambient Drone & Mechanical Pulse Synth.
 * Boots strictly SILENT / MUTED (`muted = true`) to honor "без звука" by default,
 * while enabling the optional "ambient drone soundscape" whenever the user unmutes [M].
 */
export class MegastructureAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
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
      this.masterGain.gain.setTargetAtTime(muted ? 0.0 : 0.22, now, 0.18);
    }
  }

  private initGraph(): void {
    if (typeof window === 'undefined') return;
    const AudioCtx = window.AudioContext || (window as unknown as {webkitAudioContext: typeof AudioContext}).webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = 0.0;
    this.masterGain.connect(this.ctx.destination);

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
      g.gain.value = f < 50 ? 0.18 : 0.08;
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

  playCutterPulse(heavy: boolean): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(heavy ? 130 : 210, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + (heavy ? 0.24 : 0.12));

    gain.gain.setValueAtTime(heavy ? 0.35 : 0.2, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (heavy ? 0.26 : 0.14));

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + (heavy ? 0.27 : 0.15));
  }

  playGrappleLatch(): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(320, now);
    osc.frequency.exponentialRampToValueAtTime(640, now + 0.06);

    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  playGhostHit(killed: boolean): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    const pitchJitter = 0.92 + Math.random() * 0.16;
    osc.type = killed ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime((killed ? 520 : 380) * pitchJitter, now);
    osc.frequency.exponentialRampToValueAtTime(
      (killed ? 110 : 210) * pitchJitter,
      now + (killed ? 0.22 : 0.08),
    );

    gain.gain.setValueAtTime(killed ? 0.28 : 0.15, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (killed ? 0.24 : 0.09));

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + (killed ? 0.25 : 0.1));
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
    osc.frequency.setValueAtTime(115, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.22);

    gain.gain.setValueAtTime(0.4, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.26);
  }

  playSoulPickup(leveledUp: boolean): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(leveledUp ? 440 : 587, now);
    osc.frequency.exponentialRampToValueAtTime(leveledUp ? 880 : 784, now + (leveledUp ? 0.22 : 0.09));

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
      this.initialized = false;
    }
  }
}

export const audioEngine = new MegastructureAudioEngine();
