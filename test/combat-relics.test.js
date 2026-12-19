/**
 * combat-relics.test.js — Regole delle reliquie Perforanti e Schegge.
 *
 * Perforanti: ogni proiettile attraversa un nemico in più. Schegge: ogni
 * nemico colpito ne fa cadere uno vicino, entro `CONFIG.combat.splashRadius`.
 * Barili e boss restano bersagli normali.
 */
import * as THREE from '../docs/vendor/three.module.js';
import { BulletPool } from '../docs/src/projectiles.js';
import { Enemy } from '../docs/src/enemies.js';
import { CONFIG } from '../docs/src/config.js';

function makePool() {
  const pool = new BulletPool(new THREE.Scene(), { ...CONFIG.combat, poolSize: 8 });
  pool.damage = 1;
  return pool;
}

function enemyAt(x, z) {
  return new Enemy(x, z).target;
}

function barrelAt(x, z) {
  return {
    x,
    z,
    radius: 0.72,
    active: true,
    hits: 0,
    hit() {
      if (!this.active) return;
      this.active = false;
      this.hits += 1;
    },
  };
}

/** Spawna un proiettile e lo aggiorna finché non colpisce o scade. */
function fire(pool, targets) {
  pool.spawn(0, 0, 0);
  for (let i = 0; i < 20 && pool.activeCount > 0; i += 1) {
    pool.update(0.05, targets);
  }
}

describe('Perforanti: i proiettili attraversano un nemico in più', () => {
  test('senza reliquia il proiettile uccide solo il primo nemico', () => {
    const pool = makePool();
    const first = enemyAt(0, 5);
    const second = enemyAt(0, 9);
    fire(pool, [first, second]);

    expect(first.active).toBe(false);
    expect(second.active).toBe(true);
  });

  test('con una carica uccide due nemici in fila', () => {
    const pool = makePool();
    pool.pierce = 1;
    const first = enemyAt(0, 5);
    const second = enemyAt(0, 9);
    const third = enemyAt(0, 13);
    fire(pool, [first, second, third]);

    expect(first.active).toBe(false);
    expect(second.active).toBe(false);
    expect(third.active).toBe(true);
  });

  test('barili e boss fermano il colpo anche con le cariche', () => {
    const pool = makePool();
    pool.pierce = 2;
    const first = enemyAt(0, 5);
    const barrel = barrelAt(0, 6.5);
    const behind = enemyAt(0, 12);
    fire(pool, [first, barrel, behind]);

    expect(first.active).toBe(false);
    expect(barrel.hits).toBe(1);
    expect(behind.active).toBe(true);
  });
});

describe('Schegge: ogni nemico colpito fa cadere un nemico vicino', () => {
  test('colpisce solo il nemico vicino, dentro il raggio', () => {
    const pool = makePool();
    pool.splash = 1;
    const target = enemyAt(0, 5);
    const near = enemyAt(1.2, 5);
    const far = enemyAt(4, 5);
    fire(pool, [target, near, far]);

    expect(target.active).toBe(false);
    expect(near.active).toBe(false);
    expect(far.active).toBe(true);
  });

  test('con più cariche cadono più nemici vicini', () => {
    const pool = makePool();
    pool.splash = 2;
    const target = enemyAt(0, 5);
    const nearA = enemyAt(1.2, 5);
    const nearB = enemyAt(-1.2, 5);
    const far = enemyAt(4, 5);
    fire(pool, [target, nearA, nearB, far]);

    expect(target.active).toBe(false);
    expect(nearA.active).toBe(false);
    expect(nearB.active).toBe(false);
    expect(far.active).toBe(true);
  });

  test('il colpo su un barile non genera schegge', () => {
    const pool = makePool();
    pool.splash = 1;
    const barrel = barrelAt(0, 5);
    const enemy = enemyAt(1.2, 5);
    fire(pool, [barrel, enemy]);

    expect(barrel.hits).toBe(1);
    expect(enemy.active).toBe(true);
  });

  test('con Perforanti ogni nemico trafitto genera le sue Schegge', () => {
    const pool = makePool();
    pool.pierce = 1;
    pool.splash = 1;
    const first = enemyAt(0, 5);
    const nearFirst = enemyAt(1.2, 5);
    const second = enemyAt(0, 9);
    const nearSecond = enemyAt(1.2, 9);
    const far = enemyAt(4, 9);
    fire(pool, [first, nearFirst, second, nearSecond, far]);

    expect(first.active).toBe(false);
    expect(nearFirst.active).toBe(false);
    expect(second.active).toBe(false);
    expect(nearSecond.active).toBe(false);
    expect(far.active).toBe(true);
  });
});

