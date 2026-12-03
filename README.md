# Bridge Rush

Prototipo giocabile di crowd runner 3D verticale in stile Last War, fatto con Three.js.
Guida la folla lungo un ponte, passa sui pannelli matematici per moltiplicare i soldati
(il primo è sempre `+10 / −5`, gli altri sono percentuali), evita i barili, affronta le
orde e abbatte il boss finale a fasi, colpendo il suo punto debole.

- Formato verticale 9:16, controlli touch o mouse (trascina per spostare la folla).
- Fuoco automatico, formazione circolare, livello da 300 m, boss con attacchi a corsia.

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
| `docs/src/config.js`, `docs/src/balance.js` | Parametri di gioco e bilanciamento |
| `server.js` | Server statico locale su `docs/` |
