/**
 * errors.test.js — Cosa apre lo scudo d'errore.
 *
 * Il pannello deve comparire per gli errori veri e per gli script che non si
 * caricano. Per un'icona o un'immagine mancante no: coprirebbe la partita per
 * niente. Qui si prova la decisione senza browser: basta un `window` con
 * `addEventListener` per importare il modulo.
 */
import { describe, expect, test } from 'bun:test';

globalThis.window ??= {};
globalThis.window.addEventListener ??= () => {};

const { addError, copyError, createThrottle, entryText, errorText } = await import(
  '../docs/src/errors.js'
);

describe('scudo d’errore: cosa lo apre', () => {
  test('un errore vero sì', () => {
    expect(errorText({ error: new TypeError('rotto') })).toContain('TypeError: rotto');
  });

  test('un errore di script senza oggetto sì, con il file e la riga', () => {
    const text = errorText({
      message: 'Unexpected token',
      filename: 'src/game.js',
      lineno: 3,
      colno: 7,
    });
    expect(text).toContain('Unexpected token');
    expect(text).toContain('src/game.js:3:7');
  });

  test('un’icona o un’immagine che non si carica no', () => {
    expect(errorText({ target: { tagName: 'IMG', src: 'icons/icon-192.png' } })).toBeNull();
    expect(errorText({ target: { tagName: 'LINK', href: 'styles.css' } })).toBeNull();
    expect(errorText({ target: { tagName: 'AUDIO', src: 'boom.mp3' } })).toBeNull();
  });

  test('uno script che non si carica sì, con il percorso', () => {
    expect(errorText({ target: { tagName: 'SCRIPT', src: 'src/game.js' } })).toBe(
      'Risorsa non caricata: src/game.js'
    );
  });

  test('uno script senza percorso si vede lo stesso', () => {
    expect(errorText({ target: { tagName: 'SCRIPT' } })).toBe('Risorsa non caricata');
    // Tag in minuscolo: capita con un taglio SVG, non deve sfuggire al filtro.
    expect(errorText({ target: { tagName: 'script', src: 'x.js' } })).toBe(
      'Risorsa non caricata: x.js'
    );
  });

  test('un errore lanciato come stringa sì', () => {
    expect(errorText({ error: 'boom' })).toBe('boom');
  });

  test('un messaggio che non è testo non apre niente', () => {
    expect(errorText({ message: 42 })).toBeNull();
    expect(errorText({ target: { tagName: 'IMG' }, message: '' })).toBeNull();
  });

  test('un evento senza informazioni non apre niente', () => {
    expect(errorText({})).toBeNull();
    expect(errorText(undefined)).toBeNull();
    expect(errorText(null)).toBeNull();
  });
});

describe('scudo d’errore: errori ripetuti', () => {
  const stack = 'Error: x is not a function\n    at game.js:10';

  test('lo stesso errore si conta invece di ripeterlo', () => {
    const entries = [];
    addError(entries, stack);
    // La prima volta il testo sta da solo, senza conteggio.
    expect(entryText(entries[0])).toBe(stack);

    for (let i = 1; i < 40; i += 1) addError(entries, stack);
    expect(entries).toHaveLength(1);
    expect(entries[0].count).toBe(40);
    expect(entryText(entries[0])).toBe(`${stack}\n  ×40 volte`);
  });

  test('un errore ripetuto non cambia posto nella lista', () => {
    const entries = [];
    addError(entries, 'Error: primo');
    addError(entries, stack);
    addError(entries, 'Error: primo');

    expect(entries.map((entry) => entry.text)).toEqual(['Error: primo', stack]);
    expect(entries.map((entry) => entry.count)).toEqual([2, 1]);
  });

  test('il testo si riscrive al massimo ogni 250 ms, con l’ultimo conteggio', () => {
    let now = 1000;
    let pending = null;
    const drawn = [];

    const schedule = createThrottle((text) => drawn.push(text), {
      now: () => now,
      startTimer: (callback, delay) => {
        pending = { callback, delay };
        return 1;
      },
    });

    schedule('uno');
    schedule('due');
    schedule('tre');
    now += 100;
    schedule('quattro');

    // La prima scrittura è immediata, le altre in mezzo a quel periodo no.
    expect(drawn).toEqual(['uno']);
    expect(pending.delay).toBe(250);

    // Allo scadere si scrive l'ultimo testo arrivato, non quelli saltati.
    now += 150;
    pending.callback();
    expect(drawn).toEqual(['uno', 'quattro']);

    // Passato l'intervallo si torna a scrivere subito.
    now += 300;
    schedule('cinque');
    expect(drawn).toEqual(['uno', 'quattro', 'cinque']);
  });

  test('copiare cancella il salvataggio, ma solo se la copia riesce', async () => {
    let forgotten = 0;
    const forget = () => {
      forgotten += 1;
    };

    expect(await copyError('testo', async () => true, forget)).toBe(true);
    expect(forgotten).toBe(1);

    // Copia fallita: il testo deve restare, è l'unica copia che c'è.
    expect(await copyError('testo', async () => false, forget)).toBe(false);
    expect(forgotten).toBe(1);
  });

  test('errori diversi restano separati, al massimo sei', () => {
    const entries = [];
    for (let i = 1; i <= 9; i += 1) addError(entries, `Error: #${i}`);

    expect(entries).toHaveLength(6);
    // I primi tre sono usciti: resta la coda, la più recente.
    expect(entries.map((entry) => entry.text)).toEqual([
      'Error: #4',
      'Error: #5',
      'Error: #6',
      'Error: #7',
      'Error: #8',
      'Error: #9',
    ]);
  });
});
