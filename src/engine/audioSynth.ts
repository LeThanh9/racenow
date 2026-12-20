export class RaceAudioSynth {
  private ctx: AudioContext | null = null;
  private enabled = true;
  private engineOsc1: OscillatorNode | null = null;
  private engineOsc2: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineStarted = false;

  public setEnabled(on: boolean): void {
    this.enabled = on;
    if (!on && this.engineGain && this.ctx) {
      this.engineGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.04);
    }
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public ensureContext(): AudioContext | null {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AC) {
        this.ctx = new AC();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  public startEngineLoop(): void {
    const ctx = this.ensureContext();
    if (!ctx || this.engineStarted) return;

    this.engineStarted = true;
    this.engineOsc1 = ctx.createOscillator();
    this.engineOsc2 = ctx.createOscillator();
    this.engineFilter = ctx.createBiquadFilter();
    this.engineGain = ctx.createGain();

    this.engineOsc1.type = 'sawtooth';
    this.engineOsc2.type = 'triangle';
    this.engineOsc1.frequency.value = 65;
    this.engineOsc2.frequency.value = 130;

    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 360;
    this.engineFilter.Q.value = 2.5;

    this.engineGain.gain.value = 0;

    this.engineOsc1.connect(this.engineFilter);
    this.engineOsc2.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(ctx.destination);

    this.engineOsc1.start();
    this.engineOsc2.start();
  }

  public updateEngine(speedRatio: number, boosting: boolean, active: boolean): void {
    if (!this.ctx || !this.engineGain || !this.engineOsc1 || !this.engineOsc2 || !this.engineFilter) return;
    const now = this.ctx.currentTime;
    if (!this.enabled || !active) {
      this.engineGain.gain.setTargetAtTime(0, now, 0.06);
      return;
    }

    const baseFreq = 58 + speedRatio * 145 + (boosting ? 42 : 0);
    this.engineOsc1.frequency.setTargetAtTime(baseFreq, now, 0.05);
    this.engineOsc2.frequency.setTargetAtTime(baseFreq * 1.98, now, 0.05);
    this.engineFilter.frequency.setTargetAtTime(280 + speedRatio * 1400 + (boosting ? 600 : 0), now, 0.06);
    this.engineGain.gain.setTargetAtTime(0.028 + speedRatio * 0.032 + (boosting ? 0.015 : 0), now, 0.06);
  }

  public playBeep(freq: number, duration = 0.12, type: OscillatorType = 'triangle', volume = 0.06): void {
    if (!this.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(volume, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + duration);
  }

  public playBoostChime(): void {
    this.playBeep(660, 0.09, 'triangle', 0.07);
    setTimeout(() => this.playBeep(990, 0.14, 'triangle', 0.07), 55);
  }

  public playCollisionThud(): void {
    this.playBeep(110, 0.16, 'sawtooth', 0.085);
  }

  public playWallScrape(): void {
    this.playBeep(165, 0.11, 'square', 0.055);
  }

  public playLapFanfare(): void {
    this.playBeep(587.33, 0.1, 'triangle', 0.075);
    setTimeout(() => this.playBeep(880, 0.18, 'triangle', 0.085), 85);
  }

  public playVictoryFanfare(): void {
    if (!this.enabled) return;
    const notes = [
      { f: 523.25, t: 0, d: 0.13 },
      { f: 659.25, t: 110, d: 0.13 },
      { f: 783.99, t: 220, d: 0.13 },
      { f: 1046.5, t: 340, d: 0.34 },
      { f: 783.99, t: 540, d: 0.14 },
      { f: 1046.5, t: 690, d: 0.45 },
    ];
    notes.forEach((n) => {
      setTimeout(() => this.playBeep(n.f, n.d, 'triangle', 0.09), n.t);
    });
  }

  public dispose(): void {
    try {
      this.engineOsc1?.stop();
      this.engineOsc2?.stop();
      void this.ctx?.close();
    } catch {
      // Ignore cleanup errors
    }
    this.engineStarted = false;
    this.ctx = null;
  }
}
