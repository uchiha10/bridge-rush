# Bridge Rush

Prototipo giocabile di crowd runner 3D verticale in stile Last War, fatto con Three.js.
Guida la folla lungo un ponte, passa sui pannelli matematici per moltiplicare i soldati
(il primo è sempre `+10 / −5`, gli altri sono percentuali), evita i barili, affronta le
orde e abbatte il boss finale a fasi, colpendo il suo punto debole.

- Formato verticale 9:16, controlli touch o mouse (trascina per spostare la folla).
- Fuoco automatico, formazione circolare, livello da 300 m, boss con attacchi a corsia.

## Provarlo dal telefono

**https://uchiha10.github.io/bridge-rush/**

Servito da GitHub Pages: apri il link e tocca "Tocca per iniziare".

## Avviarlo in locale

Serve [Bun](https://bun.sh). Nella cartella del progetto:

```bash
bun server.js
```

Poi apri <http://127.0.0.1:5189>. Non serve installare nulla: Three.js è già in `vendor/`.

Il gioco è interamente statico (ES modules), quindi va bene qualsiasi server statico:
`server.js` esiste solo per comodità, perché i moduli non funzionano aprendo `index.html`
con `file://`.

## Struttura

| Percorso | Contenuto |
| --- | --- |
| `index.html`, `styles.css` | Pagina e interfaccia (HUD, menu, vittoria, game over) |
| `src/main.js` | Bootstrap del gioco |
| `src/game.js`, `src/level.js`, `src/world.js` | Loop, livelli, ponte e ambiente |
| `src/crowd.js`, `src/projectiles.js`, `src/enemies.js` | Folla, proiettili, orde |
| `src/boss.js` | Boss a fasi, core, telegrafi delle corsie |
| `src/panels.js`, `src/barrels.js`, `src/effects.js` | Pannelli matematici, barili, particelle |
| `src/config.js`, `src/balance.js` | Parametri di gioco e bilanciamento |
