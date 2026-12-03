/**
 * balance.js — Modello numerico condiviso.
 *
 * Due regole, entrambe configurabili in CONFIG.balance:
 *  - la potenza di fuoco continua a crescere oltre i soldati visibili
 *    (+1 danno per ogni tot soldati extra);
 *  - gli HP di barili e boss derivano da una durata obiettivo misurata su
 *    una folla di riferimento, non da valori fissi.
 */
import { CONFIG } from './config.js';
import { clamp } from './utils.js';

/** Danno di ogni proiettile in base al numero totale di soldati. */
export function fireDamage(count) {
  const extra = Math.max(0, count - CONFIG.crowd.maxVisibleSoldiers);
  return (
    CONFIG.combat.bulletDamage +
    Math.floor(extra / CONFIG.combat.extraSoldiersPerDamage)
  );
}

/** DPS teorico della folla, senza il bonus fuoco rapido. */
export function crowdDps(count) {
  const shooters = Math.min(count, CONFIG.crowd.maxVisibleSoldiers);
  return (shooters / CONFIG.combat.fireInterval) * fireDamage(count);
}

/**
 * Folla di riferimento a una certa percentuale del ponte: serve solo a
 * tarare gli HP, non è un limite né un obiettivo imposto al giocatore.
 */
export function referenceCrowd(progress) {
  const { referenceCrowdStart, referenceCrowdEnd } = CONFIG.balance;
  return referenceCrowdStart + (referenceCrowdEnd - referenceCrowdStart) * clamp(progress, 0, 1);
}

/**
 * Resistenza dei bersagli per livello: composta, 1 al livello 1 (valori
 * invariati). Con le reliquie che restano nella run il DPS del giocatore
 * cresce molto in fretta, quindi gli HP devono crescere almeno altrettanto.
 */
export function levelDurability(level) {
  const { hpGrowthPerLevel, hpEarlyGrowth, hpEarlyLevels } = CONFIG.balance;
  const steps = Math.max(0, level - 1);
  // I primi livelli crescono più in fretta (hpEarlyGrowth): le reliquie dei
  // primi santuari moltiplicano il DPS molto più di quelle avanzate, che
  // subiscono i rendimenti decrescenti. Senza questa correzione i livelli
  // 4-6 restano più facili del primo.
  const early = Math.min(steps, hpEarlyLevels);
  const late = steps - early;
  return Math.pow(1 + hpEarlyGrowth, early) * Math.pow(1 + hpGrowthPerLevel, late);
}

/** HP di un barile per una durata obiettivo alla folla di riferimento. */
export function barrelHp(progress, level) {
  const {
    barrelSeconds,
    barrelHitEfficiency,
    barrelHpMin,
    barrelHpMax,
  } = CONFIG.balance;
  const hp =
    crowdDps(referenceCrowd(progress)) *
    barrelSeconds *
    barrelHitEfficiency *
    levelDurability(level);

  return Math.round(clamp(hp, barrelHpMin, barrelHpMax));
}

/** HP del boss per una durata obiettivo alla folla di fine livello. */
export function bossHp(level) {
  const { bossSeconds, bossHitEfficiency, bossHpMin, bossHpMax } = CONFIG.balance;
  const hp =
    crowdDps(referenceCrowd(1)) *
    bossSeconds *
    bossHitEfficiency *
    levelDurability(level);

  return Math.round(clamp(hp, bossHpMin, bossHpMax));
}
