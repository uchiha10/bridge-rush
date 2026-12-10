#!/usr/bin/env bun
/**
 * bump-version.js — Prepara una pubblicazione.
 *
 * Alza `VERSION` in `docs/src/config.js` di uno, così il menu del gioco mostra
 * la build nuova, e stampa la versione vecchia, quella nuova e la stringa
 * `?v=NN` da usare nell'indirizzo per saltare la cache del telefono. Non
 * committa e non pubblica: il commit e il push restano a te.
 *
 *   bun tools/bump-version.js
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const file = join(import.meta.dir, '..', 'docs', 'src', 'config.js');
const source = readFileSync(file, 'utf8');
const found = source.match(/export const VERSION = 'v(\d+)';/);

if (!found) {
  console.error(`VERSION = 'vNN' non trovata in ${file}`);
  process.exit(1);
}

const oldNumber = Number(found[1]);
const newNumber = oldNumber + 1;

writeFileSync(file, source.replace(found[0], `export const VERSION = 'v${newNumber}';`));

console.log(`versione: v${oldNumber} → v${newNumber} (in docs/src/config.js)`);
console.log(`indirizzo: https://uchiha10.github.io/bridge-rush/?v=${newNumber}`);
console.log('poi: git commit e git push, e il menu del sito deve dire v' + newNumber);
