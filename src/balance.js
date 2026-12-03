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
export function referenceCrowd(progress, level) {
  const { referenceCrowdStart, referenceCrowdEnd, referenceCrowdPerLevel } = CONFIG.balance;
  const base =
    referenceCrowdStart + (referenceCrowdEnd - referenceCrowdStart) * clamp(progress, 0, 1);

  return base * (1 + (level - 1) * referenceCrowdPerLevel);
}

/** HP di un barile per una durata obiettivo alla folla di riferimento. */
export function barrelHp(progress, level) {
  const {
    barrelSeconds,
    barrelHitEfficiency,
    barrelHpMin,
    barrelHpMax,
  } = CONFIG.balance;
  const hp = crowdDps(referenceCrowd(progress, level)) * barrelSeconds * barrelHitEfficiency;
  return Math.round(clamp(hp, barrelHpMin, barrelHpMax));
}

/** HP del boss per una durata obiettivo alla folla di fine livello. */
export function bossHp(level) {
  const { bossSeconds, bossHitEfficiency, bossHpMin, bossHpMax } = CONFIG.balance;
  const hp = crowdDps(referenceCrowd(1, level)) * bossSeconds * bossHitEfficiency;
  return Math.round(clamp(hp, bossHpMin, bossHpMax));
}
