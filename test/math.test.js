/**
 * math.test.js — Test della matematica pura del gioco (`bun test`).
 *
 * Nessun DOM, nessun canvas, nessun 3D: solo le funzioni che decidono numeri a
 * schermo e bilanciamento. Servono come rete per le prossime modifiche a
 * config.js, utils.js, balance.js e relics.js.
 */
import { describe, expect, test } from 'bun:test';
import { CONFIG } from '../docs/src/config.js';
import {
  barrelBonus,
  barrelHp,
  barrelHpForCrowd,
  bossEngagePower,
  bossHp,
  bossHpForLevel,
  carriedCrowd,
  combatPower,
  crowdDps,
  fireDamage,
  firePower,
  explosiveContactTime,
  explosiveLoss,
  hordeCapacity,
  hordeContactTime,
  hordeKillsPerShot,
  hordeShortfall,
  referenceCrowd,
  runnerContactTime,
  relicStartBonus,
  shotsPerSecond,
  trampleFraction,
  trampleLoss,
} from '../docs/src/balance.js';
import {
  applyOperation,
  formatAmount,
  formatSlow,
  panelFlat,
  panelTone,
  typicalCrowdAtPanel,
} from '../docs/src/panels.js';
import { RELICS, applyRelic, createRunStats, rollChoices, stackWeight } from '../docs/src/relics.js';
import { formatCompact, formatHpPercent, mulberry32 } from '../docs/src/utils.js';

describe('formatCompact', () => {
  test('sotto 1000 il numero resta identico', () => {
    expect(formatCompact(0)).toBe('0');
    expect(formatCompact(1)).toBe('1');
    expect(formatCompact(608)).toBe('608');
    expect(formatCompact(999)).toBe('999');
  });

  test('migliaia con virgola decimale e tre cifre utili', () => {
    expect(formatCompact(1000)).toBe('1 k');
    expect(formatCompact(1250)).toBe('1,25 k');
    expect(formatCompact(1500)).toBe('1,5 k');
    expect(formatCompact(12345)).toBe('12,3 k');
    expect(formatCompact(165000)).toBe('165 k');
  });

  test('999,7 k viene promosso a 1 M invece di "1000 k"', () => {
    expect(formatCompact(999700)).toBe('1 M');
    expect(formatCompact(1000000)).toBe('1 M');
  });

  test('milioni', () => {
    expect(formatCompact(1250000)).toBe('1,25 M');
    expect(formatCompact(1632088)).toBe('1,63 M');
  });

  test('il segno negativo resta davanti alla cifra compatta', () => {
    expect(formatCompact(-999)).toBe('-999');
    expect(formatCompact(-1250)).toBe('-1,25 k');
  });

  test('usa la virgola, mai il punto decimale', () => {
    expect(formatCompact(1250)).not.toContain('.');
    expect(formatCompact(1250000)).not.toContain('.');
  });
});

describe('formatHpPercent', () => {
  test('etichette corte: da 100% a 1%, 0% solo a barile distrutto', () => {
    expect(formatHpPercent(52, 52)).toBe('100%');
    expect(formatHpPercent(26, 52)).toBe('50%');
    expect(formatHpPercent(1, 1000)).toBe('1%');
    expect(formatHpPercent(0, 52)).toBe('0%');
    expect(formatHpPercent(120, 100)).toBe('100%');
    expect(formatHpPercent(52, 0)).toBe('0%');
  });

  test('mai suffissi compatti sulle etichette dei barili', () => {
    for (const hp of [1, 999, 12000, 131000]) {
      expect(formatHpPercent(hp, 131000)).toMatch(/^\d{1,3}%$/);
    }
  });
});

describe('carriedCrowd', () => {
  const { carryOverFraction, carryOverRelicMax } = CONFIG.crowd;

  test('porta avanti una frazione della folla finale', () => {
    expect(carriedCrowd(100)).toBe(Math.round(100 * carryOverFraction));
    expect(carriedCrowd(100)).toBeGreaterThan(CONFIG.crowd.startCount);
  });

  test('ogni reliquia aggiunge un soldato, fino al tetto', () => {
    expect(relicStartBonus(0)).toBe(0);
    expect(relicStartBonus(5)).toBe(5);
    expect(relicStartBonus(carryOverRelicMax - 1)).toBe(carryOverRelicMax - 1);
    expect(relicStartBonus(carryOverRelicMax)).toBe(carryOverRelicMax);
    expect(relicStartBonus(1e6)).toBe(carryOverRelicMax);
  });

  test('mai sotto il soldato iniziale né sopra il limite della folla', () => {
    expect(carriedCrowd(0, 0)).toBe(CONFIG.crowd.startCount);
    expect(carriedCrowd(100, 5)).toBe(carriedCrowd(100) + 5);
    expect(carriedCrowd(1e9, 1e6)).toBe(CONFIG.crowd.maxCount);
  });
});

describe('barrelHp', () => {
  const { hpPowerExponent } = CONFIG.balance;

  test('la potenza di fuoco della run scala gli HP (default 1 = livello 1)', () => {
    expect(barrelHp(0.5)).toBe(barrelHp(0.5, 1));
    expect(barrelHp(0.5, 2)).toBeGreaterThan(barrelHp(0.5, 1));
  });

  test('cresce come potenza^hpPowerExponent: meno del danno', () => {
    // Quadruplicare la potenza dà 4^esponente di HP (con 0,8 ~3×), quindi il
    // tempo di uccisione cala. Le soglie seguono il config, non sono tarate a
    // mano: cambiare l'esponente non rompe il test.
    expect(barrelHp(1, 4) / barrelHp(1, 1)).toBeCloseTo(Math.pow(4, hpPowerExponent), 1);
    expect(barrelHp(1, 4)).toBeLessThan(barrelHp(1, 1) * 4);
  });

  test('cresce lungo il ponte', () => {
    expect(barrelHp(1, 1)).toBeGreaterThan(barrelHp(0, 1));
  });
});

describe('trampleFraction e trampleLoss (barili travolti)', () => {
  const { trampleFraction: base, trampleFalloff, trampleFractionMin } = CONFIG.barrels;

  test('il livello 1 resta alla frazione base', () => {
    expect(trampleFraction(1)).toBe(base);
    expect(trampleLoss(20, 1, 1)).toBe(Math.ceil(20 * base));
  });

  test('cala con il livello, senza scendere sotto il pavimento', () => {
    // Appena sotto la base la curva è quella del config; molto più avanti il
    // pavimento la ferma.
    expect(trampleFraction(2)).toBeCloseTo(base * trampleFalloff);
    expect(trampleFraction(14)).toBeLessThan(trampleFraction(10));
    expect(trampleFraction(1e6)).toBe(trampleFractionMin);
  });

  test('a parità di HP residui il contatto ai livelli alti costa meno', () => {
    const level = 14;
    expect(trampleLoss(350, 1, level)).toBeLessThan(trampleLoss(350, 1, 1));
    // Un barile già consumato fa meno male di uno intatto, a ogni livello.
    expect(trampleLoss(350, 0.5, level)).toBeLessThan(trampleLoss(350, 1, level));
    // Anche con una folla da un soldato il contatto non è gratis.
    expect(trampleLoss(1, 0.1, 50)).toBe(1);
  });
});

describe('barrelHpForCrowd (barili corazzati, HP all’apertura)', () => {
  test('alla folla di riferimento vale come barrelHp', () => {
    for (const progress of [0, 0.5, 1]) {
      expect(barrelHpForCrowd(progress, 1, referenceCrowd(progress))).toBeCloseTo(
        barrelHp(progress, 1),
        -1
      );
    }
  });

  test('cresce con la folla presente: il barile non si scioglie nella finestra', () => {
    const base = barrelHpForCrowd(0.5, 1, referenceCrowd(0.5));
    expect(barrelHpForCrowd(0.5, 1, 120)).toBeGreaterThan(base);
    expect(barrelHpForCrowd(0.5, 1, 400)).toBeGreaterThan(barrelHpForCrowd(0.5, 1, 120));
    // La potenza della run continua a contare, come nei barili normali.
    expect(barrelHpForCrowd(0.5, 4, 120)).toBeGreaterThan(barrelHpForCrowd(0.5, 1, 120));
  });

  test('il tetto non taglia il ricalcolo sulla folla presente', () => {
    // Il tetto vale per la base (folla di riferimento), non per il corazzato
    // ricalcolato sulla folla che ha addosso: se tagliasse anche quello, con
    // una folla grande il barile tornerebbe un bersaglio qualunque e la corazza
    // sparirebbe in un attimo.
    const { barrelHpMax } = CONFIG.balance;
    const crowd = CONFIG.crowd.maxCount;
    const level = CONFIG.barrels.armorHpFactorFromLevel;

    expect(barrelHpForCrowd(0.5, 1e6, crowd, level)).toBeGreaterThan(barrelHpMax);
    // Da quella soglia in poi vale la riduzione dei corazzati, non il contrario.
    expect(barrelHpForCrowd(0.5, 1e6, crowd, level)).toBeLessThan(
      barrelHpForCrowd(0.5, 1e6, crowd, level - 1)
    );
  });

  test('dal livello indicato vale il fattore degli HP (senza livello: barile intero)', () => {
    // Soglia e fattore dal config: cambiarli non rompe il test.
    const { armorHpFactor, armorHpFactorFromLevel } = CONFIG.barrels;
    const crowd = 200;
    const full = barrelHpForCrowd(0.5, 1, crowd, armorHpFactorFromLevel - 1);
    const reduced = barrelHpForCrowd(0.5, 1, crowd, armorHpFactorFromLevel);

    // Senza `level` (strumenti, test) resta il comportamento di sempre.
    expect(barrelHpForCrowd(0.5, 1, crowd)).toBe(full);
    expect(reduced).toBeCloseTo(full * armorHpFactor, -1);
    expect(reduced).toBeLessThan(full);

    // Il fattore non rende il corazzato "metà di un barile normale": quello
    // è tarato sulla folla di riferimento, il corazzato sulla folla presente.
    expect(reduced).toBeGreaterThan(barrelHp(0.5, 1));
  });
});

describe('barrelBonus (premio dei barili, corazzati compresi)', () => {
  const { bonusSoldiers, relicChance, rapidFireChance, armorRewardMul, armorRelicChance } =
    CONFIG.barrels;

  test('il corazzato paga di più: soldati e durata del fuoco rapido', () => {
    expect(armorRewardMul).toBeGreaterThan(1);

    // Roll alto: nessuna reliquia, nessun fuoco rapido, quindi soldati.
    const normal = barrelBonus(0.99, false);
    const armored = barrelBonus(0.99, true);
    expect(normal.kind).toBe('soldiers');
    expect(normal.value).toBe(bonusSoldiers);
    expect(armored.kind).toBe('soldiers');
    expect(armored.value).toBe(Math.round(bonusSoldiers * armorRewardMul));

    // Roll dentro la finestra del fuoco rapido: il corazzato dura di più.
    const rfNormal = barrelBonus(relicChance + rapidFireChance / 2, false);
    const rfArmored = barrelBonus(armorRelicChance + rapidFireChance / 2, true);
    expect(rfNormal).toEqual({
      kind: 'rapidFire',
      seconds: CONFIG.combat.rapidFireDuration,
    });
    expect(rfArmored.seconds).toBe(CONFIG.combat.rapidFireDuration * armorRewardMul);
  });

  test('la reliquia resta una sola: vale il numero scritto nel config', () => {
    // La probabilità del corazzato non è un multiplo calcolato a runtime: il
    // numero in CONFIG.barrels è esattamente la soglia del sorteggio.
    expect(barrelBonus(armorRelicChance - 1e-9, true)).toEqual({ kind: 'relic' });
    expect(barrelBonus(armorRelicChance + 1e-9, true).kind).not.toBe('relic');

    // Lo stesso vale per i barili normali, e il corazzato ne ha di più.
    expect(barrelBonus(relicChance - 1e-9, false)).toEqual({ kind: 'relic' });
    expect(barrelBonus(relicChance + 1e-9, false).kind).not.toBe('relic');
    expect(armorRelicChance).toBeGreaterThan(relicChance);
  });
});

describe('bossEngagePower (riferimento condiviso da boss e barili corazzati)', () => {
  test('livello 1: potenza di inizio livello, come sempre', () => {
    const run = { damageMul: 4, fireRateMul: 2 };
    expect(bossEngagePower(1, 1, run)).toBe(1);
  });

  test('dagli altri livelli conta la potenza corrente della run', () => {
    // Le reliquie raccolte a metà livello alzano il DPS, quindi anche gli HP
    // dei corazzati e del boss si ritarano su quella potenza.
    expect(bossEngagePower(3, 1, { damageMul: 4, fireRateMul: 2 })).toBe(8);
    expect(bossEngagePower(2, 2, { damageMul: 1, fireRateMul: 1 })).toBe(1);
  });

  test('senza run (strumenti) resta la potenza di inizio livello', () => {
    expect(bossEngagePower(3, 1, null)).toBe(1);
    expect(bossEngagePower(8, 2.5, undefined)).toBe(2.5);
  });
});

describe('bossHp', () => {
  const { hpPowerExponent } = CONFIG.balance;

  test('la potenza di fuoco della run scala gli HP (default 1 = livello 1)', () => {
    expect(bossHp()).toBe(bossHp(1));
    expect(bossHp(0.5)).toBeLessThan(bossHp(1));
  });

  test('la folla allo scontro entra negli HP, con referenceCrowdEnd come riferimento', () => {
    const base = CONFIG.balance.referenceCrowdEnd;
    expect(bossHp(1, base)).toBe(bossHp(1));
    expect(bossHp(1, base * 2)).toBeGreaterThan(bossHp(1, base));
    // Gli HP seguono il DPS della folla elevato a bossCrowdExponent, non il
    // numero di soldati: sopra i 48 il danno per colpo sale a scatti.
    expect(bossHp(1, base * 2) / bossHp(1, base)).toBeCloseTo(
      Math.pow(crowdDps(base * 2) / crowdDps(base), CONFIG.balance.bossCrowdExponent),
      1
    );
  });

  test('cresce come potenza^hpPowerExponent: le build forti accorciano lo scontro', () => {
    expect(bossHp(4) / bossHp(1)).toBeCloseTo(Math.pow(4, hpPowerExponent), 1);
    expect(bossHp(4)).toBeLessThan(bossHp(1) * 4);
  });

  test('durata minima: nessuna build uccide il boss prima di bossMinSeconds', () => {
    const { bossMinSeconds, bossHitEfficiency } = CONFIG.balance;
    const crowd = CONFIG.balance.referenceCrowdEnd;
    const dps = crowdDps(crowd) * 1000;
    const hp = bossHp(1000);

    // A potenza 1000 il pavimento morde: gli HP valgono almeno il fuoco di
    // bossMinSeconds e il tempo di uccisione non scende sotto la soglia.
    expect(hp).toBeGreaterThanOrEqual(
      Math.floor(dps * bossHitEfficiency * bossMinSeconds)
    );
    expect(hp / (dps * bossHitEfficiency)).toBeGreaterThanOrEqual(bossMinSeconds - 0.01);
  });

  test('il tetto degli HP non taglia la durata minima', () => {
    const { bossHpMax, bossMinSeconds, bossHitEfficiency } = CONFIG.balance;
    const crowd = CONFIG.balance.referenceCrowdEnd;
    const power = 1e8; // qui il pavimento supera il tetto
    const hp = bossHp(power, crowd);
    const dps = crowdDps(crowd) * power * bossHitEfficiency;

    expect(hp).toBeGreaterThan(bossHpMax);
    expect(hp / dps).toBeGreaterThanOrEqual(bossMinSeconds - 0.01);
  });

  test('il primo livello ha la sua riduzione, gli altri no', () => {
    const { bossFirstLevelScale } = CONFIG.balance;
    const reference = CONFIG.balance.referenceCrowdEnd;

    // Primo livello: folla di riferimento e riduzione dedicata (ci si arriva
    // con meno soldati, quindi lo scontro era il più lungo della run).
    expect(bossHpForLevel(1, 1, reference)).toBe(
      Math.round(bossHp(1, reference) * bossFirstLevelScale)
    );
    expect(bossHpForLevel(1, 1, reference)).toBeLessThan(bossHp(1, reference));

    // Dagli altri livelli nessuna riduzione: contano potenza e folla vere.
    expect(bossHpForLevel(2, 3, 120)).toBe(bossHp(3, 120));
    expect(bossHpForLevel(9, 5, 200)).toBe(bossHp(5, 200));
  });

  test('la soglia non tocca il livello 1', () => {
    const { bossSeconds, bossMinSeconds, bossHitEfficiency } = CONFIG.balance;
    const reference = crowdDps(CONFIG.balance.referenceCrowdEnd);
    const expected = Math.round(reference * bossSeconds * bossHitEfficiency);

    // Livello 1 (potenza 1, folla di riferimento): resta la formula di sempre,
    // perché il pavimento è più basso.
    expect(bossHp(1)).toBe(expected);
    expect(bossHp(1)).toBeGreaterThan(reference * bossHitEfficiency * bossMinSeconds);
  });
});

describe('stackWeight', () => {
  const { stackDecay, stackFloor } = CONFIG.relics;

  test('la prima copia vale pieno', () => {
    expect(stackWeight(1)).toBe(1);
  });

  test('le copie successive seguono stackDecay', () => {
    expect(stackWeight(2)).toBeCloseTo(stackDecay, 10);
    expect(stackWeight(3)).toBeCloseTo(stackDecay ** 2, 10);
  });

  test('non scende mai sotto stackFloor e non supera 1', () => {
    for (let copies = 1; copies <= 100; copies += 1) {
      const weight = stackWeight(copies);
      expect(weight).toBeGreaterThanOrEqual(stackFloor);
      expect(weight).toBeLessThanOrEqual(1);
    }
    expect(stackWeight(100)).toBe(stackFloor);
  });
});

describe('reliquie che cambiano le regole', () => {
  const pierce = RELICS.find((relic) => relic.id === 'pierce');
  const splash = RELICS.find((relic) => relic.id === 'splash');

  test('Perforanti e Schegge esistono, con testi per HUD e santuario', () => {
    expect(pierce).toBeDefined();
    expect(splash).toBeDefined();
    expect(pierce.rarity).toBe('rare');
    expect(splash.rarity).toBe('rare');
    for (const relic of [pierce, splash]) {
      expect(relic.name).toBeString();
      expect(relic.chip).toBeString();
      expect(relic.short).toBeString();
      expect(relic.shortEffect).toBeString();
      expect(relic.effect).toBeString();
    }
  });

  test('ogni copia aggiunge un nemico trafitto o una scheggia', () => {
    const run = createRunStats();
    expect(run.pierce).toBe(0);
    expect(run.splash).toBe(0);

    applyRelic(run, pierce);
    applyRelic(run, splash);
    expect(run.pierce).toBe(1);
    expect(run.splash).toBe(1);

    // Sono bonus piatti: anche la seconda copia vale intera.
    applyRelic(run, pierce);
    applyRelic(run, splash);
    expect(run.pierce).toBe(2);
    expect(run.splash).toBe(2);
  });
});

describe('hordeKillsPerShot e combatPower', () => {
  const valueOf = (relic, need) => {
    const run = createRunStats();
    applyRelic(run, relic);
    return combatPower(run, need);
  };

  test('senza reliquie un colpo uccide un nemico', () => {
    expect(hordeKillsPerShot()).toBe(1);
    expect(hordeKillsPerShot(createRunStats())).toBe(1);
  });

  test('Perforanti e Schegge si moltiplicano come nel gioco', () => {
    expect(hordeKillsPerShot({ pierce: 1 })).toBe(2);
    expect(hordeKillsPerShot({ splash: 1 })).toBe(2);
    expect(hordeKillsPerShot({ pierce: 1, splash: 1 })).toBe(4);
    expect(hordeKillsPerShot({ pierce: 2, splash: 1 })).toBe(6);
    // Valore atteso con quote frazionarie (pannelli a rischio).
    expect(hordeKillsPerShot({ pierce: 0.5, splash: 0.5 })).toBeCloseTo(2.25, 10);
  });

  test('il Corridore ha meno tempo di fuoco e capacità più bassa', () => {
    const stats = createRunStats();
    const gruntTime = hordeContactTime(7.2, CONFIG.enemies.speed);
    const runnerTime = hordeContactTime(7.2, CONFIG.enemies.runnerSpeed);

    expect(runnerTime).toBeLessThan(gruntTime);
    expect(hordeCapacity(40, stats, runnerTime)).toBeLessThan(
      hordeCapacity(40, stats, gruntTime)
    );
    // Di lato il Corridore resta nella linea di fuoco solo per la quota dichiarata.
    expect(runnerContactTime(7.2, false)).toBeCloseTo(runnerTime, 10);
    const sideTime = runnerContactTime(7.2, true);
    expect(sideTime).toBeCloseTo(runnerTime * CONFIG.enemies.runnerSideExposure, 10);
    expect(sideTime).toBeLessThan(runnerTime);
    expect(hordeCapacity(40, stats, runnerTime, CONFIG.enemies.runnerHits)).toBeCloseTo(
      hordeCapacity(40, stats, runnerTime) / CONFIG.enemies.runnerHits,
      10
    );
  });

  test('l’Esplosivo ha avvicinamento più miccia e danno ad area', () => {
    const { activationDistance, explosiveTriggerDistance, explosiveFuseSeconds } = CONFIG.enemies;
    const travel = activationDistance - explosiveTriggerDistance;
    const time = explosiveContactTime(7.2);

    expect(time).toBeCloseTo(
      travel / (7.2 + CONFIG.enemies.explosiveSpeed) + explosiveFuseSeconds,
      10
    );
    expect(time).toBeGreaterThan(explosiveFuseSeconds);
    expect(explosiveLoss(0)).toBe(0);
    expect(explosiveLoss(40)).toBe(Math.ceil(40 * CONFIG.enemies.explosiveDamageFraction));
    expect(explosiveLoss(1)).toBe(1);
  });

  test('combatPower conta le orde solo quanto sono un bisogno reale', () => {
    const base = createRunStats();
    const pierce = RELICS.find((relic) => relic.id === 'pierce');
    const run = createRunStats();
    applyRelic(run, pierce);

    // Orde già fermate: Perforanti non aggiunge valore alla scelta.
    expect(combatPower(run, 0)).toBeCloseTo(firePower(run), 10);
    expect(combatPower(run, 0)).toBeCloseTo(combatPower(base, 0), 10);
    // Orde in difficoltà: vale la capacità piena.
    expect(combatPower(run, 1)).toBeCloseTo(2 * firePower(run), 10);
    expect(combatPower(run, 0.5)).toBeCloseTo(1.5 * firePower(run), 10);
    expect(combatPower(run, 0)).toBeLessThan(combatPower(run, 1));
  });

  test('con orde già fermate Perforanti e Schegge non hanno valore', () => {
    const heavy = RELICS.find((relic) => relic.id === 'heavy');
    const pierce = RELICS.find((relic) => relic.id === 'pierce');
    const splash = RELICS.find((relic) => relic.id === 'splash');
    const need = hordeShortfall(40, 4); // 40 colpi contro 4 nemici
    const base = combatPower(createRunStats(), need);

    expect(need).toBe(0);
    expect(valueOf(pierce, need)).toBeCloseTo(base, 10);
    expect(valueOf(splash, need)).toBeCloseTo(base, 10);
    expect(valueOf(heavy, need)).toBeGreaterThan(base);
  });

  test('quando le orde rischiano di far perdere soldati Perforanti e Schegge hanno valore', () => {
    const heavy = RELICS.find((relic) => relic.id === 'heavy');
    const pierce = RELICS.find((relic) => relic.id === 'pierce');
    const splash = RELICS.find((relic) => relic.id === 'splash');
    const need = hordeShortfall(2, 10); // 2 colpi contro 10 nemici: l'80% arriva
    const base = combatPower(createRunStats(), need);

    expect(need).toBeCloseTo(0.8, 10);
    for (const relic of [pierce, splash]) {
      expect(valueOf(relic, need)).toBeGreaterThan(base);
      expect(valueOf(relic, need)).toBeGreaterThan(valueOf(heavy, need));
    }
  });
});

describe('rollChoices', () => {
  test('tre scelte distinte, tutte reliquie vere', () => {
    const choices = rollChoices(mulberry32(7), 3);

    expect(choices).toHaveLength(3);
    for (const relic of choices) {
      expect(relic).toBeDefined();
      expect(RELICS).toContain(relic);
      expect(relic.id).toBeString();
    }
    expect(new Set(choices.map((relic) => relic.id)).size).toBe(3);
  });

  test('stesso seed = stesse offerte', () => {
    const first = rollChoices(mulberry32(7), 3).map((relic) => relic.id);
    const second = rollChoices(mulberry32(7), 3).map((relic) => relic.id);
    expect(first).toEqual(second);
  });

  test('catalogo esaurito: nessuna scelta undefined', () => {
    const choices = rollChoices(mulberry32(1), RELICS.length + 5);

    expect(choices.every(Boolean)).toBe(true);
    expect(choices).toHaveLength(RELICS.length);
    expect(new Set(choices.map((relic) => relic.id)).size).toBe(RELICS.length);
  });

  test('con quasi tutte le reliquie escluse non esce nulla di rotto', () => {
    const exclude = RELICS.slice(0, RELICS.length - 2).map((relic) => relic.id);
    const choices = rollChoices(mulberry32(3), 3, exclude);

    expect(choices.every(Boolean)).toBe(true);
    expect(choices.length).toBeLessThanOrEqual(2);
    for (const relic of choices) expect(exclude).not.toContain(relic.id);
  });
});

describe('applyOperation (matematica condivisa con la simulazione)', () => {
  test('tutte le operazioni, senza reliquie', () => {
    expect(applyOperation({ kind: 'add', value: 10 }, 100)).toBe(110);
    expect(applyOperation({ kind: 'sub', value: 5 }, 100)).toBe(95);
    expect(applyOperation({ kind: 'addPercent', value: 25 }, 100)).toBe(125);
    expect(applyOperation({ kind: 'subPercent', value: 20 }, 100)).toBe(80);
    expect(applyOperation({ kind: 'mul', value: 2 }, 100)).toBe(200);
    expect(applyOperation({ kind: 'div', value: 2 }, 100)).toBe(50);
  });

  test('i guadagni prendono i bonus delle reliquie, le perdite no', () => {
    const run = { recruitMul: 1.2, panelBonus: 3 };

    // before + (guadagno × recruitMul) + panelBonus
    expect(applyOperation({ kind: 'add', value: 10 }, 100, run)).toBe(115);
    expect(applyOperation({ kind: 'addPercent', value: 25 }, 100, run)).toBe(133);
    expect(applyOperation({ kind: 'mul', value: 2 }, 100, run)).toBe(223);

    expect(applyOperation({ kind: 'sub', value: 5 }, 100, run)).toBe(95);
    expect(applyOperation({ kind: 'subPercent', value: 20 }, 100, run)).toBe(80);
    expect(applyOperation({ kind: 'div', value: 2 }, 100, run)).toBe(50);
  });

  test('senza run vale un pannello senza reliquie', () => {
    expect(applyOperation({ kind: 'addPercent', value: 50 }, 40)).toBe(60);
    expect(applyOperation({ kind: 'mul', value: 2 }, 7, {})).toBe(14);
  });

  test('non arrotonda né limita: il limite lo mette Crowd.setCount', () => {
    expect(applyOperation({ kind: 'addPercent', value: 25 }, 10)).toBe(12.5);
    expect(applyOperation({ kind: 'add', value: 10 }, 0)).toBe(10);
  });

  test('divisione intera, operazione neutra e tipo sconosciuto', () => {
    expect(applyOperation({ kind: 'div', value: 2 }, 101)).toBe(50);
    expect(applyOperation({ kind: 'mul', value: 1 }, 77)).toBe(77);
    expect(applyOperation({ kind: 'sconosciuta', value: 3 }, 42)).toBe(42);
  });

  test('un guadagno nullo non attiva i bonus (next > before, non >=)', () => {
    expect(applyOperation({ kind: 'add', value: 0 }, 50, { panelBonus: 3 })).toBe(50);
  });
});

describe('pannelli: la scelta è una vera scelta', () => {
  test('la quantità fissa cresce con il livello e con i pannelli', () => {
    expect(panelFlat(10)).toBeGreaterThan(panelFlat(5));
    expect(panelFlat(3)).toBeGreaterThan(panelFlat(2));
    // Livelli assurdi non devono produrre valori negativi o NaN.
    expect(Number.isFinite(panelFlat(-3))).toBe(true);
    expect(panelFlat(-3)).toBeGreaterThanOrEqual(1);
  });

  test('il lato migliore dipende dal conteggio, non dal colore', () => {
    const flat = { kind: 'add', value: panelFlat(5) };
    const percent = { kind: 'addPercent', value: 40 };

    // Con pochi soldati vince la quantità fissa, con molti la percentuale: è
    // quello che rende la coppia una scelta e non un lato da prendere sempre.
    expect(applyOperation(flat, 10)).toBeGreaterThan(applyOperation(percent, 10));
    expect(applyOperation(percent, 200)).toBeGreaterThan(applyOperation(flat, 200));
  });

  test('i toni separano percentuale, quantità fissa e perdita', () => {
    expect(panelTone({ kind: 'addPercent', value: 40 })).toBe('percent');
    expect(panelTone({ kind: 'mul', value: 2 })).toBe('percent');
    expect(panelTone({ kind: 'add', value: 12 })).toBe('flat');
    expect(panelTone({ kind: 'sub', value: 5 })).toBe('loss');
  });
});

describe('pannelli a rischio: rischio e premio', () => {
  const { risk } = CONFIG.panels;
  const gamble = { kind: 'addPercent', value: risk.crowdPercent, slow: risk.slowFraction };
  const bargain = { kind: 'subPercent', value: risk.relicPercent, relic: RELICS[0] };

  test('i parametri restano fuori dal livello 1', () => {
    expect(risk.fromLevel).toBeGreaterThanOrEqual(2);
    expect(risk.chance).toBeGreaterThan(0);
    expect(risk.chance).toBeLessThanOrEqual(1);
    expect(risk.crowdPercent).toBeGreaterThan(0);
    expect(risk.crowdPercent).toBeLessThan(100);
    expect(risk.slowFraction).toBeGreaterThan(0);
    expect(risk.slowFraction).toBeLessThan(1);
    expect(risk.relicPercent).toBeGreaterThan(0);
    expect(risk.relicPercent).toBeLessThan(100);
    expect(risk.minSpeedMul).toBeGreaterThan(0);
    expect(risk.minSpeedMul).toBeLessThanOrEqual(1);
  });

  test('i due lati sono patti opposti: più folla ma lenta, oppure meno folla e reliquia', () => {
    expect(applyOperation(gamble, 100)).toBeGreaterThan(100);
    expect(applyOperation(bargain, 100)).toBeLessThan(100);
    // I valori arrivano dal config: il tuning si cambia lì senza toccare i test.
    expect(formatAmount(gamble)).toBe(`+${risk.crowdPercent}% SOLDATI`);
    expect(formatSlow(gamble.slow)).toBe(`-${Math.round(risk.slowFraction * 100)}% VEL`);
    expect(formatAmount(bargain)).toBe(`-${risk.relicPercent}% SOLDATI`);
    expect(formatAmount({ kind: 'addPercent', value: 40 })).toBe('+40% SOLDATI');
    expect(formatAmount({ kind: 'add', value: 10 })).toBe('+10 SOLDATI');
    expect(formatAmount({ kind: 'sub', value: 5 })).toBe('-5 SOLDATI');
  });

  test('toni e formato distinti per i patti', () => {
    expect(panelTone(gamble)).toBe('risk');
    expect(panelTone(bargain)).toBe('relic');
  });
});

describe('pannelli dei livelli 2+ (fisso sulla folla tipica, niente ×2)', () => {
  const { start, max, growthPerPanel, flatShare } = CONFIG.panels.panelCrowd;

  test('il fisso segue la folla tipica, che cresce con livello e pannelli', () => {
    expect(typicalCrowdAtPanel(2)).toBe(start);
    expect(typicalCrowdAtPanel(30)).toBe(max);
    expect(typicalCrowdAtPanel(6)).toBeGreaterThan(typicalCrowdAtPanel(3));

    // I pannelli centrali si incontrano più avanti sul ponte, con la folla
    // cresciuta di un pannello, quindi anche il fisso cresce.
    expect(typicalCrowdAtPanel(6, 1)).toBeCloseTo(
      typicalCrowdAtPanel(6, 0) * growthPerPanel,
      6
    );
    expect(panelFlat(6, 2)).toBeGreaterThan(panelFlat(6, 0));

    expect(panelFlat(4, 1)).toBe(Math.round(typicalCrowdAtPanel(4, 1) * flatShare));
    expect(panelFlat(6)).toBeGreaterThan(panelFlat(4));
    expect(panelFlat(1)).toBeGreaterThanOrEqual(1);
  });

  test('il ×2 non esiste più in nessun pannello', () => {
    expect(CONFIG.panels.percent.some((op) => op.kind === 'mul')).toBe(false);
    expect(CONFIG.panels.percent.map((op) => op.value)).toEqual([25, 40]);
  });

  test('con la folla tipica i due lati restano entro un margine ragionevole', () => {
    for (let level = 2; level <= 16; level += 1) {
      for (let index = 0; index < 3; index += 1) {
        const crowd = typicalCrowdAtPanel(level, index);
        const flatGain = panelFlat(level, index);

        // Il cartello arrotonda il fisso al soldato: il confronto si fa sulla
        // quota esatta, e poi si controlla che l'arrotondamento non sposti il
        // lato di più di mezzo soldato.
        expect(Math.abs(flatGain - crowd * flatShare)).toBeLessThanOrEqual(0.5);

        for (const percent of CONFIG.panels.percent) {
          const percentGain = (crowd * percent.value) / 100;
          const exactFlat = crowd * flatShare;
          const ratio =
            Math.max(exactFlat, percentGain) / Math.min(exactFlat, percentGain);

          // Nessun lato domina: il migliore vale al massimo 1,35 volte l'altro.
          expect(ratio).toBeLessThan(1.35);
        }
      }
    }
  });

  test('il vecchio fisso (8 + 4 a livello) usciva dalla banda', () => {
    for (const level of [3, 4, 5]) {
      const crowd = typicalCrowdAtPanel(level);
      const [low, high] = CONFIG.panels.percent
        .map((op) => (crowd * op.value) / 100)
        .sort((a, b) => a - b);

      // Il fisso nuovo cade fra +25% e +40%, quindi nessuno dei due lati è
      // conveniente in partenza.
      expect(panelFlat(level)).toBeGreaterThanOrEqual(low);
      expect(panelFlat(level)).toBeLessThanOrEqual(high);

      // Con 8 + 4 a livello il fisso stava sopra la percentuale più alta (a
      // questi livelli vale più del doppio di +25%): era quello il problema.
      expect(8 + 4 * (level - 1)).toBeGreaterThan(high);
    }
  });
});

describe('shotsPerSecond e crowdDps (matematica condivisa con Game.volley)', () => {
  const { fireInterval } = CONFIG.combat;
  const cap = CONFIG.crowd.maxVisibleSoldiers;

  test('sparano solo i soldati visibili, alla cadenza base', () => {
    expect(shotsPerSecond(1)).toBeCloseTo(1 / fireInterval, 10);
    expect(shotsPerSecond(10)).toBeCloseTo(10 / fireInterval, 10);
    expect(shotsPerSecond(cap * 3)).toBeCloseTo(cap / fireInterval, 10);
  });

  test('la cadenza delle reliquie moltiplica le salve', () => {
    expect(shotsPerSecond(24, 1.5)).toBeCloseTo((24 / fireInterval) * 1.5, 10);
    expect(shotsPerSecond(24, 0.5)).toBeCloseTo(shotsPerSecond(24) * 0.5, 10);
    expect(shotsPerSecond(0)).toBe(0);
  });

  test('il DPS è salve × danno per proiettile', () => {
    for (const count of [1, 12, cap, cap * 2, 200]) {
      expect(crowdDps(count)).toBeCloseTo(shotsPerSecond(count) * fireDamage(count), 10);
    }
    expect(crowdDps(cap)).toBeCloseTo(cap / fireInterval, 10);
  });

  test('oltre i visibili cresce il danno per colpo, non le salve', () => {
    const step = CONFIG.combat.extraSoldiersPerDamage;

    expect(fireDamage(cap)).toBe(1);
    expect(fireDamage(cap + step)).toBe(2);
    expect(crowdDps(cap + step)).toBeCloseTo((cap / fireInterval) * 2, 10);
  });

  test('danno e cadenza delle reliquie entrano nel DPS', () => {
    expect(crowdDps(60, 2)).toBeCloseTo(crowdDps(60) * 2, 10);
    expect(crowdDps(60, 2, 1.25)).toBeCloseTo(
      shotsPerSecond(60, 1.25) * fireDamage(60) * 2,
      10
    );
    expect(crowdDps(60, 1, 1.25)).toBeGreaterThan(crowdDps(60));
  });
});
