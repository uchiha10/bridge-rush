# Bridge Rush

Prototipo giocabile di crowd runner 3D verticale in stile Last War, fatto con Three.js.
Guida la folla lungo un ponte, passa sui pannelli matematici per moltiplicare i soldati
(il primo è sempre `+10 / −5`, gli altri sono percentuali), evita i barili, affronta le
orde e abbatte il boss finale a fasi, colpendo il suo punto debole.

- Formato verticale 9:16, controlli touch o mouse (trascina per spostare la folla).
- Fuoco automatico, formazione circolare, livello da 300 m, boss con attacchi a corsia.
- Elementi roguelike: ogni santuario offre tre reliquie (comune, rara o leggendaria) e la
  folla ottiene quella del piedistallo che attraversa. Le reliquie valgono per tutta la run:
  restano anche nei livelli successivi e si perdono solo con il game over. Si sommano tra
  loro (danno, cadenza, velocità, reclute, scudi) con rendimenti decrescenti: la prima copia
  di una reliquia vale l'effetto pieno del catalogo, le successive una quota via via minore
  (`stackDecay` in `docs/src/config.js`), così accumulare la stessa reliquia non fa esplodere
  il danno rispetto agli HP. Qualche barile "tesoro" ne lascia una.
  La folla invece riparte dal singolo soldato a ogni livello: la run è la serie di livelli
  che sopravvive al game over, non la folla. Per compensare le reliquie accumulate boss e
  barili crescono a due tratti: le prime `hpEarlyLevels` transizioni (dal livello 1 al
  livello `hpEarlyLevels + 1`) sono più rapide (`hpEarlyGrowth`), perché le reliquie
  iniziali rendono molto più di quelle avanzate, poi si passa alla crescita di regime
  (`hpGrowthPerLevel`), tutti in `docs/src/config.js`; il livello 1 resta invariato.
- Ponte largo 11 unità, con tre corsie per i santuari; anche gli attacchi del boss
  coprono tutta la larghezza, quindi non ci sono zone sicure ai bordi.

## Provarlo dal telefono

**https://uchiha10.github.io/bridge-rush/**

Servito da GitHub Pages, che pubblica la cartella [`docs/`](docs). Apri il link e tocca
"Tocca per iniziare".

## Avviarlo in locale

Serve [Bun](https://bun.sh). Nella cartella del progetto:

```bash
bun server.js
```

Poi apri <http://127.0.0.1:5189>. Il server serve `docs/`, la stessa cartella pubblicata
su GitHub Pages. Non serve installare nulla: Three.js è già in `docs/vendor/`.

Il gioco è interamente statico (ES modules), quindi va bene qualsiasi server statico
puntato su `docs/`: `server.js` esiste solo per comodità, perché i moduli non funzionano
aprendo `index.html` con `file://`.

## Struttura

Il sito pubblicato vive interamente in `docs/` (sorgente di GitHub Pages); la radice del
repo resta libera per script e build future.

| Percorso | Contenuto |
| --- | --- |
| `docs/index.html`, `docs/styles.css` | Pagina e interfaccia (HUD, menu, vittoria, game over) |
| `docs/src/main.js` | Bootstrap del gioco |
| `docs/src/game.js`, `docs/src/level.js`, `docs/src/world.js` | Loop, livelli, ponte e ambiente |
| `docs/src/crowd.js`, `docs/src/projectiles.js`, `docs/src/enemies.js` | Folla, proiettili, orde |
| `docs/src/boss.js` | Boss a fasi, core, telegrafi delle corsie |
| `docs/src/panels.js`, `docs/src/barrels.js`, `docs/src/effects.js` | Pannelli matematici, barili, particelle |
| `docs/src/relics.js`, `docs/src/shrine.js` | Catalogo delle reliquie roguelike e santuari con tre scelte |
| `docs/src/config.js`, `docs/src/balance.js` | Parametri di gioco e bilanciamento |
| `server.js` | Server statico locale su `docs/` |
| `tools/relic-curve.js` | Simulazione ripetibile della curva reliquie/HP (`bun tools/relic-curve.js`) |
| `test/math.test.js` | Test della matematica pura (`bun test`) |

### Misurare la curva delle reliquie

```sh
bun tools/relic-curve.js                       # livelli 1-14
bun tools/relic-curve.js --levels=20
bun tools/relic-curve.js --decay=0.9 --hp-growth=0.8
```

Usa `relics.js`, `balance.js` e `config.js` veri e i santuari generati da `level.js`,
quindi le offerte sono esattamente quelle della partita (nessun rng separato). A ogni
santuario prende la reliquia con il guadagno di DPS maggiore e stampa, per livello, DPS
accumulato, crescita del livello, HP e rapporto tra i due. La simulazione è deterministica;
senza `--decay`/`--hp-growth` legge i valori dal config.

### Test

```sh
bun test
```

Coprono la matematica pura, senza DOM né 3D: `formatCompact` (999, 1.000, 999,7 k),
`levelDurability` (il livello 1 vale 1, poi i due tratti), `stackWeight` (rendimenti
decrescenti con il minimo) e `rollChoices` (scelte distinte, deterministiche e mai
`undefined`, anche a catalogo esaurito).
