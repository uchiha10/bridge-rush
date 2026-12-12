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
const LAST_ERROR_KEY = 'bridgeRush.lastError';
// Tetto al testo dell'errore: uno stack lunghissimo non deve riempire lo storage.
const LAST_ERROR_MAX = 4000;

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

const remove = (key) => {
  try {
    store()?.removeItem(key);
  } catch {
    /* storage negato: al massimo resta il valore vecchio */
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
 * Run in corso, come checkpoint: livello, folla, reliquie, punto del ponte (`z`,
 * 0 = via), scudi ancora carichi (`shield`, null = salvataggio vecchio, che
 * riparte con tutti quelli delle reliquie) e `won` (livello già vinto: alla
 * ripresa si rivede la schermata di vittoria). La scena 3D non si salva: si
 * ricostruisce il livello e si riporta la folla al punto salvato.
 * null = nessuna run da riprendere.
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
    const savedZ = Number(raw.z);
    const shields = Number(raw.shield);
    // Scudi assenti (salvataggio vecchio) o impossibili: null, cioè le cariche
    // piene delle reliquie.
    const shield = raw.shield == null || !(shields >= 0) ? null : Math.floor(shields);

    return {
      level,
      crowd,
      relics,
      z: Number.isFinite(savedZ) && savedZ > 0 ? savedZ : 0,
      shield,
      won: raw.won === true,
    };
  } catch {
    return null;
  }
}

/**
 * Ordine di avanzamento di due checkpoint: positivo se `a` è più avanti di `b`.
 * Contano livello, livello già vinto e punto del ponte, in quest'ordine: chi ha
 * più reliquie o più soldati non è "più avanti".
 */
function compareRuns(a, b) {
  if (a.level !== b.level) return a.level - b.level;
  if (a.won !== b.won) return a.won ? 1 : -1;
  return a.z - b.z;
}

/**
 * Scrive il checkpoint della run. Se ne esiste già uno più avanti resta lui:
 * due schede aperte sullo stesso gioco scrivono lo stesso salvataggio ogni due
 * secondi, e senza confronto vinceva chi scriveva per ultimo, anche se era
 * rimasto indietro (o era appena ripartito dal via). A parità di avanzamento
 * vince il più recente, così folla, reliquie e scudi si aggiornano lo stesso.
 */
export function writeRun({ level, crowd, relics = [], z = 0, shield = 0, won = false }) {
  const next = { level, crowd, relics, z, shield, won };
  const current = readRun();
  if (current && compareRuns(current, next) > 0) return;
  write(RUN_KEY, JSON.stringify(next));
}

/**
 * Run finita: non c'è più niente da riprendere. Senza argomenti cancella
 * sempre (nuova partita). Con `state` (livello e punto del ponte di chi è
 * morto) cancella solo se il checkpoint salvato non è più avanti: il game over
 * di una scheda non deve buttare il salvataggio di un'altra scheda andata
 * oltre.
 */
export function clearRun(state = null) {
  if (state) {
    const current = readRun();
    const dead = { level: state.level, won: false, z: state.z };
    if (current && compareRuns(current, dead) > 0) return;
  }

  remove(RUN_KEY);
}

/**
 * Ultimo errore mostrato dallo scudo (vedi errors.js). Sul telefono la console
 * non c'è: dopo una ricarica il menu lo rilegge da qui, così si può copiare.
 */
export function readLastError() {
  const text = read(LAST_ERROR_KEY);
  return text ? text.slice(0, LAST_ERROR_MAX) : null;
}

/** Testo vuoto o non testuale non si salva: il menu non ha niente da mostrare. */
export function writeLastError(text) {
  if (typeof text === 'string' && text) write(LAST_ERROR_KEY, text.slice(0, LAST_ERROR_MAX));
}

/** Cancella l'errore salvato: il menu smette di proporre "Ultimo errore". */
export function clearLastError() {
  remove(LAST_ERROR_KEY);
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
