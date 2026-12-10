#!/usr/bin/env bun
/**
 * bump-version.js — Prepara una pubblicazione.
 *
 * Alza di uno `VERSION` in `docs/src/config.js` (la build mostrata nel menu) e
 * `VERSION` in `docs/sw.js` (il nome della cache del service worker, così il
 * telefono scarica la build nuova invece di restare sulla vecchia). Stampa la
 * versione vecchia, quella nuova e la stringa `?v=NN` da usare nell'indirizzo.
 * Non committa e non pubblica: il commit e il push restano a te.
 *
 *   bun tools/bump-version.js
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const configFile = join(import.meta.dir, '..', 'docs', 'src', 'config.js');
const swFile = join(import.meta.dir, '..', 'docs', 'sw.js');

const config = readFileSync(configFile, 'utf8');
const sw = readFileSync(swFile, 'utf8');
const found = config.match(/export const VERSION = 'v(\d+)';/);
const swPattern = /^const VERSION = 'v\d+';/m;

// Se una delle due righe manca non si tocca niente: meglio fermarsi che
// pubblicare con il numero di versione e la cache disallineati.
if (!found || !swPattern.test(sw)) {
  console.error(`VERSION = 'vNN' non trovata in ${configFile} o in ${swFile}`);
  process.exit(1);
}

const oldNumber = Number(found[1]);
const newNumber = oldNumber + 1;

writeFileSync(configFile, config.replace(found[0], `export const VERSION = 'v${newNumber}';`));
writeFileSync(swFile, sw.replace(swPattern, `const VERSION = 'v${newNumber}';`));

console.log(`versione: v${oldNumber} → v${newNumber} (config.js e sw.js)`);
console.log(`indirizzo: https://uchiha10.github.io/bridge-rush/?v=${newNumber}`);
console.log(`poi: git commit e git push, e il menu del sito deve dire v${newNumber}`);
