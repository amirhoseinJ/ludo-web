type EffectName =
  | 'select'
  | 'step'
  | 'enterBoard'
  | 'safe'
  | 'finish'
  | 'dice'
  | 'diceTap'
  | 'diceRoll'
  | 'six'
  | 'capture'
  | 'turn'
  | 'winner';

class GameAudioEngine {
  private context: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private effectsGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private musicFilter: BiquadFilterNode | null = null;
  private unlockInstalled = false;
  private musicIntervalId: number | null = null;
  private musicStep = 0;
  private gameplayActive = false;
  private effectsEnabled = true;
  private musicEnabled = true;
  private lastStepAt = 0;

  private ensureContext() {
    if (typeof window === 'undefined') return null;
    if (this.context) return this.context;

    const AudioCtor = window.AudioContext ?? (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtor) return null;

    this.context = new AudioCtor();
    this.masterGain = this.context.createGain();
    this.effectsGain = this.context.createGain();
    this.musicGain = this.context.createGain();
    this.musicFilter = this.context.createBiquadFilter();

    this.masterGain.gain.value = 0.82;
    this.effectsGain.gain.value = 0.7;
    this.musicGain.gain.value = 0.15;
    this.musicFilter.type = 'lowpass';
    this.musicFilter.frequency.value = 2200;
    this.musicFilter.Q.value = 0.6;

    this.effectsGain.connect(this.masterGain);
    this.musicGain.connect(this.musicFilter);
    this.musicFilter.connect(this.masterGain);
    this.masterGain.connect(this.context.destination);

    return this.context;
  }

  installUnlockListeners() {
    if (this.unlockInstalled || typeof window === 'undefined') return;
    this.unlockInstalled = true;

    const unlock = () => {
      const context = this.ensureContext();
      if (!context) return;
      context.resume().catch(() => undefined);
      this.refreshMusic();
    };

    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock);
  }

  updateSettings({ effectsEnabled, musicEnabled }: { effectsEnabled: boolean; musicEnabled: boolean }) {
    this.effectsEnabled = effectsEnabled;
    this.musicEnabled = musicEnabled;

    const context = this.ensureContext();
    if (!context || !this.effectsGain || !this.musicGain) return;

    const now = context.currentTime;
    this.effectsGain.gain.cancelScheduledValues(now);
    this.musicGain.gain.cancelScheduledValues(now);
    this.effectsGain.gain.setTargetAtTime(effectsEnabled ? 0.7 : 0.0001, now, 0.08);
    this.musicGain.gain.setTargetAtTime(musicEnabled ? 0.15 : 0.0001, now, 0.18);
    this.refreshMusic();
  }

  setGameplayActive(active: boolean) {
    this.gameplayActive = active;
    this.refreshMusic();
  }

  playEffect(name: EffectName) {
    if (!this.effectsEnabled) return;

    const context = this.ensureContext();
    const effectsGain = this.effectsGain;
    if (!context || !effectsGain) return;
    if (context.state === 'suspended') {
      context.resume().catch(() => undefined);
    }

    if (name === 'step') {
      const now = performance.now();
      if (now - this.lastStepAt < 75) return;
      this.lastStepAt = now;
    }

    const start = context.currentTime + 0.01;

    switch (name) {
      case 'select':
        this.playTone({ freq: 620, duration: 0.08, type: 'triangle', gain: 0.08, start, output: effectsGain });
        this.playTone({ freq: 930, duration: 0.11, type: 'sine', gain: 0.04, start: start + 0.025, output: effectsGain });
        break;
      case 'step':
        this.playTone({ freq: 220, duration: 0.06, type: 'triangle', gain: 0.04, start, output: effectsGain });
        this.playTone({ freq: 330, duration: 0.04, type: 'sine', gain: 0.018, start: start + 0.01, output: effectsGain });
        break;
      case 'enterBoard':
        this.playTone({ freq: 392, duration: 0.12, type: 'triangle', gain: 0.05, start, output: effectsGain });
        this.playTone({ freq: 523.25, duration: 0.16, type: 'sine', gain: 0.04, start: start + 0.04, output: effectsGain });
        break;
      case 'safe':
        this.playTone({ freq: 587.33, duration: 0.16, type: 'sine', gain: 0.04, start, output: effectsGain });
        this.playTone({ freq: 880, duration: 0.2, type: 'triangle', gain: 0.03, start: start + 0.05, output: effectsGain });
        break;
      case 'finish':
        this.playTone({ freq: 523.25, duration: 0.16, type: 'triangle', gain: 0.06, start, output: effectsGain });
        this.playTone({ freq: 659.25, duration: 0.2, type: 'sine', gain: 0.05, start: start + 0.05, output: effectsGain });
        this.playTone({ freq: 783.99, duration: 0.28, type: 'triangle', gain: 0.045, start: start + 0.11, output: effectsGain });
        break;
      case 'dice':
      case 'diceRoll':
        this.playDiceRollSound({ start, output: effectsGain });
        break;
      case 'diceTap':
        this.playDiceTapSound({ start, output: effectsGain });
        break;
      case 'six':
        this.playTone({ freq: 440, duration: 0.11, type: 'triangle', gain: 0.045, start, output: effectsGain });
        this.playTone({ freq: 659.25, duration: 0.15, type: 'sine', gain: 0.04, start: start + 0.05, output: effectsGain });
        this.playTone({ freq: 880, duration: 0.22, type: 'triangle', gain: 0.035, start: start + 0.11, output: effectsGain });
        break;
      case 'capture':
        this.playTone({ freq: 196, duration: 0.08, type: 'triangle', gain: 0.05, start, output: effectsGain });
        this.playSweep({ from: 280, to: 120, duration: 0.18, type: 'sawtooth', gain: 0.035, start, output: effectsGain });
        this.playNoise({ duration: 0.09, gain: 0.02, start: start + 0.02, output: effectsGain, lowpass: 900 });
        break;
      case 'turn':
        this.playTone({ freq: 349.23, duration: 0.12, type: 'sine', gain: 0.03, start, output: effectsGain });
        this.playTone({ freq: 523.25, duration: 0.18, type: 'triangle', gain: 0.028, start: start + 0.04, output: effectsGain });
        break;
      case 'winner':
        this.playTone({ freq: 392, duration: 0.18, type: 'triangle', gain: 0.055, start, output: effectsGain });
        this.playTone({ freq: 523.25, duration: 0.2, type: 'sine', gain: 0.05, start: start + 0.11, output: effectsGain });
        this.playTone({ freq: 659.25, duration: 0.26, type: 'triangle', gain: 0.048, start: start + 0.22, output: effectsGain });
        this.playTone({ freq: 783.99, duration: 0.34, type: 'sine', gain: 0.04, start: start + 0.34, output: effectsGain });
        break;
    }
  }

  private refreshMusic() {
    const context = this.ensureContext();
    if (!context || !this.musicGain) return;

    if (!this.gameplayActive || !this.musicEnabled) {
      if (this.musicIntervalId !== null) {
        window.clearInterval(this.musicIntervalId);
        this.musicIntervalId = null;
      }
      return;
    }

    if (this.musicIntervalId !== null) return;

    this.scheduleMusicPhrase();
    this.musicIntervalId = window.setInterval(() => {
      this.scheduleMusicPhrase();
    }, 3200);
  }

  private scheduleMusicPhrase() {
    const context = this.ensureContext();
    const musicGain = this.musicGain;
    if (!context || !musicGain || context.state === 'suspended') return;

    const phraseStart = context.currentTime + 0.04;
    const roots = [196, 220, 174.61, 246.94];
    const padOffsets = [
      [0, 7, 12],
      [0, 5, 12],
      [0, 3, 10],
      [0, 7, 14],
    ];
    const melodyOffsets = [
      [7, 9, 12, 9, 7, 5],
      [5, 7, 9, 7, 5, 4],
      [3, 5, 7, 10, 7, 5],
      [7, 9, 12, 14, 12, 9],
    ];
    const root = roots[this.musicStep % roots.length];
    const pad = padOffsets[this.musicStep % padOffsets.length];
    const melody = melodyOffsets[this.musicStep % melodyOffsets.length];

    pad.forEach((offset, index) => {
      this.playTone({
        freq: root * Math.pow(2, offset / 12),
        duration: 1.8,
        type: 'triangle',
        gain: 0.015,
        start: phraseStart + index * 0.03,
        output: musicGain,
      });
      this.playSweep({
        from: root * Math.pow(2, offset / 12) * 0.998,
        to: root * Math.pow(2, offset / 12) * 1.002,
        duration: 1.8,
        type: 'sine',
        gain: 0.008,
        start: phraseStart + index * 0.03,
        output: musicGain,
      });
    });

    melody.forEach((offset, index) => {
      const frequency = root * Math.pow(2, offset / 12);
      this.playTone({
        freq: frequency,
        duration: index === melody.length - 1 ? 0.48 : 0.26,
        type: 'sine',
        gain: 0.018,
        start: phraseStart + 0.24 + index * 0.42,
        output: musicGain,
      });
    });

    [0, 1.1, 2.2].forEach((beat) => {
      this.playTone({
        freq: root / 2,
        duration: 0.52,
        type: 'triangle',
        gain: 0.022,
        start: phraseStart + beat,
        output: musicGain,
      });
    });

    this.playNoise({
      duration: 2.2,
      gain: 0.0035,
      start: phraseStart,
      output: musicGain,
      highpass: 1800,
      lowpass: 4200,
    });

    this.musicStep += 1;
  }

  private playDiceTapSound({
    start,
    output,
  }: {
    start: number;
    output: GainNode;
  }) {
    this.playNoise({
      duration: 0.05,
      gain: 0.021,
      start,
      output,
      highpass: 700,
      lowpass: 4200,
      attack: 0.003,
    });
    this.playTransientTone({
      freq: 230,
      duration: 0.07,
      type: 'triangle',
      gain: 0.03,
      start: start + 0.001,
      output,
    });
    this.playTransientTone({
      freq: 540,
      duration: 0.05,
      type: 'triangle',
      gain: 0.012,
      start: start + 0.003,
      output,
    });
    this.playTransientTone({
      freq: 185,
      duration: 0.06,
      type: 'triangle',
      gain: 0.02,
      start: start + 0.025,
      output,
    });
  }

  private playDiceRollSound({
    start,
    output,
  }: {
    start: number;
    output: GainNode;
  }) {
    const hits = [0, 0.05, 0.11, 0.17, 0.24, 0.31];
    hits.forEach((offset, index) => {
      const damping = 1 - index * 0.09;
      this.playNoise({
        duration: 0.055 + Math.random() * 0.03,
        gain: (0.023 + Math.random() * 0.004) * damping,
        start: start + offset,
        output,
        highpass: 520,
        lowpass: 4300,
        attack: 0.002,
      });
      this.playTransientTone({
        freq: 170 + Math.random() * 80,
        duration: 0.075,
        type: 'triangle',
        gain: (0.022 + Math.random() * 0.006) * damping,
        start: start + offset + 0.002,
        output,
      });
      this.playTransientTone({
        freq: 510 + Math.random() * 160,
        duration: 0.045,
        type: 'triangle',
        gain: (0.008 + Math.random() * 0.003) * damping,
        start: start + offset + 0.004,
        output,
      });
    });

    this.playNoise({
      duration: 0.08,
      gain: 0.016,
      start: start + 0.39,
      output,
      highpass: 380,
      lowpass: 2600,
      attack: 0.003,
    });
    this.playTransientTone({
      freq: 150,
      duration: 0.11,
      type: 'triangle',
      gain: 0.024,
      start: start + 0.39,
      output,
    });
  }

  private playTransientTone({
    freq,
    duration,
    type,
    gain,
    start,
    output,
  }: {
    freq: number;
    duration: number;
    type: OscillatorType;
    gain: number;
    start: number;
    output: GainNode;
  }) {
    const context = this.ensureContext();
    if (!context) return;

    const oscillator = context.createOscillator();
    const gainNode = context.createGain();

    oscillator.type = type;
    oscillator.frequency.setValueAtTime(freq, start);

    gainNode.gain.setValueAtTime(0.0001, start);
    gainNode.gain.linearRampToValueAtTime(gain, start + 0.003);
    gainNode.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    oscillator.connect(gainNode);
    gainNode.connect(output);

    oscillator.start(start);
    oscillator.stop(start + duration + 0.02);
  }

  private playTone({
    freq,
    duration,
    type,
    gain,
    start,
    output,
  }: {
    freq: number;
    duration: number;
    type: OscillatorType;
    gain: number;
    start: number;
    output: GainNode;
  }) {
    const context = this.ensureContext();
    if (!context) return;

    const oscillator = context.createOscillator();
    const gainNode = context.createGain();

    oscillator.type = type;
    oscillator.frequency.setValueAtTime(freq, start);

    gainNode.gain.setValueAtTime(0.0001, start);
    gainNode.gain.exponentialRampToValueAtTime(gain, start + 0.02);
    gainNode.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    oscillator.connect(gainNode);
    gainNode.connect(output);

    oscillator.start(start);
    oscillator.stop(start + duration + 0.04);
  }

  private playSweep({
    from,
    to,
    duration,
    type,
    gain,
    start,
    output,
  }: {
    from: number;
    to: number;
    duration: number;
    type: OscillatorType;
    gain: number;
    start: number;
    output: GainNode;
  }) {
    const context = this.ensureContext();
    if (!context) return;

    const oscillator = context.createOscillator();
    const gainNode = context.createGain();

    oscillator.type = type;
    oscillator.frequency.setValueAtTime(from, start);
    oscillator.frequency.exponentialRampToValueAtTime(Math.max(0.001, to), start + duration);

    gainNode.gain.setValueAtTime(0.0001, start);
    gainNode.gain.exponentialRampToValueAtTime(gain, start + 0.02);
    gainNode.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    oscillator.connect(gainNode);
    gainNode.connect(output);

    oscillator.start(start);
    oscillator.stop(start + duration + 0.04);
  }

  private playNoise({
    duration,
    gain,
    start,
    output,
    highpass,
    lowpass,
    attack = 0.02,
  }: {
    duration: number;
    gain: number;
    start: number;
    output: GainNode;
    highpass?: number;
    lowpass?: number;
    attack?: number;
  }) {
    const context = this.ensureContext();
    if (!context) return;

    const frameCount = Math.max(1, Math.ceil(context.sampleRate * duration));
    const buffer = context.createBuffer(1, frameCount, context.sampleRate);
    const channel = buffer.getChannelData(0);

    for (let i = 0; i < frameCount; i += 1) {
      channel[i] = (Math.random() * 2 - 1) * (1 - i / frameCount);
    }

    const source = context.createBufferSource();
    const gainNode = context.createGain();
    let lastNode: AudioNode = source;

    source.buffer = buffer;

    if (highpass) {
      const filter = context.createBiquadFilter();
      filter.type = 'highpass';
      filter.frequency.setValueAtTime(highpass, start);
      lastNode.connect(filter);
      lastNode = filter;
    }

    if (lowpass) {
      const filter = context.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(lowpass, start);
      lastNode.connect(filter);
      lastNode = filter;
    }

    gainNode.gain.setValueAtTime(0.0001, start);
    gainNode.gain.exponentialRampToValueAtTime(gain, start + attack);
    gainNode.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    lastNode.connect(gainNode);
    gainNode.connect(output);

    source.start(start);
    source.stop(start + duration + 0.04);
  }
}

export const gameAudioEngine = new GameAudioEngine();
