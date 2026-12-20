/**
 * enemies.test.js — Il Corridore: nemico veloce che chiede una priorità.
 *
 * È il primo nemico dell'orda (dal livello 2), corre più degli altri e se
 * tocca la folla porta via `runnerLoss` soldati invece di uno. Senza corridori
 * l'orda resta identica a prima.
 */
import { describe, expect, test } from 'bun:test';
import * as THREE from '../docs/vendor/three.module.js';
import { Horde } from '../docs/src/enemies.js';
import { CONFIG } from '../docs/src/config.js';

function makeHorde({ runners = 0, count = 5, z = 0, rng = () => 0.5 } = {}) {
  const root = new THREE.Group();
  const horde = new Horde(root, {
    z,
    count,
    spreadX: CONFIG.enemies.spreadX,
    spreadZ: CONFIG.enemies.spreadZ,
    rng,
    runners,
  });
  return { horde, root };
}

describe('Corridore: nemico veloce con una priorità', () => {
  test('sta in testa, ha velocità e perdita proprie e un segnale visibile', () => {
    const { horde, root } = makeHorde({ runners: CONFIG.enemies.runnerPerHorde });
    const runner = horde.enemies[0];

    expect(horde.runnerCount).toBe(CONFIG.enemies.runnerPerHorde);
    expect(runner.runner).toBe(true);
    expect(runner.speed).toBe(CONFIG.enemies.runnerSpeed);
    expect(runner.hits).toBe(CONFIG.enemies.runnerHits);
    expect(runner.contactLoss).toBe(CONFIG.enemies.runnerLoss);
    // Il Corridore parte fuori dal bordo del ponte; i nemici normali restano dentro.
    const halfDeck = CONFIG.bridge.deckWidth / 2;
    expect(Math.abs(runner.x)).toBeGreaterThan(halfDeck);
    for (const enemy of horde.enemies.slice(CONFIG.enemies.runnerPerHorde)) {
      expect(Math.abs(enemy.x)).toBeLessThan(halfDeck);
    }
    expect(runner.speed).toBeGreaterThan(CONFIG.enemies.speed);
    expect(runner.contactLoss).toBeGreaterThan(1);

    for (const enemy of horde.enemies.slice(CONFIG.enemies.runnerPerHorde)) {
      expect(enemy.runner).toBe(false);
      expect(enemy.speed).toBe(CONFIG.enemies.speed);
      expect(enemy.hits).toBe(1);
      expect(enemy.contactLoss).toBe(1);
    }

    expect(horde.runnerViews).toHaveLength(CONFIG.enemies.runnerPerHorde);
    expect(horde.runnerViews[0].group.visible).toBe(true);
    // Corpo + punto esclamativo sopra la testa.
    expect(horde.runnerViews[0].group.children).toHaveLength(2);
    // I nemici normali restano nelle due istanze di sempre.
    expect(root.children).toHaveLength(3);
  });

  test('senza corridori l’orda resta quella di prima', () => {
    const { horde, root } = makeHorde({ runners: 0 });

    expect(horde.runnerCount).toBe(0);
    expect(horde.runnerViews).toHaveLength(0);
    expect(root.children).toHaveLength(2);
    expect(horde.enemies.every((enemy) => !enemy.runner && enemy.contactLoss === 1)).toBe(
      true
    );
  });

  test('regge runnerHits colpi prima di cadere, il nemico normale uno solo', () => {
    expect(CONFIG.enemies.runnerHits).toBeGreaterThan(1);
    const { horde } = makeHorde({ runners: 1, count: 2 });
    const [runner, grunt] = horde.enemies;

    for (let i = 1; i < CONFIG.enemies.runnerHits; i += 1) {
      runner.target.hit(1);
      expect(runner.alive).toBe(true);
      expect(runner.target.active).toBe(true);
      expect(runner.hitFlash).toBeGreaterThan(0);
    }
    runner.target.hit(1);
    expect(runner.alive).toBe(false);
    expect(runner.target.active).toBe(false);

    grunt.target.hit(1);
    expect(grunt.alive).toBe(false);
  });

  test('si avvicina più in fretta degli altri nemici', () => {
    const { horde } = makeHorde({ runners: 1, count: 2 });
    const [runner, grunt] = horde.enemies;
    runner.x = grunt.x = 0;
    runner.z = grunt.z = 40;
    horde.activated = true;

    horde.update(0.5, 0, { position: { x: 0, z: -100 }, radius: 1 }, { damageCrowd() {} });

    expect(runner.z).toBeCloseTo(40 - CONFIG.enemies.runnerSpeed * 0.5, 6);
    expect(grunt.z).toBeCloseTo(40 - CONFIG.enemies.speed * 0.5, 6);
    expect(runner.z).toBeLessThan(grunt.z);
  });

  test('al contatto toglie più soldati di un nemico normale', () => {
    const hit = (runnerFirst) => {
      const { horde } = makeHorde({ runners: runnerFirst ? 1 : 0, count: 2 });
      horde.activated = true;
      for (const enemy of horde.enemies) {
        enemy.x = 0;
        enemy.z = 30;
        enemy.target.x = 0;
        enemy.target.z = 30;
      }
      const target = horde.enemies.find((enemy) => enemy.runner === runnerFirst);
      target.x = 0;
      target.z = 0.2;
      target.target.x = 0;
      target.target.z = 0.2;

      const hits = [];
      const game = {
        damageCrowd(amount, position, label, cause) {
          hits.push({ amount, label, cause });
        },
      };
      horde.update(0.016, 0, { position: { x: 0, z: 0 }, radius: 1 }, game);
      return { target, hits };
    };

    const runner = hit(true);
    expect(runner.target.alive).toBe(false);
    expect(runner.hits).toEqual([
      { amount: CONFIG.enemies.runnerLoss, label: `-${CONFIG.enemies.runnerLoss}`, cause: 'orda' },
    ]);

    const grunt = hit(false);
    expect(grunt.target.alive).toBe(false);
    expect(grunt.hits).toEqual([{ amount: 1, label: '-1', cause: 'orda' }]);
  });
});
