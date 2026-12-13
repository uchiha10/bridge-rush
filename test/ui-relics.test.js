/**
 * ui-relics.test.js — Le pill delle reliquie nell'HUD.
 *
 * Sul telefono il tooltip del mouse non si apre, quindi il tocco sulla pill
 * deve mostrare l'effetto della reliquia giusta, e la riga sotto le pill deve
 * scrivere i moltiplicatori della run (danno e cadenza).
 *
 * La pagina vera è la fonte: il DOM finto arriva da `page-dom.js` e costruisce
 * solo gli id che `docs/index.html` ha davvero.
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { newUI, pageIds, html, restoreDocument } from './page-dom.js';
import { RELICS } from '../docs/src/relics.js';

afterAll(restoreDocument);

const heavy = RELICS[0];
const trigger = RELICS[1];

describe('pagina delle reliquie nell’HUD', () => {
  test('ha i tre id che l’HUD cerca', () => {
    for (const id of ['relics', 'build-line', 'relic-tip']) {
      expect(pageIds.has(id)).toBe(true);
    }
  });

  test('il contenitore delle reliquie è un div vuoto, e le due righe nascono nascoste', () => {
    expect(pageIds.get('relics').tagName.toLowerCase()).toBe('div');

    // Vuoto nella pagina: le pill le scrive l'HUD. Gli spazi non contano.
    const content = /<div\b[^>]*\bid="relics"[^>]*>([\s\S]*?)<\/div>/.exec(html)?.[1];
    expect(content?.trim()).toBe('');

    expect(pageIds.get('build-line').hidden).toBe(true);
    expect(pageIds.get('relic-tip').hidden).toBe(true);
  });

  test('le due righe stanno sotto le pill, in quest’ordine', () => {
    const order = [...pageIds.keys()];
    const positions = ['relics', 'build-line', 'relic-tip'].map((id) => order.indexOf(id));
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
  });
});

describe('pill delle reliquie', () => {
  test('ogni pill è un pulsante con il conteggio e l’effetto nel nome accessibile', () => {
    const ui = newUI();
    ui.setRelics([heavy, heavy, trigger]);

    const chips = ui.relicsElement.children;
    expect(chips.length).toBe(2);

    const [first, second] = chips;
    expect(first.tagName).toBe('BUTTON');
    expect(first.type).toBe('button');
    expect(first.textContent).toBe(`${heavy.chip} ×2`);
    expect(second.textContent).toBe(trigger.chip);

    expect(first.getAttribute('aria-expanded')).toBe('false');
    expect(first.getAttribute('aria-controls')).toBe('relic-tip');
    expect(first.getAttribute('aria-label')).toBe(`${heavy.name}: ${heavy.effect}`);
  });

  test('il tocco apre l’effetto giusto e un secondo tocco lo chiude', () => {
    const ui = newUI();
    ui.setRelics([heavy, heavy, trigger]);
    const [heavyChip, triggerChip] = ui.relicsElement.children;

    heavyChip.click();
    expect(ui.relicTip.hidden).toBe(false);
    expect(ui.relicTip.textContent).toBe(`${heavy.name} — ${heavy.effect} · 2 copie`);
    expect(heavyChip.getAttribute('aria-expanded')).toBe('true');

    // Un'altra pill sostituisce l'effetto, e la prima torna chiusa.
    triggerChip.click();
    expect(ui.relicTip.textContent).toBe(`${trigger.name} — ${trigger.effect}`);
    expect(heavyChip.getAttribute('aria-expanded')).toBe('false');
    expect(triggerChip.getAttribute('aria-expanded')).toBe('true');

    // Secondo tocco sulla stessa pill: l'effetto si chiude.
    triggerChip.click();
    expect(ui.relicTip.hidden).toBe(true);
    expect(triggerChip.getAttribute('aria-expanded')).toBe('false');
  });

  test('la riga della build mostra i moltiplicatori della run', () => {
    const ui = newUI();

    // Senza reliquie la riga non si vede, con una reliquia sì.
    ui.setRelics([]);
    expect(ui.buildLine.hidden).toBe(true);

    ui.setRelics([heavy]);
    expect(ui.buildLine.hidden).toBe(false);

    ui.setBuild({ damageMul: 2.4, fireRateMul: 1.25 });
    expect(ui.buildLine.textContent).toBe('Danno ×2,4 · Cadenza ×1,25');

    ui.setBuild({ damageMul: 1, fireRateMul: 1 });
    expect(ui.buildLine.textContent).toBe('Danno ×1 · Cadenza ×1');
  });
});
