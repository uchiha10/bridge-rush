/**
 * Regressione su `Level`: all'ingaggio gli HP del boss devono usare la potenza
 * corrente della run (reliquie raccolte nel livello comprese), non quella di
 * inizio livello. La simulazione replica questa logica, ma senza un test sul
 * codice vero una divergenza passerebbe inosservata.
 */
import '../tools/dom-stub.js';
import * as THREE from '../docs/vendor/three.module.js';
import { Level } from '../docs/src/level.js';
import { CONFIG } from '../docs/src/config.js';
import { bossHp, bossHpForLevel } from '../docs/src/balance.js';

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
