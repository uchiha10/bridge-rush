/**
 * quality.test.js — Qualità grafica automatica e scelta manuale.
 *
 * Senza una scelta del giocatore, dopo qualche secondo sotto la soglia degli
 * fps la qualità scende di un gradino e resta salvata. Una scelta manuale
 * blocca la discesa anche dopo una ricarica.
 */
import { beforeEach, describe, expect, test } from 'bun:test';
import '../tools/dom-stub.js';
import { CONFIG } from '../docs/src/config.js';
import { Game } from '../docs/src/game.js';
import { readQuality, readQualityPinned } from '../docs/src/storage.js';

const memory = new Map();
globalThis.window.localStorage = {
  getItem: (key) => (memory.has(key) ? memory.get(key) : null),
  setItem: (key, value) => memory.set(key, String(value)),
  removeItem: (key) => memory.delete(key),
};

const canvas = document.createElement('canvas');
const ui = new Proxy({}, { get: () => () => {} });
const newGame = () => new Game({ canvas, ui, headless: true });
const { minFps, seconds } = CONFIG.graphics.autoQuality;

beforeEach(() => memory.clear());

describe('qualità automatica', () => {
  test('scende di un gradino solo dopo abbastanza campioni bassi', () => {
    const game = newGame();
    expect(game.quality).toBe('high');

    game.autoQualityStep(minFps - 1, seconds / 2);
    expect(game.quality).toBe('high');

    // Un campione comodo azzera il conteggio: niente discesa a singhiozzo.
    game.autoQualityStep(minFps, seconds / 2);
    game.autoQualityStep(minFps - 1, seconds / 2);
    expect(game.quality).toBe('high');

    game.autoQualityStep(minFps - 1, seconds / 2);
    expect(game.quality).toBe('medium');
    expect(readQuality()).toBe('medium');

    game.autoQualityStep(minFps - 1, seconds);
    expect(game.quality).toBe('low');
    expect(readQuality()).toBe('low');
  });

  test('la scelta manuale blocca la discesa anche dopo una ricarica', () => {
    const game = newGame();
    game.setQuality('high');
    expect(readQualityPinned()).toBe(true);

    const reloaded = newGame();
    reloaded.autoQualityStep(minFps - 1, seconds * 2);

    expect(reloaded.qualityPinned).toBe(true);
    expect(reloaded.quality).toBe('high');
    expect(readQuality()).toBe('high');
  });
});
