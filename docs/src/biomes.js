/**
 * biomes.js — Scelta del bioma in base al livello.
 *
 * Un bioma dura `CONFIG.biomes.every` livelli (4) e poi lascia il posto al
 * successivo; dopo l'ultimo si ricomincia. Cambiano solo palette, nebbia e
 * sagome laterali: il gioco e il layout del livello non dipendono dal bioma.
 */
import { CONFIG } from './config.js';

/** Indice del bioma per il livello indicato (livelli sotto 1 → primo bioma). */
export function biomeIndexForLevel(level) {
  const { every, list } = CONFIG.biomes;
  const number = Math.max(1, Math.floor(Number(level) || 1));
  return Math.floor((number - 1) / every) % list.length;
}

/** Bioma del livello: id, nome, tema e tipo di ostacoli laterali. */
export function biomeForLevel(level) {
  return CONFIG.biomes.list[biomeIndexForLevel(level)];
}

/** Palette del bioma del livello. */
export function themeForLevel(level) {
  return biomeForLevel(level).theme;
}
