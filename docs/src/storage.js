/**
 * storage.js — Poche cose che sopravvivono alla sessione: record, stelle e
 * carico dei livelli vinti, mute, qualità grafica e la run in corso.
 *
 * `localStorage` può non esserci (navigazione privata, iframe con restrizioni,
 * ambiente di test): ogni accesso è protetto e in caso di errore si torna ai
 * valori di default, senza rompere l'avvio del gioco.
 */
import { CONFIG } from './config.js';

const BEST_KEY = 'bridgeRush.best';
const MUTED_KEY = 'bridgeRush.muted';
const QUALITY_KEY = 'bridgeRush.quality';
const QUALITY_MANUAL_KEY = 'bridgeRush.qualityManual';
const RUN_KEY = 'bridgeRush.run';
const LEVELS_KEY = 'bridgeRush.levels';
/** Cause di perdita che il riepilogo di fine run conta (vedi Game.countLoss). */
export const LOSS_CAUSES = ['barile', 'orda', 'boss', 'pannello', 'patto', 'crollo'];
const LAST_ERROR_KEY = 'bridgeRush.lastError';
// Righe del pannello: su un 360×640 il testo ha 267 px (42vh) e ogni riga 17,25
// px, quindi 15. Se ne usano 13, così restano due righe di margine e un
// carattere più alto o un a capo in più non fanno scorrere il pannello.
const ROWS_MAX = 13;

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
      // Punti: 0 anche per i record scritti prima del punteggio.
      score: Math.max(0, Math.floor(Number(raw.score) || 0)),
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
      score: Math.max(0, Math.floor(best?.score ?? 0)),
    })
  );
}

/** Carico ripulito: folla tra 1 e maxCount, reliquie solo con id di testo. */
function cleanLoadout(value) {
  const crowd = Math.floor(Number(value?.crowd));
  return {
    crowd:
      Number.isFinite(crowd) && crowd >= 1
        ? Math.min(CONFIG.crowd.maxCount, crowd)
        : CONFIG.crowd.startCount,
    relics: Array.isArray(value?.relics)
      ? value.relics.filter((id) => typeof id === 'string')
      : [],
  };
}

/**
 * Stelle per livello e carico con cui si è vinto il livello (folla iniziale e
 * reliquie di inizio livello): servono a rigiocare un livello già vinto con la
 * stessa partenza. Dati assenti o rotti tornano vuoti, i livelli fuori dalla run
 * e i valori impossibili si scartano.
 */
export function readLevels() {
  const empty = { stars: {}, loadouts: {} };
  try {
    const raw = JSON.parse(read(LEVELS_KEY) ?? 'null');
    if (!raw || typeof raw !== 'object') return empty;
    const maxLevel = CONFIG.scoring.finalLevel;

    for (const [key, value] of Object.entries(raw.stars && typeof raw.stars === 'object' ? raw.stars : {})) {
      const level = Math.floor(Number(key));
      const stars = Math.floor(Number(value));
      if (!Number.isFinite(level) || level < 1 || level > maxLevel) continue;
      if (!Number.isFinite(stars) || stars < 1) continue;
      empty.stars[level] = Math.min(CONFIG.scoring.maxStars, stars);
    }

    for (const [key, value] of Object.entries(raw.loadouts && typeof raw.loadouts === 'object' ? raw.loadouts : {})) {
      const level = Math.floor(Number(key));
      if (!Number.isFinite(level) || level < 1 || level > maxLevel || !value || typeof value !== 'object') continue;
      empty.loadouts[level] = cleanLoadout(value);
    }
    return empty;
  } catch {
    return empty;
  }
}

/** Carico salvato per rigiocare il livello, oppure null se non c'è. */
export function readLevelLoadout(level) {
  const number = Math.floor(Number(level));
  if (!Number.isFinite(number) || number < 1) return null;
  return readLevels().loadouts[number] ?? null;
}

/**
 * Registra la vittoria di un livello: tiene il massimo di stelle e aggiorna il
 * carico per rigiocarlo. Restituisce i dati aggiornati (vedi readLevels).
 */
export function writeLevelResult(level, stars, loadout = null) {
  const data = readLevels();
  const number = Math.floor(Number(level));
  const count = Math.floor(Number(stars));
  if (!Number.isFinite(number) || number < 1 || number > CONFIG.scoring.finalLevel) return data;
  if (!Number.isFinite(count) || count < 1) return data;

  data.stars[number] = Math.max(
    data.stars[number] ?? 0,
    Math.min(CONFIG.scoring.maxStars, count)
  );
  if (loadout) data.loadouts[number] = cleanLoadout(loadout);
  write(LEVELS_KEY, JSON.stringify(data));
  return data;
}

/**
 * Perdite per causa salvate: solo numeri interi sopra zero, e solo le voci
 * note. Un salvataggio vecchio non le ha, quindi partono tutte da zero.
 */
function readLosses(saved) {
  const losses = {};
  for (const cause of LOSS_CAUSES) {
    const count = Math.floor(Number(saved?.[cause]));
    losses[cause] = Number.isFinite(count) && count > 0 ? count : 0;
  }
  return losses;
}

/**
 * Punti minimi di un checkpoint scritto prima della v54: quel salvataggio non
 * aveva `score`, e chi riprendeva da metà run vedeva 0 punti come se non avesse
 * mai vinto un livello. Si contano i livelli già vinti con un solo soldato e
 * nessuna reliquia: il minimo che quella run aveva per forza, non un numero
 * inventato.
 */
function scoreFloor(level, won) {
  // Livelli già chiusi: il corrente conta solo se è vinto.
  const past = level - (won ? 0 : 1);
  const { soldier, level: step } = CONFIG.scoring;
  // Somma dei livelli 1…past: soldati e livello di ogni vittoria.
  return past * soldier + (step * past * (past + 1)) / 2;
}

/**
 * Run in corso, come checkpoint: livello, folla, reliquie, punto del ponte (`z`,
 * 0 = via), scudi ancora carichi (`shield`, null = salvataggio vecchio, che
 * riparte con tutti quelli delle reliquie), penalità di velocità dei pannelli
 * a rischio (`slow`, 1 = nessuna), soldati persi per causa nella run
 * (`lost`) e nel livello in corso (`levelLost`), più
 * `won` (livello già vinto: alla ripresa si rivede la schermata di vittoria).
 * La scena 3D non si salva: si ricostruisce il livello e si riporta la folla al
 * punto salvato.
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
    // Inizio del livello (folla e reliquie prima della partita nel livello):
    // serve a salvare il carico del livello vinto anche dopo una ripresa.
    // `null` = checkpoint vecchio che non lo aveva.
    const startCrowdRaw = Math.floor(Number(raw.startCrowd));
    const startCrowd = raw.startCrowd != null && Number.isFinite(startCrowdRaw) && startCrowdRaw >= 1 ? startCrowdRaw : null;
    const startRelics = Array.isArray(raw.startRelics)
      ? raw.startRelics.filter((id) => typeof id === 'string')
      : null;
    // Stelle del tentativo vinto: servono a mostrare sulla schermata di
    // vittoria dopo una ricarica lo stesso voto, non il massimo del livello.
    const savedStars = Math.floor(Number(raw.stars));
    const stars =
      savedStars >= 1 ? Math.min(CONFIG.scoring.maxStars, savedStars) : 0;
    // `null` (salvataggio vecchio) resta `NaN`: con `Number()` diventerebbe 0,
    // cioè "non ho punti" invece di "non li so".
    const savedScore = raw.score == null ? NaN : Math.floor(Number(raw.score));
    const won = raw.won === true;
    // Scudi assenti (salvataggio vecchio) o impossibili: null, cioè le cariche
    // piene delle reliquie.
    const shield = raw.shield == null || !(shields >= 0) ? null : Math.floor(shields);
    const savedSlow = Number(raw.slow);
    const slow =
      Number.isFinite(savedSlow) && savedSlow > 0
        ? Math.min(1, Math.max(CONFIG.panels.risk.minSpeedMul, savedSlow))
        : 1;

    return {
      level,
      crowd,
      relics,
      z: Number.isFinite(savedZ) && savedZ > 0 ? savedZ : 0,
      shield,
      slow,
      // Punteggio rotto, negativo o assente (checkpoint vecchio): si riparte dal
      // minimo dei livelli vinti.
      score: Number.isFinite(savedScore) && savedScore >= 0 ? savedScore : scoreFloor(level, won),
      lost: readLosses(raw.lost),
      levelLost: readLosses(raw.levelLost),
      startCrowd,
      startRelics,
      stars,
      won,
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
export function writeRun({
  level,
  crowd,
  relics = [],
  z = 0,
  shield = 0,
  slow = 1,
  score = 0,
  lost = {},
  levelLost = {},
  startCrowd = null,
  startRelics = [],
  stars = 0,
  won = false,
}) {
  const next = {
    level,
    crowd,
    relics,
    z,
    shield,
    slow,
    score,
    lost,
    levelLost,
    startCrowd: Number.isFinite(startCrowd) && startCrowd >= 1 ? Math.floor(startCrowd) : null,
    startRelics: Array.isArray(startRelics)
      ? startRelics.filter((id) => typeof id === 'string')
      : [],
    stars: Math.min(CONFIG.scoring.maxStars, Math.max(0, Math.floor(Number(stars)) || 0)),
    won,
  };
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
  return read(LAST_ERROR_KEY) || null;
}

/**
 * Cartella della pagina, con lo slash finale: quello che si può togliere dai
 * percorsi dello stack (`https://host/bridge-rush/`). Vuota se non c'è `location`.
 */
function pageBase() {
  const url = globalThis.location;
  if (!url) return '';
  return `${url.origin}${url.pathname.slice(0, url.pathname.lastIndexOf('/') + 1)}`;
}

/**
 * Accorcia i percorsi dello stack togliendo l'origine della pagina: su un 360×640
 * una riga con l'indirizzo intero va a capo e il pannello scorre, mentre
 * `./src/game.js:301:13` sta in una riga sola.
 */
export function shortenPaths(text, base = pageBase()) {
  return base ? text.split(base).join('./') : text;
}

// Caratteri che stanno in una riga del pannello su un 360×640: il riquadro ha
// 250 px e ogni carattere monospazio 6,3, quindi 39; si sta a 34 per margine.
const LINE_MAX = 34;

/** Quante righe di pannello occupa una riga di testo. */
function rowsOf(line) {
  return Math.max(1, Math.ceil(line.length / LINE_MAX));
}

/**
 * "funzione percorso:riga:colonna", corta abbastanza da non andare a capo. Se
 * la funzione è lunga si tiene la posizione, che dice dove si è rotto; se non
 * basta nemmeno quella si taglia.
 */
function compact(name, where) {
  const full = [name, where].filter(Boolean).join(' ');
  if (full.length <= LINE_MAX) return full;
  if (where && where.length <= LINE_MAX) return where;
  return `${full.slice(0, LINE_MAX - 1)}…`;
}

/**
 * Riga di stack compatta, nei due formati che capitano: Chrome e Android
 * scrivono `    at funzione (percorso:riga:colonna)`, Safari su iPhone
 * `funzione@percorso:riga:colonna`. Il messaggio non si tocca: è la parte che
 * dice cosa si è rotto.
 */
function compactFrame(line) {
  const chrome = /^\s+at (.+?)(?: \((.+)\))?$/.exec(line);
  if (chrome) return compact(chrome[1], chrome[2] ?? '');

  const at = line.lastIndexOf('@');
  const where = line.slice(at + 1);
  if (at >= 0 && /:\d+(:\d+)?$/.test(where)) return compact(line.slice(0, at), where);

  return line;
}

/** Ogni riga di stack ridotta a una riga di pannello; il resto resta com'è. */
export function compactStack(text) {
  return text.split('\n').map(compactFrame).join('\n');
}

/**
 * Tiene le righe che stanno nel pannello e dice quante ne restano fuori. Conta
 * le righe di pannello, non quelle di testo: un messaggio lungo va a capo e
 * occupa più righe, e allora si tiene meno stack, che è la parte ripetitiva.
 */
function cutErrorText(text) {
  const lines = text.split('\n');
  const kept = [];
  let rows = 0;

  for (const line of lines) {
    // Se restano righe fuori serve una riga per il conteggio.
    const reserve = kept.length + 1 < lines.length ? 1 : 0;
    const room = ROWS_MAX - rows - reserve;
    const cost = rowsOf(line);
    if (cost > room) {
      // Riga più grande dello spazio che resta: si tiene quello che ci sta.
      if (room > 0) kept.push(`${line.slice(0, room * LINE_MAX - 1)}…`);
      break;
    }
    kept.push(line);
    rows += cost;
  }

  const dropped = lines.length - kept.length;
  return dropped ? `${kept.join('\n')}\n  … altre ${dropped} righe` : kept.join('\n');
}

/**
 * Il testo come lo si mostra e come lo si salva: percorsi senza origine, stack
 * compatto e solo le righe che stanno nel pannello. Pannello, copia e menu
 * dicono la stessa cosa.
 */
export function errorDisplayText(text) {
  return cutErrorText(compactStack(shortenPaths(text)));
}

/**
 * Testo vuoto o non testuale non si salva: il menu non ha niente da mostrare.
 * Ritorna il testo accorciato, che è quello da mostrare.
 */
export function writeLastError(text) {
  if (typeof text !== 'string' || !text) return null;
  const shown = errorDisplayText(text);
  write(LAST_ERROR_KEY, shown);
  return shown;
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

/** La qualità è stata scelta a mano: la discesa automatica non la tocca. */
export function readQualityPinned() {
  return read(QUALITY_MANUAL_KEY) === '1';
}

export function writeQualityPinned(pinned) {
  write(QUALITY_MANUAL_KEY, pinned ? '1' : '0');
}
