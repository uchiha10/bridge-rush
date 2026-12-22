/**
 * levels.test.js — Stelle per livello e rigioca dei livelli vinti.
 *
 * Stelle: 3 senza perdite, 2 con perdite entro il 25% dei soldati visti nel
 * livello, 1 vincendo. Il massimo resta salvato; il menu Livelli sblocca i
 * livelli già vinti e li rigioca con la folla e le reliquie iniziali.
 */
import { beforeEach, describe, expect, test } from 'bun:test';
import '../tools/dom-stub.js';
import { starsForLevel } from '../docs/src/balance.js';
import { CONFIG } from '../docs/src/config.js';
import { Game } from '../docs/src/game.js';
import { RELICS } from '../docs/src/relics.js';
import { readLevelLoadout, readLevels, writeBest } from '../docs/src/storage.js';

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
const newGame = () => new Game({ canvas, ui, headless: true });

beforeEach(() => {
  memory.clear();
  for (const name of Object.keys(calls)) delete calls[name];
});

describe('stelle del livello', () => {
  test('3 senza perdite, 2 con poche perdite, 1 con tante', () => {
    expect(starsForLevel({}, 40)).toBe(CONFIG.scoring.maxStars);
    expect(starsForLevel({ barile: 0, boss: 0 }, 40)).toBe(CONFIG.scoring.maxStars);
    // 10 persi su 40 soldati visti (10 vivi + 10 persi): un quarto, due stelle.
    expect(starsForLevel({ barile: 10 }, 30)).toBe(CONFIG.scoring.maxStars - 1);
    expect(starsForLevel({ barile: 5, boss: 5 }, 30)).toBe(CONFIG.scoring.maxStars - 1);
    // Oltre un quarto: una stella.
    expect(starsForLevel({ barile: 11 }, 30)).toBe(1);
  });

  test('vincere un livello salva stelle e carico, e sblocca il livello', () => {
    const game = newGame();
    game.start();
    game.crowd.setCount(40);
    game.handleBossDefeated();

    expect(game.levelStars).toBe(3);
    expect(readLevels().stars[1]).toBe(3);
    expect(readLevelLoadout(1)).toEqual({ crowd: 1, relics: [] });
    expect(game.levelList()[0]).toEqual({ number: 1, stars: 3, unlocked: true });
    // Il livello 2 non è ancora stato vinto: resta chiuso.
    expect(game.startSelectedLevel(2)).toBe(false);
  });

  test('rigiocare un livello usa la folla e le reliquie di inizio livello', () => {
    const game = newGame();
    game.start();
    game.acquireRelic(RELICS[0]);
    game.crowd.setCount(60);
    game.handleBossDefeated();
    game.nextLevel();

    const startCrowd = game.crowd.count;
    const startRelics = game.relics.map((relic) => relic.id);
    expect(startCrowd).toBeGreaterThan(1);

    // Una perdita a metà livello non entra nel carico di partenza salvato.
    game.crowd.setCount(50);
    game.damageCrowd(10, null, null, 'barile');
    game.handleBossDefeated();
    expect(readLevelLoadout(2)).toEqual({ crowd: startCrowd, relics: startRelics });

    const replay = newGame();
    expect(replay.startSelectedLevel(2)).toBe(true);
    expect(replay.state).toBe('playing');
    expect(replay.levelNumber).toBe(2);
    expect(replay.crowd.count).toBe(startCrowd);
    expect(replay.relics.map((relic) => relic.id)).toEqual(startRelics);
    // Nuova run dal livello scelto: i punti ripartono da zero.
    expect(replay.score).toBe(0);
    expect(readLevelLoadout(2)).toEqual({ crowd: startCrowd, relics: startRelics });
  });

  test('rigiocare con meno stelle non cancella il record del livello', () => {
    const game = newGame();
    game.start();
    game.crowd.setCount(40);
    game.handleBossDefeated();

    const replay = newGame();
    expect(replay.startSelectedLevel(1)).toBe(true);
    replay.crowd.setCount(40);
    replay.damageCrowd(30, null, null, 'barile');
    replay.handleBossDefeated();
    replay.updateVictoryAnimation(2);

    expect(replay.levelStars).toBe(1);
    expect(readLevels().stars[1]).toBe(3);
    expect(calls.setVictory).toMatchObject({ level: 1, stars: 1, bestStars: 3 });
  });

  test('dopo una ricarica sulla vittoria restano le stelle del tentativo', () => {
    const game = newGame();
    game.start();
    game.crowd.setCount(40);
    game.handleBossDefeated();

    // Rig*, perdendo più di un quarto della folla: una sola stella.
    const replay = newGame();
    replay.startSelectedLevel(1);
    replay.crowd.setCount(40);
    replay.damageCrowd(30, null, null, 'barile');
    replay.handleBossDefeated();

    // Ricarica sulla schermata di vittoria: stesso voto del tentativo.
    const resumed = newGame();
    expect(resumed.resume()).toBe(true);
    expect(calls.setVictory).toMatchObject({ level: 1, stars: 1, bestStars: 3 });
  });

  test('un record vecchio sblocca i livelli già superati', () => {
    writeBest({ level: 4, soldiers: 10, score: 500 });
    const list = newGame().levelList();

    expect(list[0]).toMatchObject({ number: 1, stars: 0, unlocked: true });
    expect(list[2]).toMatchObject({ number: 3, stars: 0, unlocked: true });
    // Il livello del record non è per forza vinto: resta chiuso.
    expect(list[3]).toMatchObject({ number: 4, stars: 0, unlocked: false });
  });

  test('dati delle stelle rotti o impossibili si scartano', () => {
    memory.set(
      'bridgeRush.levels',
      JSON.stringify({
        stars: { 1: 9, 2: 2, 99: 3, x: 2 },
        loadouts: { 2: { crowd: 50, relics: ['aegis', 4] }, 99: { crowd: 5 } },
      })
    );
    const data = readLevels();
    expect(data.stars).toEqual({ 1: 3, 2: 2 });
    expect(data.loadouts[2]).toEqual({ crowd: 50, relics: ['aegis'] });
    expect(data.loadouts[99]).toBeUndefined();

    memory.set('bridgeRush.levels', '{rotto');
    expect(readLevels()).toEqual({ stars: {}, loadouts: {} });
  });
});
