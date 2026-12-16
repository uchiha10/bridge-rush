/**
 * audio.js — Effetti sonori procedurali con la WebAudio API.
 *
 * Nessun file da caricare: ogni suono è un oscillatore o un soffio di rumore
 * con un inviluppo. Costa pochi KB e non ha problemi di formati o licenze.
 *
 * Regole:
 *  - il contesto si crea al primo gesto dell'utente (i browser bloccano
 *    l'audio prima di un tocco o di un tasto), non all'avvio;
 *  - ogni suono è protetto: se la WebAudio non c'è, il gioco continua muto;
 *  - il mute è una preferenza salvata (`storage.js`) e spegne anche la
 *    creazione del contesto, così non resta un AudioContext inutile.
 */
import { readMuted, writeMuted } from './storage.js';

/** Volume generale: i suoni brevi sembrano più forti di quanto siano. */
const MASTER_GAIN = 0.42;

export class GameAudio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.noiseBuffer = null;
    this.muted = readMuted();
    this.lastVolley = 0;
  }

  get enabled() {
    return !this.muted;
  }

  /** Primo gesto dell'utente: qui si può creare (o sbloccare) il contesto. */
  unlock() {
    if (this.muted) return;
    const ctx = this.ensure();
    if (ctx?.state === 'suspended') ctx.resume().catch(() => {});
  }

  ensure() {
    if (this.ctx) return this.ctx;

    try {
      const Context = window.AudioContext || window.webkitAudioContext;
      if (!Context) return null;

      this.ctx = new Context();
      this.master = this.ctx.createGain();
      this.master.gain.value = MASTER_GAIN;
      this.master.connect(this.ctx.destination);
      return this.ctx;
    } catch {
      this.ctx = null;
      return null;
    }
  }

  /** Rumore bianco riusato da tutti i suoni che ne hanno bisogno. */
  noise() {
    if (this.noiseBuffer) return this.noiseBuffer;

    const ctx = this.ensure();
    if (!ctx) return null;

    const length = Math.round(ctx.sampleRate * 0.4);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;

    this.noiseBuffer = buffer;
    return buffer;
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    writeMuted(this.muted);
    if (this.master) {
      this.master.gain.value = this.muted ? 0 : MASTER_GAIN;
    }
    if (!this.muted) this.unlock();
    return this.muted;
  }

  toggle() {
    return this.setMuted(!this.muted);
  }

  /* ---------------------------- sintesi ---------------------------- */

  /** Nota breve con glissando: la base di quasi tutti gli effetti. */
  tone({
    from = 440,
    to = from,
    duration = 0.12,
    type = 'sine',
    gain = 0.12,
    delay = 0,
  } = {}) {
    const ctx = this.ensure();
    if (!ctx) return;

    const start = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, from), start);
    if (to !== from) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), start + duration);
    }

    // Attacco cortissimo + decadimento: senza l'attacco lo speaker "clicca".
    env.gain.setValueAtTime(0.0001, start);
    env.gain.exponentialRampToValueAtTime(gain, start + 0.012);
    env.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    osc.connect(env).connect(this.master);
    osc.start(start);
    osc.stop(start + duration + 0.03);
  }

  /** Soffio filtrato: esplosioni, colpi a terra. */
  burst({ duration = 0.22, gain = 0.3, cutoff = 900, delay = 0 } = {}) {
    const ctx = this.ensure();
    const buffer = this.noise();
    if (!ctx || !buffer) return;

    const start = ctx.currentTime + delay;
    const source = ctx.createBufferSource();
    const filter = ctx.createBiquadFilter();
    const env = ctx.createGain();

    source.buffer = buffer;
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoff, start);
    filter.frequency.exponentialRampToValueAtTime(Math.max(120, cutoff * 0.35), start + duration);

    env.gain.setValueAtTime(gain, start);
    env.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    source.connect(filter).connect(env).connect(this.master);
    source.start(start);
    source.stop(start + duration + 0.02);
  }

  /* ---------------------------- effetti ---------------------------- */

  play(name, options = {}) {
    if (this.muted) return;
    const ctx = this.ensure();
    if (!ctx) return;

    switch (name) {
      // Una salva: il volume segue quanti soldati sparano. Il limite di
      // frequenza evita che 48 colpi al secondo diventino un ronzio.
      case 'volley': {
        const now = ctx.currentTime;
        if (now - this.lastVolley < 0.11) return;
        this.lastVolley = now;
        const intensity = Math.max(0.15, Math.min(1, options.intensity ?? 0.5));
        this.tone({
          from: 220,
          to: 130,
          duration: 0.07,
          type: 'square',
          gain: 0.045 * intensity,
        });
        break;
      }
      // Danno alla folla: colpo ovattato.
      case 'damage':
        this.tone({ from: 160, to: 80, duration: 0.14, type: 'sawtooth', gain: 0.07 });
        break;
      // Barile distrutto: scoppio con soffio.
      case 'destroy':
        this.burst({ duration: 0.26, gain: 0.26, cutoff: 1400 });
        this.tone({ from: 260, to: 90, duration: 0.2, type: 'triangle', gain: 0.1 });
        break;
      // Bonus raccolto (soldati, fuoco rapido).
      case 'loot':
        this.tone({ from: 620, to: 620, duration: 0.08, type: 'triangle', gain: 0.09 });
        this.tone({ from: 930, to: 930, duration: 0.1, type: 'triangle', gain: 0.07, delay: 0.06 });
        break;
      case 'boost':
        this.tone({ from: 300, to: 980, duration: 0.26, type: 'square', gain: 0.07 });
        break;
      // Reliquia: arpeggio di tre note, il "premio" della run.
      case 'relic':
        [660, 880, 1320].forEach((freq, index) => {
          this.tone({ from: freq, to: freq, duration: 0.16, type: 'sine', gain: 0.08, delay: index * 0.07 });
        });
        break;
      // Pannello attraversato: due note, una per tipo di guadagno.
      case 'panel':
        this.tone({ from: 520, to: 780, duration: 0.12, type: 'triangle', gain: 0.07 });
        break;
      // Patto del santuario: pagare si sente.
      case 'pact':
        this.tone({ from: 220, to: 110, duration: 0.4, type: 'sawtooth', gain: 0.09 });
        break;
      // Corsia che sta per crollare: due bip brevi, come un allarme.
      case 'collapse':
        this.tone({ from: 700, to: 700, duration: 0.09, type: 'square', gain: 0.06 });
        this.tone({ from: 700, to: 700, duration: 0.09, type: 'square', gain: 0.06, delay: 0.16 });
        break;
      // Slam del boss a terra.
      case 'slam':
        this.tone({ from: 110, to: 45, duration: 0.34, type: 'sine', gain: 0.22 });
        this.burst({ duration: 0.2, gain: 0.2, cutoff: 500 });
        break;
      // Core esposto: segnale acuto, la finestra di danno.
      case 'weak':
        this.tone({ from: 1180, to: 1560, duration: 0.14, type: 'triangle', gain: 0.09 });
        break;
      case 'bossHit':
        this.tone({ from: 90, to: 60, duration: 0.18, type: 'square', gain: 0.06 });
        break;
      case 'defeat':
        [440, 330, 220, 165].forEach((freq, index) => {
          this.tone({ from: freq, to: freq * 0.92, duration: 0.3, type: 'sawtooth', gain: 0.1, delay: index * 0.12 });
        });
        break;
      case 'victory':
        [523, 659, 784, 1047].forEach((freq, index) => {
          this.tone({ from: freq, to: freq, duration: 0.3, type: 'triangle', gain: 0.09, delay: index * 0.11 });
        });
        break;
      default:
        break;
    }
  }
}
