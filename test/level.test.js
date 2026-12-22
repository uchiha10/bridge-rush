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
import { LEVEL_ONE_EXCLUDE, RELICS } from '../docs/src/relics.js';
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

  test('il livello 1 non ne ha e il tutorial resta +10 / -5 SOLDATI', () => {
    for (let seed = 1; seed <= 10; seed += 1) {
      const level = withSeed(seed, () => makeLevel(1, 1));
      const [first] = level.panels;
      expect(first.leftOp).toEqual(CONFIG.panels.tutorial.good);
      expect(first.rightOp).toEqual(CONFIG.panels.tutorial.bad);
      const tutorialLabels = [];
      first.group.traverse((object) => {
        if (object.isSprite && object.userData.text) tutorialLabels.push(object.userData.text);
      });
      expect(tutorialLabels).toContain('+10 SOLDATI');
      expect(tutorialLabels).toContain('-5 SOLDATI');

      for (const panel of level.panels) {
        expect(panel.risk).toBe(false);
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
        expect(panel.risk).toBe(true);

        expect(slow.kind).toBe('addPercent');
        expect(slow.value).toBe(risk.crowdPercent);
        expect(slow.slow).toBe(risk.slowFraction);
        expect(relic.kind).toBe('subPercent');
        expect(relic.value).toBe(risk.relicPercent);
        expect(RELICS).toContain(relic.relic);

        // Il cartello del lato reliquia mostra l'effetto breve in grande e,
        // sotto, costo e nome.
        const labels = [];
        panel.group.traverse((object) => {
          if (object.isSprite && object.userData.text) labels.push(object.userData.text);
        });
        expect(labels).toContain(relic.relic.shortEffect);
        expect(labels).toContain(`-${risk.relicPercent}% SOLDATI · ${relic.relic.short}`);
        expect(labels).toContain(`+${risk.crowdPercent}% SOLDATI`);
        expect(labels).toContain(`-${Math.round(risk.slowFraction * 100)}% VEL`);
      }
      level.dispose();
    }

    expect(found).toBeGreaterThan(0);
  });

  test('il contatore 3D sfuma vicino a un patto e torna dopo', () => {
    let checked = false;
    for (let seed = 1; seed <= 12 && !checked; seed += 1) {
      const level = withSeed(seed, () => makeLevel(4, 1));
      const panel = level.panels.find((pair) => pair.risk);
      if (panel) {
        checked = true;
        // Isola il patto: gli altri pannelli non devono influire sulla prova.
        for (const other of level.panels) {
          if (other !== panel) {
            other.active = false;
            other.fade = 0;
          }
        }
        expect(level.riskPanelFade(panel.z - 20)).toBe(1);
        expect(level.riskPanelFade(panel.z - 10)).toBeCloseTo(0.5, 10);
        expect(level.riskPanelFade(panel.z - 8)).toBe(0);
        panel.active = false;
        panel.fade = 1;
        expect(level.riskPanelFade(panel.z - 20)).toBe(0);
        panel.fade = 0.5;
        expect(level.riskPanelFade(panel.z - 20)).toBeCloseTo(0.5, 10);
        panel.fade = 0;
        expect(level.riskPanelFade(panel.z - 20)).toBe(1);
      }
      level.dispose();
    }
    expect(checked).toBe(true);
  });
});

describe('Corridore: solo dal livello 2', () => {
  const originalRandom = Math.random;
  const withSeed = (seed, fn) => {
    Math.random = mulberry32(seed);
    try {
      return fn();
    } finally {
      Math.random = originalRandom;
    }
  };

  test('il livello 1 non schiera corridori', () => {
    for (let seed = 1; seed <= 10; seed += 1) {
      const level = withSeed(seed, () => makeLevel(1, 1));
      for (const horde of level.hordes) {
        expect(horde.runnerCount).toBe(0);
        expect(horde.enemies.some((enemy) => enemy.runner)).toBe(false);
      }
      level.dispose();
    }
  });

  test('dal livello 2 ogni orda ha il corridore in testa', () => {
    for (const number of [2, 5]) {
      const level = withSeed(1, () => makeLevel(number, 1));
      expect(level.hordes.length).toBeGreaterThan(0);
      const sides = [];
      for (const horde of level.hordes) {
        expect(horde.runnerCount).toBe(CONFIG.enemies.runnerPerHorde);
        expect(horde.enemies.filter((enemy) => enemy.runner)).toHaveLength(
          CONFIG.enemies.runnerPerHorde
        );
        const runner = horde.enemies[0];
        expect(runner.runner).toBe(true);
        // Il lato alterna da un'orda all'altra, fuori dal bordo del ponte.
        expect(Math.abs(runner.x)).toBeGreaterThan(CONFIG.bridge.deckWidth / 2);
        const side = Math.sign(runner.x);
        if (sides.length > 0) expect(side).toBe(-sides[sides.length - 1]);
        sides.push(side);
      }
      level.dispose();
    }
  });
});

describe('Esplosivo: solo dal livello 2', () => {
  const originalRandom = Math.random;
  const withSeed = (seed, fn) => {
    Math.random = mulberry32(seed);
    try {
      return fn();
    } finally {
      Math.random = originalRandom;
    }
  };

  test('il livello 1 non schiera esplosivi', () => {
    for (let seed = 1; seed <= 10; seed += 1) {
      const level = withSeed(seed, () => makeLevel(1, 1));
      for (const horde of level.hordes) {
        expect(horde.explosiveCount).toBe(0);
        expect(horde.enemies.some((enemy) => enemy.explosive)).toBe(false);
      }
      level.dispose();
    }
  });

  test('dal livello 2 ogni orda ha un esplosivo, distinto dal Corridore', () => {
    for (const number of [2, 5]) {
      const level = withSeed(1, () => makeLevel(number, 1));
      expect(level.hordes.length).toBeGreaterThan(0);
      for (const horde of level.hordes) {
        expect(horde.explosiveCount).toBe(CONFIG.enemies.explosivePerHorde);
        const bombs = horde.enemies.filter((enemy) => enemy.explosive);
        expect(bombs).toHaveLength(CONFIG.enemies.explosivePerHorde);
        for (const bomb of bombs) {
          expect(bomb.runner).toBe(false);
          expect(bomb.speed).toBe(CONFIG.enemies.explosiveSpeed);
        }
      }
      level.dispose();
    }
  });
});

describe('Livello 1: Perforanti e Schegge restano fuori', () => {
  const originalRandom = Math.random;
  const withSeed = (seed, fn) => {
    Math.random = mulberry32(seed);
    try {
      return fn();
    } finally {
      Math.random = originalRandom;
    }
  };

  test('i santuari del livello 1 non offrono le due reliquie', () => {
    for (let seed = 1; seed <= 10; seed += 1) {
      const level = withSeed(seed, () => makeLevel(1, 1));
      for (const shrine of level.shrines) {
        for (const relic of shrine.relics) {
          expect(LEVEL_ONE_EXCLUDE).not.toContain(relic.id);
        }
      }
      level.dispose();
    }

    // Caso forzato: rarità rara e ultimo elemento del gruppo. Senza
    // l'esclusione uscirebbero proprio Schegge e Perforanti.
    const level = withSeed(1, () => makeLevel(1, 1));
    const values = [0.65, 0.99, 0.65, 0.99, 0.65, 0.99];
    level.rng = () => (values.length ? values.shift() : 0.5);
    const shrine = level.addShrine(200);

    expect(shrine.relics).toHaveLength(CONFIG.shrines.choices);
    for (const relic of shrine.relics) {
      expect(LEVEL_ONE_EXCLUDE).not.toContain(relic.id);
    }
    level.dispose();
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

  test('alla folla massima il lato lento mostra anche -25% VEL', () => {
    const game = newGame();
    game.crowd.setCount(CONFIG.crowd.maxCount);
    const popups = [];
    game.effects.popup = (text) => popups.push(text);
    const { crowdPercent, slowFraction } = CONFIG.panels.risk;

    game.applyOperation({ kind: 'addPercent', value: crowdPercent, slow: slowFraction });

    expect(popups.some((text) => text.includes('FUOCO ×2'))).toBe(true);
    expect(popups).toContain(`-${Math.round(slowFraction * 100)}% VEL`);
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

describe('Game: il Corridore al contatto', () => {
  const canvas = document.createElement('canvas');
  const ui = new Proxy({}, { get: () => () => {} });

  test('toglie runnerLoss soldati e li conta tra le perdite delle orde', () => {
    const game = new Game({ canvas, ui, headless: true });
    game.start();
    game.startLevel(2, 20);
    game.level.buildAll();

    const horde = game.level.hordes[0];
    const runner = horde.enemies.find((enemy) => enemy.runner);
    expect(runner).toBeDefined();

    // Isola il corridore: gli altri nemici e gli ostacoli non devono entrare.
    for (const other of game.level.hordes) {
      if (other === horde) continue;
      for (const enemy of other.enemies) enemy.kill();
    }
    for (const barrel of game.level.barrels) barrel.destroy(false);
    for (const shrine of game.level.shrines) shrine.active = false;
    for (const enemy of horde.enemies) {
      if (enemy !== runner) enemy.kill();
    }
    horde.activated = true;
    runner.x = game.crowd.position.x;
    runner.z = game.crowd.position.z + 1;
    runner.target.x = runner.x;
    runner.target.z = runner.z;

    const before = game.crowd.count;
    game.update(0.016);

    expect(game.crowd.count).toBe(before - CONFIG.enemies.runnerLoss);
    expect(game.losses.orda).toBe(CONFIG.enemies.runnerLoss);
  });
});

describe('Game: reliquie che cambiano le regole', () => {
  const canvas = document.createElement('canvas');
  const ui = new Proxy({}, { get: () => () => {} });
  const newGame = () => {
    const game = new Game({ canvas, ui, headless: true });
    game.start();
    return game;
  };

  test('Perforanti e Schegge arrivano dalla run ai proiettili', () => {
    const game = newGame();
    expect(game.run.pierce).toBe(0);
    expect(game.run.splash).toBe(0);
    expect(game.bullets.pierce).toBe(0);
    expect(game.bullets.splash).toBe(0);

    game.acquireRelic(RELICS.find((relic) => relic.id === 'pierce'));
    game.acquireRelic(RELICS.find((relic) => relic.id === 'splash'));
    game.update(0.016);

    expect(game.run.pierce).toBe(1);
    expect(game.run.splash).toBe(1);
    expect(game.bullets.pierce).toBe(1);
    expect(game.bullets.splash).toBe(1);
  });

  test('il barile tesoro del livello 1 non dà Perforanti o Schegge', () => {
    const game = newGame();
    // Rarità rara e ultimo elemento del gruppo: senza l'esclusione uscirebbe
    // Schegge, l'ultima rara del catalogo.
    const values = [0.65, 0.99];
    game.level.rng = () => (values.length ? values.shift() : 0.5);

    game.grantBonus({ kind: 'relic' }, { x: 0, z: 0 });

    expect(game.relics).toHaveLength(1);
    expect(LEVEL_ONE_EXCLUDE).not.toContain(game.relics[0].id);
  });
});
