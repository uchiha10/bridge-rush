/**
 * storage.js — Poche cose che sopravvivono alla sessione: record, mute,
 * qualità grafica e la run in corso.
 *
 * `localStorage` può non esserci (navigazione privata, iframe con restrizioni,
 * ambiente di test): ogni accesso è protetto e in caso di errore si torna ai
 * valori di default, senza rompere l'avvio del gioco.
 */
const BEST_KEY = 'bridgeRush.best';
const MUTED_KEY = 'bridgeRush.muted';
const QUALITY_KEY = 'bridgeRush.quality';
const RUN_KEY = 'bridgeRush.run';

/** Livelli di qualità grafica accettati (le chiavi di CONFIG.graphics). */
const QUALITY_LEVELS = ['low', 'medium', 'high'];

const store = () => {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
};

const read = (key) => {
  try {
    return store()?.getItem(key) ?? null;
  } catch {
    return null;
  }
};

const write = (key, value) => {
  try {
    store()?.setItem(key, value);
  } catch {
    /* quota piena o storage negato: il gioco continua, si perde solo il record */
  }
};

/** Miglior livello raggiunto (0 = nessuna run ancora conclusa). */
export function readBest() {
  try {
    const raw = JSON.parse(read(BEST_KEY) ?? 'null');
    if (!raw || typeof raw !== 'object') return { level: 0, soldiers: 0 };

    return {
      level: Math.max(0, Math.floor(Number(raw.level) || 0)),
      soldiers: Math.max(0, Math.floor(Number(raw.soldiers) || 0)),
    };
  } catch {
    return { level: 0, soldiers: 0 };
  }
}

export function writeBest(best) {
  write(
    BEST_KEY,
    JSON.stringify({
      level: Math.max(0, Math.floor(best?.level ?? 0)),
      soldiers: Math.max(0, Math.floor(best?.soldiers ?? 0)),
    })
  );
}

/**
 * Run in corso, come checkpoint di inizio livello: numero, folla con cui si è
 * partiti e reliquie raccolte. La scena 3D non si salva, quindi si riparte
 * dall'inizio del livello e non a metà ponte. null = nessuna run da riprendere.
 */
export function readRun() {
  try {
    const raw = JSON.parse(read(RUN_KEY) ?? 'null');
    if (!raw || typeof raw !== 'object') return null;

    const level = Math.floor(Number(raw.level));
    const crowd = Math.floor(Number(raw.crowd));
    if (!Number.isFinite(level) || level < 1) return null;
    if (!Number.isFinite(crowd) || crowd < 1) return null;

    const relics = Array.isArray(raw.relics)
      ? raw.relics.filter((id) => typeof id === 'string')
      : [];

    return { level, crowd, relics };
  } catch {
    return null;
  }
}

export function writeRun({ level, crowd, relics = [] }) {
  write(RUN_KEY, JSON.stringify({ level, crowd, relics }));
}

/** Run finita (game over o nuova partita): non c'è più niente da riprendere. */
export function clearRun() {
  try {
    store()?.removeItem(RUN_KEY);
  } catch {
    /* storage negato: al massimo resta un checkpoint vecchio */
  }
}

/** Il mute è una preferenza, non un record: resta anche cambiando partita. */
export function readMuted() {
  return read(MUTED_KEY) === '1';
}

export function writeMuted(muted) {
  write(MUTED_KEY, muted ? '1' : '0');
}

/** Qualità grafica scelta nelle opzioni: 'high' se non c'è o non è valida. */
export function readQuality() {
  const value = read(QUALITY_KEY);
  return QUALITY_LEVELS.includes(value) ? value : 'high';
}

export function writeQuality(quality) {
  if (QUALITY_LEVELS.includes(quality)) write(QUALITY_KEY, quality);
}
