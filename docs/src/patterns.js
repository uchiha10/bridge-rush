/**
 * patterns.js — Libreria di schemi curati per i livelli.
 *
 * Dal livello 2 il generatore sceglie gli ostacoli da questi schemi invece che
 * dalla vecchia sequenza fissa. Ogni schema mescola pannelli, barili e orde in
 * un ordine preciso; `focus` dice quale ostacolo pesa di più e `opening` marca
 * le aperture sicure. `selectPattern` applica i vincoli anti-ripetizione:
 *  - il primo schema è un'apertura (pannello per primo, mai un'orda);
 *  - lo schema successivo non ha lo stesso `focus` del precedente, così due
 *    schemi di sole orde o di soli barili non si sommano;
 *  - non si ripropone uno schema usato nelle ultime `avoidRecent` scelte;
 *  - non si attaccano due ostacoli uguali tra la fine di uno schema e l'inizio
 *    del successivo;
 *  - si preferisce uno schema non ancora usato nel livello;
 *  - prima di `hordeFocusFromLevel` niente schemi con focus orde, per non
 *    sommare tre orde ai primi livelli con pochi soldati.
 * Il livello 1 non passa da qui: mantiene la sua sequenza fissa.
 */
import { CONFIG } from './config.js';
import { pick } from './utils.js';

/**
 * Schemi curati (4 ostacoli ciascuno). In tutto la libreria ha lo stesso
 * numero di pannelli, barili e orde (16 per tipo), così la composizione media
 * del livello resta simile a prima. Dentro ogni schema non ci sono due
 * ostacoli uguali di fila.
 */
export const PATTERNS = [
  // Focus pannelli: scelte ravvicinate.
  { id: 'bivio', focus: 'panel', opening: true, steps: ['panel', 'barrel', 'panel', 'horde'] },
  { id: 'sosta', focus: 'panel', opening: true, steps: ['panel', 'horde', 'panel', 'barrel'] },
  { id: 'incrocio', focus: 'panel', steps: ['horde', 'panel', 'barrel', 'panel'] },
  { id: 'biforcazione', focus: 'panel', steps: ['barrel', 'panel', 'horde', 'panel'] },
  // Focus barili: ostacoli da schivare o abbattere in fretta.
  { id: 'passaggio', focus: 'barrel', opening: true, steps: ['panel', 'barrel', 'horde', 'barrel'] },
  { id: 'strettoia', focus: 'barrel', steps: ['barrel', 'panel', 'barrel', 'horde'] },
  { id: 'corsia', focus: 'barrel', steps: ['horde', 'barrel', 'panel', 'barrel'] },
  { id: 'sbarramento', focus: 'barrel', steps: ['barrel', 'horde', 'barrel', 'panel'] },
  // Focus orde: pressione e Corridori da fermare.
  { id: 'pressione', focus: 'horde', steps: ['horde', 'panel', 'horde', 'barrel'] },
  { id: 'assalto', focus: 'horde', steps: ['panel', 'horde', 'barrel', 'horde'] },
  { id: 'onda', focus: 'horde', steps: ['barrel', 'horde', 'panel', 'horde'] },
  { id: 'accerchiamento', focus: 'horde', steps: ['horde', 'barrel', 'horde', 'panel'] },
];

/**
 * Sceglie il prossimo schema. `history` contiene gli id già scelti nel livello
 * (dal più vecchio al più recente); `lastType` è l'ultimo ostacolo piazzato.
 * Le liste di candidati vanno dalla più vincolata alla più permissiva: si usa
 * la prima non vuota, così i vincoli cedono solo se non c'è alternativa.
 */
export function selectPattern({
  history = [],
  lastType = null,
  rng,
  library = PATTERNS,
  level = Infinity,
}) {
  const recent = history.slice(-CONFIG.patterns.avoidRecent);
  const lastId = history[history.length - 1];
  const lastFocus = library.find((pattern) => pattern.id === lastId)?.focus ?? null;

  const openingOk = (pattern) => lastType !== null || pattern.opening === true;
  const focusOk = (pattern) => !pattern.focus || !lastFocus || pattern.focus !== lastFocus;
  const recentOk = (pattern) => !recent.includes(pattern.id);
  const boundaryOk = (pattern) => lastType === null || pattern.steps[0] !== lastType;
  const fresh = (pattern) => !history.includes(pattern.id);

  const eligible = library.filter(
    (pattern) =>
      pattern.focus !== 'horde' || level >= CONFIG.patterns.hordeFocusFromLevel
  );
  const selectable = eligible.length > 0 ? eligible : library;
  const take = (...rules) =>
    selectable.filter((pattern) => rules.every((rule) => rule(pattern)));
  const pools = [
    take(openingOk, focusOk, recentOk, boundaryOk, fresh),
    take(openingOk, focusOk, recentOk, boundaryOk),
    take(focusOk, recentOk, boundaryOk),
    take(recentOk, boundaryOk),
    take(recentOk),
    selectable,
  ];
  const candidates = pools.find((pool) => pool.length > 0) ?? selectable;
  return pick(rng, candidates);
}
