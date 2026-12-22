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
 * Il fuoco rapido vale allo stesso modo: se `boost` è attivo (×2), entra nel
 * rateo richiesto. Sotto il tetto accelera le salve come sempre; nella fascia
 * in cui il ×2 le porterebbe oltre il tetto, e oltre il tetto, la parte che il
 * motore non può sparare diventa danno invece di sparire (era il caso di un
 * fuoco rapido raccolto con la run già al tetto: non faceva più niente).
 * Gli HP di boss e barili restano tarati sulla cadenza delle reliquie, senza
 * il bonus: è un'accelerazione temporanea e si tara all'ingaggio, come già
 * succedeva sotto il tetto, dove il fuoco rapido accorcia lo scontro.
 */
export function overflowDamage(fireRateMul = 1, boost = 1) {
  const cap = CONFIG.combat.maxVolleysPerSecond * CONFIG.combat.fireInterval;
  const requested = Math.max(1, fireRateMul * boost);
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
 * Nemici che un proiettile può abbattere in un'orda, al massimo teorico: uno
 * diretto, più `pierce` nemici attraversati; ogni nemico colpito direttamente
 * fa cadere fino a `splash` nemici vicini. È la regola di Perforanti e Schegge
 * (vedi `projectiles.js`): barili e boss restano a un colpo.
 */
export function hordeKillsPerShot(stats = {}) {
  const pierce = Math.max(0, stats.pierce ?? 0);
  const splash = Math.max(0, stats.splash ?? 0);
  return (1 + pierce) * (1 + splash);
}

/**
 * Secondi tra l'attivazione di un'orda e il contatto con la folla per un
 * nemico che chiude a `enemySpeed`. La folla va a `levelSpeed`; il Corridore
 * usa `runnerSpeed`, quindi ha meno tempo di fuoco degli altri nemici.
 */
export function hordeContactTime(levelSpeed, enemySpeed = CONFIG.enemies.speed) {
  return Math.max(
    0,
    (CONFIG.enemies.activationDistance - 3) / Math.max(1e-6, levelSpeed + enemySpeed)
  );
}

/**
 * Secondi di fuoco utili contro il Corridore. Se arriva di lato, fuori dalla
 * linea di fuoco frontale, il modello conta solo la quota
 * `runnerSideExposure` del tempo di avvicinamento.
 */
export function runnerContactTime(
  levelSpeed,
  fromSide = CONFIG.enemies.runnerFromSide ?? false
) {
  const time = hordeContactTime(levelSpeed, CONFIG.enemies.runnerSpeed);
  return fromSide ? time * CONFIG.enemies.runnerSideExposure : time;
}

/**
 * Secondi di fuoco utili contro l'Esplosivo: il tempo per avvicinarsi fino a
 * `explosiveTriggerDistance` (dove si ferma), più la miccia durante la quale
 * resta fermo e colpibile. Se lo si abbatte in questa finestra non esplode.
 */
export function explosiveContactTime(
  levelSpeed,
  enemySpeed = CONFIG.enemies.explosiveSpeed
) {
  const { activationDistance, explosiveTriggerDistance, explosiveFuseSeconds } = CONFIG.enemies;
  const travel = Math.max(0, activationDistance - explosiveTriggerDistance);
  return travel / Math.max(1e-6, levelSpeed + enemySpeed) + explosiveFuseSeconds;
}

/**
 * Nemici di un gruppo che il fuoco può abbattere in `contact` secondi:
 * colpi al secondo × tempo di contatto × nemici per colpo (Perforanti e
 * Schegge compresi), diviso per i colpi necessari a ogni nemico (`hits`, 1
 * per i nemici normali, `runnerHits` per il Corridore).
 */
export function hordeCapacity(count, stats, contact, hits = 1) {
  return (
    (shotsPerSecond(count, stats.fireRateMul) * contact * hordeKillsPerShot(stats)) /
    Math.max(1, hits)
  );
}

/**
 * Quota di un'orda che la capacità di fuoco non riesce a fermare (0..1):
 * zero se `capacity` copre tutti i `count` nemici, sale verso 1 se l'orda
 * arriva alla folla.
 */
export function hordeShortfall(capacity, count) {
  if (!(count > 0)) return 0;
  return clamp(1 - capacity / count, 0, 1);
}

/**
 * Valore dichiarato per la scelta di una reliquia negli strumenti: DPS ×
 * beneficio di Perforanti/Schegge pesato su `hordeWeight` (0..1). Il peso è
 * quanto le orde rischiano davvero di far perdere soldati: con orde già fermate
 * vale 0 e le due reliquie non battono il danno; con orde in difficoltà sale
 * verso 1 e vale la capacità piena (`hordeKillsPerShot`).
 */
export function combatPower(stats, hordeWeight = 0) {
  const kills = hordeKillsPerShot(stats);
  return firePower(stats) * (1 + (kills - 1) * clamp(hordeWeight, 0, 1));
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
export function barrelHp(progress, power = 1, overflow = 1) {
  const {
    barrelSeconds,
    barrelHitEfficiency,
    barrelHpMin,
    barrelHpMax,
    hpPowerExponent,
  } = CONFIG.balance;
  const hp =
    crowdDps(referenceCrowd(progress)) *
    barrelSeconds *
    barrelHitEfficiency *
    Math.pow(Math.max(0.001, power), hpPowerExponent);

  // `overflow` è il danno di riporto della run (`overflowDamage`): moltiplica
  // sia gli HP sia il danno dei proiettili, quindi la durata di fuoco resta
  // quella di progetto (~2,5 s) anche quando il rateo è oltre il tetto.
  return Math.round(clamp(hp, barrelHpMin, barrelHpMax) * overflow);
}

/**
 * HP di un barile CORAZZATO nel momento in cui la corazza si apre.
 *
 * Un barile corazzato non è un bersaglio da lontano: se i suoi HP restassero
 * quelli tarati sulla folla di riferimento (10-40 soldati), una folla da 200
 * lo scioglierebbe nei pochi istanti della finestra e la corazza non
 * cambierebbe niente. All'apertura gli HP si ricalcolano sul DPS della folla
 * davvero presente, con la stessa logica del boss all'ingaggio: il barile
 * resta ~`barrelSeconds` di fuoco con qualsiasi build, e la scelta vera
 * diventa schivarlo oppure pagarne una frazione di folla.
 *
 * `power` è la potenza di fuoco corrente della run all'apertura: la stessa
 * regola del boss all'ingaggio (`bossEngagePower`), così anche le reliquie
 * raccolte a metà livello contano qui e non solo sullo scontro finale. Al
 * livello 1 resta la potenza di inizio livello, come per il boss.
 *
 * `level` serve solo a decidere se vale la riduzione dei corazzati
 * (`CONFIG.barrels.armorHpFactorFromLevel` e `armorHpFactor`): la corazza
 * lascia la finestra descritta da `armorDistance` (~1,4 s a velocità iniziale,
 * ~1,0 s a quella massima) contro i 2,5 s di un barile normale, quindi ai
 * primi livelli resta un ostacolo da schivare; più avanti, con qualche
 * reliquia addosso, diventa abbattibile. La frazione non è "metà di un barile
 * normale": i barili normali sono tarati sulla folla di riferimento, questo
 * sulla folla presente, quindi nello stesso punto un corazzato resta più duro
 * di un normale (ed è per questo che paga il premio doppio). Senza `level`
 * (strumenti, test) vale il barile intero.
 */
export function barrelHpForCrowd(progress, power, crowd, level = 0, overflow = 1) {
  const base = barrelHp(progress, power, overflow);
  const ratio = crowdDps(Math.max(1, crowd)) / crowdDps(referenceCrowd(progress));
  const { armorHpFactorFromLevel, armorHpFactor } = CONFIG.barrels;
  const armorFactor = level >= armorHpFactorFromLevel ? armorHpFactor : 1;

  // `barrelHpMax` limita gli HP alla folla di riferimento (dentro `barrelHp`),
  // non il ricalcolo sulla folla presente: tagliare anche questo riportava il
  // corazzato a un barile qualunque appena la folla cresceva (con i numeri
  // attuali dal livello 20, dove la finestra della corazza lo scioglieva in un
  // attimo). Come per il boss il tetto è un paracadute per build assurde, non
  // un limite alla durata di fuoco: il ricalcolo serve proprio a tenerla.
  const hp = base * ratio * armorFactor;
  return Math.round(Math.max(hp, CONFIG.balance.barrelHpMin * overflow));
}

/**
 * Frazione di folla persa travolgendo un barile: quella base (`trampleFraction`)
 * al livello 1, poi più piccola di `trampleFalloff` a ogni livello, con il
 * pavimento `trampleFractionMin`. La folla cresce, quindi una frazione fissa
 * toglieva centinaia di soldati in un colpo (129 su 350 al livello 14).
 */
export function trampleFraction(level = 1) {
  const { trampleFraction: base, trampleFalloff, trampleFractionMin } = CONFIG.barrels;
  return Math.max(trampleFractionMin, base * Math.pow(trampleFalloff, Math.max(1, level) - 1));
}

/**
 * Soldati persi travolgendo un barile: frazione del livello sugli HP residui
 * (`ratio` da 0 a 1), mai meno di un soldato. La usano `level.js` e la
 * simulazione, così non possono divergere.
 */
export function trampleLoss(count, ratio, level = 1) {
  return Math.max(1, Math.ceil(count * trampleFraction(level) * ratio));
}

/**
 * Soldati persi se la corsia crolla sotto la folla: una frazione fissa
 * (`CONFIG.collapses.lossFraction`), mai meno di 1. Chi schiva non perde
 * niente, quindi la difficoltà degli altri ostacoli resta quella di prima.
 */
export function collapseLoss(count) {
  if (!(count > 0)) return 0;
  return Math.max(1, Math.ceil(count * CONFIG.collapses.lossFraction));
}

/**
 * Soldati persi dall'esplosione di un Esplosivo: frazione fissa della folla
 * (`explosiveDamageFraction`), mai meno di 1. Chi è fuori dal cerchio non
 * perde nulla, quindi il danno premia chi schiva o abbatte in tempo.
 */
export function explosiveLoss(count) {
  if (!(count > 0)) return 0;
  return Math.max(1, Math.ceil(count * CONFIG.enemies.explosiveDamageFraction));
}

/** Quanti tratti di corsia crollano in un livello: due dal livello 2, uno in più ogni tre. */
export function collapseCount(level) {
  const { fromLevel, baseCount, moreEvery, maxCount } = CONFIG.collapses;
  if (level < fromLevel) return 0;
  return Math.min(maxCount, baseCount + Math.floor((level - fromLevel) / moreEvery));
}

/**
 * Premio di un barile, dato il sorteggio `roll` in [0, 1).
 *
 * Reliquia (rara) → fuoco rapido → soldati. Un barile corazzato paga più
 * soldati e un fuoco rapido più lungo (`armorRewardMul`) e ha una sua
 * probabilità di reliquia (`armorRelicChance`): la reliquia resta una sola,
 * quindi non c'è niente da raddoppiare. Sta qui e non in `Level` perché è una
 * regola numerica: così si può provare senza costruire il 3D.
 */
export function barrelBonus(roll, armored = false) {
  const { bonusSoldiers, relicChance, rapidFireChance, armorRewardMul, armorRelicChance } =
    CONFIG.barrels;
  const mul = armored ? armorRewardMul : 1;
  // Ogni probabilità è quella scritta nel config, senza moltiplicatori: il
  // numero nella configurazione è esattamente quello che succede.
  const relic = armored ? armorRelicChance : relicChance;

  if (roll < relic) return { kind: 'relic' };
  if (roll < relic + rapidFireChance) {
    return { kind: 'rapidFire', seconds: CONFIG.combat.rapidFireDuration * mul };
  }
  return { kind: 'soldiers', value: Math.round(bonusSoldiers * mul) };
}

/**
 * HP del boss per una durata obiettivo alla folla di fine livello.
 *
 * Come i barili, `power` è la potenza di fuoco della run (danno × cadenza
 * delle reliquie): gli HP devono crescere con il danno che i proiettili fanno
 * davvero. Con la sola curva per livello il boss del 14 arrivava a 1,63 M di
 * HP mentre una build senza reliquie di danno gli faceva ~80 DPS: ore di
 * fuoco, cioè uno scontro impossibile. Ancorato alla potenza della run lo
 * scontro resta ~8 s a ogni livello e con qualsiasi build; il livello 1
 * (potenza 1) mantiene i valori di sempre. Come i barili usa `hpPowerExponent`:
 * con 1 gli HP crescevano quanto il danno e lo scontro durava uguale per
 * tutte le build; con 0,85 una build da potenza 1000 lo accorcia di ~2,8 volte.
 */
export function bossHp(power = 1, crowd = CONFIG.balance.referenceCrowdEnd, overflow = 1) {
  const {
    bossSeconds,
    bossMinSeconds,
    bossHitEfficiency,
    bossHpMin,
    bossHpMax,
    hpPowerExponent,
    bossCrowdExponent,
    referenceCrowdEnd,
  } = CONFIG.balance;
  // `crowd` è la folla EFFETTIVA al momento dello scontro (Level la passa
  // quando il boss si attiva), rapportata alla folla di riferimento con cui si
  // tara la durata (`referenceCrowd` a fine ponte): al livello 1 il fattore
  // resta 1 e i valori sono quelli di sempre. Senza questo, il trascinamento
  // portava 5-6 volte i soldati e il boss diventava istantaneo; l'esponente
  // compensa solo in parte, così arrivare in tanti resta un vantaggio.
  const reference = crowdDps(referenceCrowdEnd);
  const crowdScale = Math.pow(
    crowdDps(Math.max(1, crowd)) / reference,
    bossCrowdExponent
  );
  const hp =
    reference *
    bossSeconds *
    bossHitEfficiency *
    Math.pow(Math.max(0.001, power), hpPowerExponent) *
    crowdScale;

  // Pavimento sul tempo di fuoco: con una build forte e tanta folla il boss
  // moriva prima del primo slam, quindi punto debole e attacchi non entravano
  // mai in gioco. Gli HP non scendono sotto quelli che il DPS di ingaggio
  // consumerebbe in `bossMinSeconds`. Al livello 1 la soglia è 228 HP contro
  // 608, quindi i suoi valori restano identici.
  const floor = crowdDps(crowd) * power * bossHitEfficiency * bossMinSeconds;

  // Il pavimento si applica DOPO il tetto: `bossHpMax` limita gli HP di
  // progetto, non la durata minima. Prima il clamp tagliava la soglia da Lv 15
  // in su (5 M fissi con la potenza che cresceva ancora), riportando lo scontro
  // a 2,2 s e poi a 1,2 s con zero salve sul core.
  const tuned = clamp(hp, bossHpMin, bossHpMax);
  // `overflow` è il danno di riporto (vedi `overflowDamage`): moltiplica HP e
  // danno dei proiettili dello stesso fattore, quindi lo scontro dura gli
  // stessi secondi e la cadenza oltre il tetto non si perde.
  return Math.round(Math.max(tuned, floor) * overflow);
}

/**
 * HP del boss di un livello, con la regola di ingaggio del gioco.
 *
 * Al primo livello la folla di riferimento non c'è ancora: si arriva con una
 * ventina di soldati, quindi lo scontro con gli HP di sempre durava molto più
 * che negli altri livelli (era il più lungo della run). `bossFirstLevelScale`
 * accorcia solo quel boss; dagli altri livelli gli HP sono quelli tarati sulla
 * folla che si ha davvero addosso (`bossHp`).
 */
/**
 * Punti di un livello vinto: soldati vivi, reliquie raccolte e numero del
 * livello (vedi `CONFIG.scoring`). Sta qui perché è una regola numerica: si
 * prova senza costruire il 3D.
 */
export function levelScore(level, soldiers, relics) {
  const points = CONFIG.scoring;
  return soldiers * points.soldier + relics * points.relic + level * points.level;
}

/**
 * Stelle di un livello vinto (1-3), dalle perdite del solo livello e dai
 * soldati vivi alla fine (vedi CONFIG.scoring). `losses` è l'oggetto delle
 * perdite per causa (`levelLosses`); le voci a zero o non numeriche non contano.
 */
export function starsForLevel(losses, soldiers) {
  const { maxStars, twoStarLossShare } = CONFIG.scoring;
  const lost = Object.values(losses ?? {}).reduce((sum, value) => {
    const count = Number(value);
    return sum + (Number.isFinite(count) && count > 0 ? count : 0);
  }, 0);
  if (lost <= 0) return maxStars;

  const total = lost + Math.max(0, Number(soldiers) || 0);
  return lost / total <= twoStarLossShare ? maxStars - 1 : 1;
}

export function bossHpForLevel(level, power, crowd, overflow = 1) {
  const hp = bossHp(power, crowd, overflow);
  if (level !== 1) return hp;
  return Math.round(hp * CONFIG.balance.bossFirstLevelScale);
}
