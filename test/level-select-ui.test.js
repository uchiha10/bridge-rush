/**
 * level-select-ui.test.js — Menu Livelli e stelle nella pagina vera.
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { newUI, pageIds, restoreDocument } from './page-dom.js';

afterAll(restoreDocument);

describe('menu Livelli', () => {
  test('la pagina ha pulsante, schermata e stelle di vittoria e traguardo', () => {
    for (const id of [
      'btn-levels',
      'levels-grid',
      'levels-total',
      'btn-levels-back',
      'victory-stars',
      'final-stars',
    ]) {
      expect(pageIds.has(id)).toBe(true);
    }
  });

  test('mostra stelle, blocca i livelli chiusi e apre quelli sbloccati', () => {
    const picked = [];
    const ui = newUI({ onSelectLevel: (level) => picked.push(level) });
    ui.setLevels([
      { number: 1, stars: 3, unlocked: true },
      { number: 2, stars: 1, unlocked: true },
      { number: 3, stars: 0, unlocked: false },
    ]);

    const tiles = ui.levelsGrid.children;
    expect(tiles.length).toBe(3);
    expect(ui.levelsTotal.textContent).toBe('4 / 9 stelle');
    expect(tiles[0].getAttribute('aria-label')).toBe('Livello 1, 3 stelle su 3');
    expect(tiles[0].children[1].textContent).toBe('★★★');
    expect(tiles[1].children[1].textContent).toBe('★☆☆');
    expect(tiles[2].disabled).toBe(true);
    expect(tiles[2].children[1].textContent).toBe('🔒');

    tiles[0].click();
    tiles[1].click();
    tiles[2].click();
    expect(picked).toEqual([1, 2]);
  });

  test('la vittoria mostra le stelle del livello', () => {
    const ui = newUI();
    ui.setVictory({
      level: 2,
      soldiers: 30,
      relics: 1,
      score: 1200,
      losses: {},
      stars: 2,
      bestStars: 2,
    });

    expect(ui.victoryStars.textContent).toBe('★★☆');
    expect(ui.victoryStars.getAttribute('aria-label')).toBe('2 stelle su 3');
  });
});
