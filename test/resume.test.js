/**
 * resume.test.js — La run riparte a metà ponte.
 *
 * Gioca un pezzo di livello con `Game` headless, poi crea un secondo gioco e
 * riprende: livello, folla, reliquie e punto del ponte devono tornare come sono
 * stati salvati, non dal via.
 */
import { beforeEach, describe, expect, test } from 'bun:test';
import '../tools/dom-stub.js';
import { carriedCrowd } from '../docs/src/balance.js';
import { Game } from '../docs/src/game.js';
import { RELICS } from '../docs/src/relics.js';
import { readLevelLoadout, readRun, writeRun } from '../docs/src/storage.js';

const memory = new Map();
globalThis.window.localStorage = {
  getItem: (key) => (memory.has(key) ? memory.get(key) : null),
  setItem: (key, value) => memory.set(key, String(value)),
  removeItem: (key) => memory.delete(key),
};

const canvas = document.createElement('canvas');
const ui = new Proxy({}, { get: () => () => {} });
const DT = 1 / 60;

const newGame = () => new Game({ canvas, ui, headless: true });

/** Gioco avviato con folla abbondante: arriva al checkpoint senza morire. */
const started = () => {
  const game = newGame();
  game.start();
  game.crowd.setCount(200);
  return game;
};

/** Gioca `seconds` secondi, fermandosi se il livello finisce o la folla muore. */
const play = (game, seconds) => {
  for (let i = 0; i < Math.round(seconds / DT) && game.state === 'playing'; i += 1) {
    game.update(DT);
  }
};

beforeEach(() => memory.clear());

describe('ripresa a metà ponte', () => {
  test('folla, livello, reliquie e posizione tornano dal checkpoint', () => {
    const game = started();
    game.acquireRelic(RELICS[0]);
    play(game, 8);

    const saved = readRun();
    expect(saved.z).toBeGreaterThan(10);

    const resumed = newGame();
    expect(resumed.resume()).toBe(true);

    expect(resumed.state).toBe('playing');
    expect(resumed.levelNumber).toBe(saved.level);
    expect(resumed.crowd.count).toBe(saved.crowd);
    expect(resumed.crowd.position.z).toBeCloseTo(saved.z, 5);
    expect(resumed.relics.map((relic) => relic.id)).toEqual(saved.relics);
  });

  test('gli scudi consumati restano consumati', () => {
    const game = started();
    game.acquireRelic(RELICS.find((relic) => relic.id === 'aegis'));
    expect(game.run.shieldCharges).toBe(2);

    // Un colpo assorbito dallo scudo, poi il checkpoint ogni 2 s.
    game.damageCrowd(5);
    play(game, 3);

    const saved = readRun();
    expect(saved.shield).toBeLessThan(2);

    const resumed = newGame();
    resumed.resume();
    expect(resumed.run.shieldCharges).toBe(saved.shield);
  });

  test('dopo il boss la vittoria si ritrova al riaprire, non lo scontro', () => {
    const game = started();
    game.acquireRelic(RELICS[0]);
    // Il checkpoint a metà livello, quello che resta se si chiude prima del boss.
    play(game, 3);
    game.handleBossDefeated();

    const saved = readRun();
    expect(saved.won).toBe(true);

    const resumed = newGame();
    expect(resumed.resume()).toBe(true);
    expect(resumed.state).toBe('victory');
    expect(resumed.levelNumber).toBe(1);
    expect(resumed.crowd.count).toBe(saved.crowd);

    // "Avanti" dal livello vinto: il livello dopo, con la folla del riporto.
    const soldati = resumed.crowd.count;
    resumed.nextLevel();
    expect(resumed.state).toBe('playing');
    expect(resumed.levelNumber).toBe(2);
    expect(resumed.crowd.count).toBe(carriedCrowd(soldati, resumed.relics.length));
    expect(readRun().won).toBe(false);
  });

  test('dietro la vittoria c’è il livello vinto, non la vetrina del menu', () => {
    writeRun({ level: 3, crowd: 80, z: 100, won: true });

    const resumed = newGame();
    resumed.resume();

    expect(resumed.level.number).toBe(3);
    expect(resumed.crowd.position.z).toBeCloseTo(resumed.stopZ, 5);
    // Boss già caduto e sparito, come alla fine dello scontro vero.
    expect(resumed.level.boss.group.visible).toBe(false);
  });

  test('il carico di inizio livello resta quello di prima della ripresa', () => {
    const game = started();
    // Una reliquia raccolta a metà livello non fa parte del carico di partenza.
    game.acquireRelic(RELICS[0]);
    play(game, 8);

    const resumed = newGame();
    expect(resumed.resume()).toBe(true);
    resumed.crowd.setCount(40);
    resumed.handleBossDefeated();

    expect(readLevelLoadout(1)).toEqual({ crowd: 1, relics: [] });
  });

  test('gli ostacoli già superati non si riattivano', () => {
    const game = started();
    play(game, 8);

    const resumed = newGame();
    resumed.resume();

    // Un frame: se un pannello già passato si riattivasse, il conteggio
    // cambierebbe subito.
    const count = resumed.crowd.count;
    resumed.update(DT);
    expect(resumed.crowd.count).toBe(count);
  });

  test('il checkpoint si aggiorna mentre si avanza', () => {
    const game = started();
    play(game, 3);

    const first = readRun().z;
    play(game, 3);
    expect(readRun().z).toBeGreaterThan(first);
  });

  test('nuova partita butta il checkpoint più avanti invece di tenerlo', () => {
    writeRun({ level: 6, crowd: 30, z: 200 });

    const game = newGame();
    game.start();

    expect(readRun().level).toBe(1);
    expect(readRun().z).toBe(0);
  });

  test('il game over non cancella il checkpoint di una scheda più avanti', () => {
    const game = started();
    play(game, 3);
    expect(readRun().z).toBeGreaterThan(0);

    // Un'altra scheda ha già scritto un checkpoint più avanti.
    writeRun({ level: game.levelNumber + 2, crowd: 50, relics: [], z: 120 });

    game.handleGameOver('barile');

    expect(game.state).toBe('defeat');
    expect(readRun()).toMatchObject({ level: game.levelNumber + 2, z: 120 });
  });

  test('il game over cancella il proprio checkpoint', () => {
    const game = started();
    play(game, 3);
    expect(readRun().z).toBeGreaterThan(0);

    game.handleGameOver('barile');

    expect(readRun()).toBeNull();
  });

  test('senza run salvata non si riprende niente', () => {
    const game = newGame();
    expect(game.resume()).toBe(false);
    expect(game.state).toBe('menu');
  });
});
