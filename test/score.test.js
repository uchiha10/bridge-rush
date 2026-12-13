/**
 * score.test.js — Punti della run e traguardo finale.
 *
 * I punti si sommano a ogni boss battuto: soldati vivi, reliquie e livello. Il
 * boss dell'ultimo livello chiude la run: niente livello dopo, e il record dei
 * punti si salva.
 */
import { beforeEach, describe, expect, test } from 'bun:test';
import '../tools/dom-stub.js';
import { levelScore } from '../docs/src/balance.js';
import { CONFIG } from '../docs/src/config.js';
import { Game } from '../docs/src/game.js';
import { readBest, readRun } from '../docs/src/storage.js';

const memory = new Map();
globalThis.window.localStorage = {
  getItem: (key) => (memory.has(key) ? memory.get(key) : null),
  setItem: (key, value) => memory.set(key, String(value)),
  removeItem: (key) => memory.delete(key),
};

/** UI finta: ogni chiamata finisce in `calls`, con il suo argomento. */
const calls = {};
const ui = new Proxy(
  {},
  {
    get: (_, name) => (payload) => {
      calls[name] = payload;
    },
  }
);

const canvas = document.createElement('canvas');
const finalLevel = CONFIG.scoring.finalLevel;

const newGame = () => new Game({ canvas, ui, headless: true });

beforeEach(() => {
  memory.clear();
  for (const name of Object.keys(calls)) delete calls[name];
});

describe('punti della run', () => {
  test('un livello vinto vale soldati, reliquie e livello', () => {
    expect(levelScore(3, 40, 2)).toBe(40 * 10 + 2 * 250 + 3 * 500);
  });

  test('il boss battuto aggiunge i punti al totale', () => {
    const game = newGame();
    game.start();
    game.crowd.setCount(40);

    game.handleBossDefeated();

    expect(game.score).toBe(levelScore(1, 40, 0));
    // L'HUD riceve il totale, e il checkpoint lo porta con sé.
    expect(calls.setScore).toBe(game.score);
    expect(readRun().score).toBe(game.score);
  });

  test('una nuova run riparte da zero punti', () => {
    const game = newGame();
    game.start();
    game.handleBossDefeated();
    game.start();

    expect(game.score).toBe(0);
  });
});

describe('record dei punti', () => {
  test('entrare in un livello nuovo non cancella i punti del record', () => {
    const game = newGame();
    game.start();
    game.score = 4200;
    game.updateBestScore();

    game.startLevel(2, 40);

    expect(readBest().level).toBe(2);
    expect(readBest().score).toBe(4200);
  });
});

describe('traguardo finale', () => {
  test(`il boss del livello ${finalLevel} chiude la run`, () => {
    const game = newGame();
    game.startLevel(finalLevel, 40);

    game.handleBossDefeated();
    game.updateVictoryAnimation(2);

    expect(game.state).toBe('final');
    expect(calls.setFinal).toMatchObject({ level: finalLevel, score: game.score });
    // Run finita: non resta niente da riprendere, e il record dei punti è salvo.
    expect(readRun()).toBeNull();
    expect(readBest().score).toBe(game.score);
  });

  test('prima del traguardo la vittoria lascia passare al livello dopo', () => {
    const game = newGame();
    game.startLevel(finalLevel - 1, 40);

    game.handleBossDefeated();
    game.updateVictoryAnimation(2);

    expect(game.state).toBe('victory');
    expect(readRun().won).toBe(true);
  });
});
