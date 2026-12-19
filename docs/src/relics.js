/**
 * relics.js — Reliquie in stile roguelike.
 *
 * Ogni santuario (vedi shrine.js) offre tre reliquie affiancate: la folla
 * ottiene quella del piedistallo che attraversa. Le reliquie durano per tutta
 * la run, si accumulano e modificano `run`, l'insieme delle statistiche della
 * partita. Qui c'è solo il catalogo e la matematica: niente 3D e niente DOM.
 */
import { CONFIG } from './config.js';
import { pick } from './utils.js';

export const RARITIES = {
  common: {
    label: 'Comune',
    weight: 6,
    color: '#60a5fa',
    glow: '#2563eb',
    background: 'rgba(37, 99, 235, 0.94)',
  },
  rare: {
    label: 'Rara',
    weight: 3,
    color: '#c084fc',
    glow: '#7e22ce',
    background: 'rgba(126, 34, 206, 0.94)',
  },
  legendary: {
    label: 'Leggendaria',
    weight: 1,
    color: '#fbbf24',
    glow: '#b45309',
    background: 'rgba(180, 83, 9, 0.96)',
  },
};

/**
 * Catalogo. `apply(run)` modifica le statistiche della run; `chip` è il testo
 * breve mostrato nell'HUD, `effect` la descrizione estesa (tooltip e popup).
 * `short` e `shortEffect` sono solo i cartelli del santuario: devono stare
 * corti, altrimenti LabelSprite rimpicciolisce il testo fino a renderlo
 * illeggibile su uno schermo da telefono.
 */
export const RELICS = [
  {
    id: 'heavy',
    name: 'Proiettili pesanti',
    chip: 'DANNO',
    short: 'PESANTI',
    shortEffect: '+30% DANNO',
    rarity: 'common',
    effect: '+30% danno dei proiettili',
    apply(run) {
      run.damageMul *= 1.3;
    },
  },
  {
    id: 'trigger',
    name: 'Grilletto rapido',
    chip: 'RATEO',
    short: 'GRILLETTO',
    shortEffect: '+25% RATEO',
    rarity: 'common',
    effect: '+25% cadenza di tiro',
    apply(run) {
      run.fireRateMul *= 1.25;
    },
  },
  {
    id: 'boots',
    name: 'Stivali veloci',
    chip: 'VELOCITÀ',
    short: 'STIVALI',
    shortEffect: '+12% VEL/CADENZA',
    rarity: 'common',
    // La velocità da sola era un malus: si arriva prima sui barili e si spara
    // meno, quindi si finiva per travolgerli e perdere soldati. La cadenza
    // cresce nella stessa misura, così i colpi per metro restano gli stessi:
    // i barili restano facili, mentre le orde (che inseguono e toccano) e i
    // proiettili in arrivo si evitano più in fretta. Mai peggio, spesso meglio.
    effect: '+12% velocità e +12% cadenza: i barili restano facili anche correndo',
    apply(run) {
      run.speedMul *= 1.12;
      run.fireRateMul *= 1.12;
    },
  },
  {
    id: 'veteran',
    name: 'Saccheggio',
    chip: 'BOTTINO',
    short: 'SACCHEGGIO',
    shortEffect: '+4 SOLDATI/BARILE',
    rarity: 'common',
    effect: '+4 soldati per barile distrutto',
    apply(run) {
      run.lootBonus += 4;
    },
  },
  {
    id: 'recruiter',
    name: 'Reclutatore',
    chip: 'RECLUTE',
    short: 'RECLUTA',
    shortEffect: '+20% PANNELLI',
    rarity: 'rare',
    effect: '+20% soldati dai pannelli positivi',
    apply(run) {
      run.recruitMul *= 1.2;
    },
  },
  {
    id: 'banner',
    name: 'Insegna',
    chip: 'INSEGNA',
    short: 'INSEGNA',
    shortEffect: '+3 SOLDATI/PANNELLO',
    rarity: 'rare',
    effect: '+3 soldati per ogni pannello positivo',
    apply(run) {
      run.panelBonus += 3;
    },
  },
  {
    id: 'berserk',
    name: 'Furia cieca',
    chip: 'FURIA',
    short: 'FURIA',
    shortEffect: '+45% DANNO, −VEL',
    rarity: 'rare',
    effect: '+45% danno, −12% velocità',
    apply(run) {
      run.damageMul *= 1.45;
      run.speedMul *= 0.88;
    },
  },
  {
    id: 'shield',
    name: 'Scudo di ferro',
    chip: 'SCUDO',
    short: 'SCUDO',
    shortEffect: 'PARA 1 COLPO',
    rarity: 'rare',
    effect: 'annulla un colpo alla folla',
    apply(run) {
      run.shieldCharges += 1;
    },
  },
  {
    id: 'legend',
    name: 'Reliquia del condottiero',
    chip: 'CONDOTTIERO',
    short: 'CONDOTTIERO',
    shortEffect: '+25% DANNO/RATEO',
    rarity: 'legendary',
    effect: '+25% danno e +25% cadenza',
    apply(run) {
      run.damageMul *= 1.25;
      run.fireRateMul *= 1.25;
    },
  },
  {
    id: 'aegis',
    name: 'Scudo sacro',
    chip: 'SCUDI',
    short: 'SCUDO SACRO',
    shortEffect: '+2 SCUDI',
    rarity: 'legendary',
    effect: '+2 cariche di scudo',
    apply(run) {
      run.shieldCharges += 2;
    },
  },
  {
    id: 'pierce',
    name: 'Proiettili perforanti',
    chip: 'PERFORA',
    short: 'PERFORANTI',
    shortEffect: 'TRAFITTA +1 NEMICO',
    rarity: 'rare',
    effect: 'ogni proiettile attraversa un nemico in più',
    apply(run) {
      run.pierce += 1;
    },
  },
  {
    id: 'splash',
    name: 'Schegge',
    chip: 'SCHEGGE',
    short: 'SCHEGGE',
    shortEffect: '+1 NEMICO VICINO',
    rarity: 'rare',
    effect: 'ogni nemico colpito fa cadere un altro nemico vicino',
    apply(run) {
      run.splash += 1;
    },
  },
];

/**
 * Reliquie fuori dal livello 1: santuari e barili tesoro del primo livello
 * usano solo il catalogo di prima, così il livello 1 resta identico.
 */
export const LEVEL_ONE_EXCLUDE = ['pierce', 'splash'];

/** Statistiche di una run nuova: ogni reliquia moltiplica o somma qui. */
export function createRunStats() {
  return {
    damageMul: 1,
    fireRateMul: 1,
    speedMul: 1,
    recruitMul: 1,
    panelBonus: 0,
    lootBonus: 0,
    shieldCharges: 0,
    // Regole di combattimento: nemici in più trafitti da ogni proiettile
    // (Perforanti) e nemici vicini colpiti da ogni nemico raggiunto (Schegge).
    // Sono bonus piatti: ogni copia aggiunge un nemico, senza rendimenti.
    pierce: 0,
    splash: 0,
    copies: {}, // quante volte è stata presa ogni reliquia (per i rendimenti)
  };
}

/** Campi che si compongono a moltiplicazione: qui i rendimenti decrescono. */
const MULTIPLIER_STATS = new Set(['damageMul', 'fireRateMul', 'speedMul', 'recruitMul']);

/** Quota dell'effetto della n-esima copia della stessa reliquia (1ª = 1). */
export function stackWeight(copies) {
  if (copies <= 1) return 1;
  const { stackDecay, stackFloor } = CONFIG.relics;
  return Math.max(stackFloor, Math.pow(stackDecay, copies - 1));
}

/**
 * Applica la reliquia con la quota `weight`: sui moltiplicatori si riduce
 * l'esponente (+30% con quota 0,5 vale +14%), mentre i bonus piatti (scudi,
 * soldati extra, perforanti, schegge) restano interi perché si sommano e non
 * si compongono.
 */
function applyScaled(stats, relic, weight) {
  if (weight >= 1) {
    relic.apply(stats);
    return;
  }

  const trial = { ...stats };
  relic.apply(trial);

  for (const key of Object.keys(stats)) {
    if (key === 'copies') continue;

    const before = stats[key];
    const after = trial[key];
    if (after === before) continue;

    if (MULTIPLIER_STATS.has(key) && before > 0 && after > 0) {
      stats[key] = before * Math.pow(after / before, weight);
    } else {
      stats[key] = after;
    }
  }
}

/**
 * Applica una reliquia alla run contando le copie: la prima vale pieno, le
 * successive sempre meno (CONFIG.relics). Gli effetti base del catalogo non
 * cambiano: è solo la ripetizione che perde forza.
 */
export function applyRelic(stats, relic) {
  const copies = (stats.copies[relic.id] ?? 0) + 1;
  stats.copies[relic.id] = copies;
  applyScaled(stats, relic, stackWeight(copies));
}

/** Estrae una rarità con i pesi di RARITIES (comune 60%, rara 30%, leggendaria 10%). */
function rollRarity(rng) {
  const entries = Object.entries(RARITIES);
  const total = entries.reduce((sum, [, rarity]) => sum + rarity.weight, 0);
  let roll = rng() * total;

  for (const [key, rarity] of entries) {
    roll -= rarity.weight;
    if (roll <= 0) return key;
  }
  return 'common';
}

/**
 * Sceglie `count` reliquie distinte, con la rarità estratta dal rng del
 * livello: le offerte cambiano a ogni tentativo. `exclude` è una lista di id
 * da lasciare fuori.
 */
export function rollChoices(rng, count = 1, exclude = []) {
  const choices = [];
  const excluded = new Set(exclude);

  for (let i = 0; i < count; i += 1) {
    const rarity = rollRarity(rng);
    const sameRarity = RELICS.filter(
      (relic) => relic.rarity === rarity && !choices.includes(relic) && !excluded.has(relic.id)
    );
    const fallback = RELICS.filter(
      (relic) => !choices.includes(relic) && !excluded.has(relic.id)
    );
    const pool = sameRarity.length > 0 ? sameRarity : fallback;

    // Catalogo esaurito (count maggiore delle reliquie disponibily): meglio
    // una scelta in meno che un `undefined`, che romperebbe il santuario.
    if (pool.length === 0) break;

    const relic = pick(rng, pool);
    if (!relic) break;
    choices.push(relic);
  }

  return choices;
}
