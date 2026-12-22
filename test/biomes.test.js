/**
 * biomes.test.js — Biomi: un tema notturno ogni 4 livelli.
 *
 * Il livello 1 deve restare sul tema di sempre; oltre, palette, nebbia e
 * sagome laterali cambiano senza toccare il layout del livello.
 */
import { describe, expect, test } from 'bun:test';
import { CONFIG } from '../docs/src/config.js';
import { biomeForLevel, biomeIndexForLevel, themeForLevel } from '../docs/src/biomes.js';

describe('Biomi: un tema notturno ogni 4 livelli', () => {
  test('il livello 1 resta sul tema di sempre', () => {
    expect(biomeForLevel(1).id).toBe('porto');
    expect(themeForLevel(1)).toBe(CONFIG.biomes.list[0].theme);
    expect(themeForLevel(1).fogNear).toBe(60);
    expect(themeForLevel(1).fogFar).toBe(210);
  });

  test('cambiano ogni 4 livelli e poi ricominciano', () => {
    for (const level of [1, 2, 3, 4]) expect(biomeIndexForLevel(level)).toBe(0);
    for (const level of [5, 6, 7, 8]) expect(biomeIndexForLevel(level)).toBe(1);
    for (const level of [9, 10, 11, 12]) expect(biomeIndexForLevel(level)).toBe(2);
    for (const level of [13, 14, 16]) expect(biomeIndexForLevel(level)).toBe(0);
    for (const level of [17, 20]) expect(biomeIndexForLevel(level)).toBe(1);
    expect(biomeIndexForLevel(21)).toBe(2);
    expect(biomeIndexForLevel(0)).toBe(0);
    expect(biomeIndexForLevel(Number.NaN)).toBe(0);
  });

  test('nella run normale si vedono tutti i biomi', () => {
    const seen = new Set();
    for (let level = 1; level <= CONFIG.scoring.finalLevel; level += 1) {
      seen.add(biomeForLevel(level).id);
    }
    expect(seen.size).toBe(CONFIG.biomes.list.length);
  });

  test('ogni palette e` completa, notturna e diversa dalle altre', () => {
    const list = CONFIG.biomes.list;
    const baseKeys = Object.keys(CONFIG.biomes.list[0].theme).sort();
    const palettes = new Set();

    for (const biome of list) {
      expect(Object.keys(biome.theme).sort()).toEqual(baseKeys);
      expect(biome.theme.fogNear).toBeLessThan(biome.theme.fogFar);
      for (const [key, value] of Object.entries(biome.theme)) {
        if (key === 'fogNear' || key === 'fogFar') {
          expect(typeof value).toBe('number');
          expect(value).toBeGreaterThan(0);
        } else {
          expect(value).toMatch(/^#[0-9a-f]{6}$/i);
        }
      }
      // Notte: il cielo resta scuro (somma dei canali bassa).
      const top = biome.theme.skyTop.slice(1);
      const sum =
        parseInt(top.slice(0, 2), 16) +
        parseInt(top.slice(2, 4), 16) +
        parseInt(top.slice(4, 6), 16);
      expect(sum).toBeLessThan(120);
      palettes.add(`${biome.theme.skyTop}|${biome.theme.fog}|${biome.theme.neon}`);
    }

    expect(palettes.size).toBe(list.length);
    expect(new Set(list.map((biome) => biome.obstacles)).size).toBe(list.length);
  });
});
