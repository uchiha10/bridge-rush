/**
 * Regressione su `Level`: all'ingaggio gli HP del boss devono usare la potenza
 * corrente della run (reliquie raccolte nel livello comprese), non quella di
 * inizio livello. La simulazione replica questa logica, ma senza un test sul
 * codice vero una divergenza passerebbe inosservata.
 */
import '../tools/dom-stub.js';
import * as THREE from '../docs/vendor/three.module.js';
import { Level } from '../docs/src/level.js';
import { Game } from '../docs/src/game.js';
import { CONFIG } from '../docs/src/config.js';
import { bossHp, bossHpForLevel } from '../docs/src/balance.js';
import { RELICS } from '../docs/src/relics.js';
import { mulberry32 } from '../docs/src/utils.js';

function makeLevel(number, power) {
  const scene = new THREE.Scene();
  const effects = { popup() {}, ring() {}, update() {} };
  return new Level({ scene, effects, number, power });
}

/** Folla minima che basta a `Level.update`: posizione, conteggio e raggio. */
function crowdAt(count) {
  return { position: { x: 0, z: 0 }, count, radius: 1.2 };
}

/**
 * Porta la folla sull'arena del boss e fa un frame: la soglia d'ingaggio è
 * interna a `Level`, quindi non va ricopiata qui (a `bossZ` è già superata).
 */
function engage(level, crowd, run) {
  crowd.position.z = level.bossZ;
  level.update(0.016, 1, crowd, { run, damageCrowd() {} });
  return level.boss;
}

describe('Level: HP del boss all’ingaggio', () => {
  test('usa la potenza corrente della run, reliquie del livello comprese', () => {
    const startPower = 1;
    const run = { damageMul: 2, fireRateMul: 1.5 }; // potenza 3 dopo i santuari
    const crowd = crowdAt(150);
    const level = makeLevel(7, startPower);

    const boss = engage(level, crowd, run);

    expect(level.bossEngaged).toBe(true);
    expect(boss.maxHp).toBe(bossHp(3, 150));
    // Se restasse sulla potenza di inizio livello il valore sarebbe questo.
    expect(boss.maxHp).not.toBe(bossHp(startPower, 150));

    // Il ricalcolo avviene una volta sola: una run più forte non lo ritocca.
    level.update(0.016, 2, crowd, { run: { damageMul: 99, fireRateMul: 1 }, damageCrowd() {} });
    expect(boss.maxHp).toBe(bossHp(3, 150));
    level.dispose();
  });

  test('il livello 1 resta invariato anche con reliquie', () => {
    const run = { damageMul: 2, fireRateMul: 1.5 };
    const crowd = crowdAt(150);
    const level = makeLevel(1, 1);

    const boss = engage(level, crowd, run);

    // Livello 1: folla di riferimento (40), potenza 1 e la riduzione del primo
    // livello (al boss si arriva con meno soldati).
    const reference = CONFIG.balance.referenceCrowdEnd;
    expect(boss.maxHp).toBe(bossHpForLevel(1, 1, reference));
    expect(boss.maxHp).toBeLessThan(bossHp(1, reference));
    expect(boss.maxHp).not.toBe(bossHpForLevel(3, 3, reference));
    level.dispose();
  });
});

describe('Level: pannelli a rischio', () => {
  const originalRandom = Math.random;
  const withSeed = (seed, fn) => {
    Math.random = mulberry32(seed);
    try {
      return fn();
    } finally {
      Math.random = originalRandom;
    }
  };

  test('il livello 1 non ne ha e il tutorial resta +10 / -5', () => {
    for (let seed = 1; seed <= 10; seed += 1) {
      const level = withSeed(seed, () => makeLevel(1, 1));
      const [first] = level.panels;
      expect(first.leftOp).toEqual(CONFIG.panels.tutorial.good);
      expect(first.rightOp).toEqual(CONFIG.panels.tutorial.bad);

      for (const panel of level.panels) {
        for (const op of [panel.leftOp, panel.rightOp]) {
          expect(op.slow ?? 0).toBe(0);
          expect(op.relic ?? null).toBeNull();
        }
      }
      level.dispose();
    }
  });

  test('dal livello 2 alcuni pannelli affiancano i due patti', () => {
    const { risk } = CONFIG.panels;
    let found = 0;

    for (let seed = 1; seed <= 12; seed += 1) {
      const level = withSeed(seed, () => makeLevel(4, 1));
      for (const panel of level.panels) {
        const ops = [panel.leftOp, panel.rightOp];
        const slow = ops.find((op) => op.slow);
        const relic = ops.find((op) => op.relic);
        if (!slow && !relic) continue;
        found += 1;

        expect(slow.kind).toBe('addPercent');
        expect(slow.value).toBe(risk.crowdPercent);
        expect(slow.slow).toBe(risk.slowFraction);
        expect(relic.kind).toBe('subPercent');
        expect(relic.value).toBe(risk.relicPercent);
        expect(RELICS).toContain(relic.relic);
      }
      level.dispose();
    }

    expect(found).toBeGreaterThan(0);
  });
});

describe('Game: effetti dei pannelli a rischio', () => {
  const canvas = document.createElement('canvas');
  const ui = new Proxy({}, { get: () => () => {} });
  const newGame = () => {
    const game = new Game({ canvas, ui, headless: true });
    game.start();
    game.crowd.setCount(100);
    return game;
  };

  test('lato folla: più soldati e meno velocità fino a fine livello', () => {
    const game = newGame();
    const speedBefore = game.baseSpeed * game.run.speedMul;
    const { crowdPercent, slowFraction } = CONFIG.panels.risk;

    game.applyOperation({ kind: 'addPercent', value: crowdPercent, slow: slowFraction });

    expect(game.crowd.count).toBe(Math.round(100 * (1 + crowdPercent / 100)));
    expect(game.levelSpeedMul).toBeCloseTo(1 - slowFraction, 10);
    game.update(0);
    expect(game.speed).toBeCloseTo(speedBefore * (1 - slowFraction), 10);
  });

  test('più lati lenti si sommano, mai sotto minSpeedMul', () => {
    const game = newGame();
    const { crowdPercent, slowFraction, minSpeedMul } = CONFIG.panels.risk;
    const slow = { kind: 'addPercent', value: crowdPercent, slow: slowFraction };

    game.applyOperation(slow);
    game.applyOperation(slow);
    expect(game.levelSpeedMul).toBeCloseTo((1 - slowFraction) ** 2, 10);

    for (let i = 0; i < 10; i += 1) game.applyOperation(slow);
    expect(game.levelSpeedMul).toBe(minSpeedMul);
  });

  test('lato reliquia: toglie folla e aggiunge la reliquia scelta', () => {
    const game = newGame();
    const relic = RELICS.find((item) => item.id === 'heavy');
    const { relicPercent } = CONFIG.panels.risk;

    game.applyOperation({ kind: 'subPercent', value: relicPercent, relic });

    expect(game.crowd.count).toBe(100 - Math.round(100 * relicPercent / 100));
    expect(game.relics).toContain(relic);
    expect(game.run.damageMul).toBeGreaterThan(1);
  });
});
