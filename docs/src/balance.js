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

/**
 * Cadenza davvero consegnabile, tetto del motore compreso.
 *
 * Ai livelli alti le reliquie di cadenza chiedono centinaia di salve al
 * secondo, ma il gioco ne disegna al massimo `combat.maxVolleysPerSecond`:
 * oltre quel tetto i colpi in più non esistono. Sta qui perché la usano sia
 * `volleyInterval` (il gioco) sia `firePower` (gli HP di boss e barili): se gli
 * HP crescessero su una cadenza che il motore non consegna, gli scontri si
 * allungherebbero proprio dove la cadenza è più alta (era il caso dei livelli
 * 39-50, da ~4,7 a ~9 s). Il fuoco rapido entra nel conto e non scavalca il
 * tetto: due salve per frame non si possono sparare.
 */
export function effectiveFireRate(fireRateMul = 1, boost = 1) {
  return Math.min(fireRateMul * boost, CONFIG.combat.maxVolleysPerSecond * CONFIG.combat.fireInterval);
}

/**
 * Danno di riporto: la parte di cadenza che il motore non riesce a sparare.
 *
 * Oltre `effectiveFireRate` le salve in più semplicemente non esistono, quindi
 * senza una conversione le reliquie di cadenza smettevano di contare appena la
 * run arrivava al tetto (build ottimizzata: livello 13, e al 50 restava fuori
 * il 70% del rateo). Il rateo richiesto R volte il tetto diventa danno per
 * colpo: R^`combat.overflowDamageExponent` (0,5 = radice quadrata, quindi ×4
 * il tetto è +100% danno). Gli HP di boss e barili ricevono lo stesso fattore
 * (`barrelHp`, `bossHp`), così le durate degli scontri restano identiche -
 * verificato livello per livello con `tools/balance-sim.js --levels=50`.
 *
 * Il fuoco rapido resta fuori dal conto: è un'accelerazione temporanea, e gli
 * HP si tarano all'ingaggio, quando il bonus può essere attivo oppure no.
 */
export function overflowDamage(fireRateMul = 1) {
  const cap = CONFIG.combat.maxVolleysPerSecond * CONFIG.combat.fireInterval;
  const requested = Math.max(1, fireRateMul);
  if (requested <= cap) return 1;
  return Math.pow(requested / cap, CONFIG.combat.overflowDamageExponent);
}

/**
 * Salve al secondo: sparano solo i soldati visibili, una salva ogni
 * `fireInterval` diviso la cadenza delle reliquie (e il fuoco rapido, se
 * attivo), fino al tetto del motore (`effectiveFireRate`). È la stessa formula
 * di `Game.volley`, condivisa perché la simulazione non ne abbia una propria.
 */
export function shotsPerSecond(count, fireRateMul = 1) {
  const shooters = Math.min(count, CONFIG.crowd.maxVisibleSoldiers);
  return (shooters / CONFIG.combat.fireInterval) * effectiveFireRate(fireRateMul);
}

/** Secondi tra una salva e la successiva (fuoco rapido compreso, con tetto). */
export function volleyInterval(fireRateMul = 1, boost = 1) {
  return CONFIG.combat.fireInterval / effectiveFireRate(fireRateMul, boost);
}

/** DPS teorico della folla, senza il bonus fuoco rapido. */
export function crowdDps(count, damageMul = 1, fireRateMul = 1) {
  return shotsPerSecond(count, fireRateMul) * fireDamage(count) * damageMul;
}

/**
 * Potenza di fuoco della run: danno per colpo × cadenza delle reliquie.
 *
 * È la grandezza con cui si sparano i colpi e su cui si tarano gli HP di boss e
 * barili: tenerla in un punto solo evita che le due basi divergano (era il caso
 * di boss e barili tarati sulla potenza di inizio livello mentre il DPS cresceva
 * dentro il livello).
 */
export function firePower(stats) {
  // Cadenza con tetto: quella che il gioco riesce a sparare davvero, non quella
  // che le reliquie chiederebbero (vedi `effectiveFireRate`).
  return stats.damageMul * effectiveFireRate(stats.fireRateMul);
}

/**
 * Potenza con cui si tarano gli HP del boss all'ingaggio: quella corrente della
 * run (reliquie del livello comprese), tranne al livello 1, che resta sulla
 * potenza di inizio livello e quindi sui valori di sempre.
 *
 * È qui e non in `Level` perché la usa anche la simulazione: una regola sola,
 * così le due non possono divergere. Da `Level.engagePower` la usano anche i
 * barili corazzati, che ritarano gli HP all'apertura.
 */
export function bossEngagePower(level, startPower, run) {
  return level > 1 && run ? firePower(run) : startPower;
}

/**
 * Danno di riporto con cui si tarano gli HP all'ingaggio.
 *
 * Stessa regola di `bossEngagePower` (potenza corrente della run, livello 1
 * escluso): boss e barili corazzati non possono tararsi su una cadenza e su un
 * danno che il motore consegna in misura diversa. `fallback` è il valore di
 * inizio livello, usato al livello 1 e dagli strumenti che non hanno una run.
 */
export function bossEngageOverflow(level, run, fallback = 1) {
  return level > 1 && run ? overflowDamage(run.fireRateMul) : fallback;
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
 * Soldati che le reliquie aggiungono all'inizio del livello successivo: uno
 * per ogni reliquia raccolta (copie comprese), al massimo `carryOverRelicMax`.
 *
 * Il conteggio è totale e non per tipo: con una copia che vale quanto una
 * reliquia nuova la distribuzione tra i tipi non cambia il bonus, quindi non
 * serve tenerne traccia: `relics` è il numero di reliquie raccolte nella run
 * (`relics.length`), copie comprese. Il valore per reliquia è fisso a 1: si
 * regola solo il tetto, non due numeri che devono restare coerenti.
 */
export function relicStartBonus(relics = 0) {
  const { carryOverRelicMax } = CONFIG.crowd;
  return Math.min(Math.max(0, relics), carryOverRelicMax);
}

/**
 * Soldati con cui si comincia il livello successivo: una frazione della folla
 * con cui si è finito il precedente (CONFIG.crowd.carryOverFraction) più il
 * bonus delle reliquie (`relicStartBonus`). Così si riparte con qualcosa di
 * solido anche se si arriva con pochi soldati. Il risultato resta tra
 * `startCount` e `maxCount`.
 */
export function carriedCrowd(count, relics = 0) {
  const { carryOverFraction, startCount, maxCount } = CONFIG.crowd;
  const fromCrowd = Math.round(Math.max(0, count) * carryOverFraction);
  return clamp(Math.round(fromCrowd + relicStartBonus(relics)), startCount, maxCount);
}

/**
 * HP di un barile per una durata obiettivo alla folla di riferimento.
 *
 * `power` è la potenza di fuoco della run (danno × cadenza delle reliquie):
 * gli HP devono crescere con il danno che i proiettili fanno davvero,
 * altrimenti il barile che al livello 1 muore in 2,5 s diventa un muro
 * indistruttibile appena la curva composta per livello supera il DPS della
 * folla (dal livello 4 servivano decine di secondi di fuoco). Ancorati alla
 * potenza della run, i barili restano ~2,5 s di fuoco a ogni livello e
 * l'etichetta mostra numeri confrontabili con il danno dei proiettili.
 * L'esponente (`hpPowerExponent`, 0,85) fa crescere gli HP meno del danno:
 * le build forti abbattono i barili più in fretta invece di annullare il
 * vantaggio delle reliquie. Con `power` 1 (livello 1) i valori sono quelli
 * di sempre.
 */