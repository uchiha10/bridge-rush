# Bridge Rush

Prototipo giocabile di crowd runner 3D verticale in stile Last War, fatto con Three.js.
Guida la folla lungo un ponte, passa sui pannelli matematici per moltiplicare i soldati
(il primo è sempre `+10 / −5`, gli altri affiancano una percentuale e una quantità fissa:
quale convenga dipende dai soldati che hai in quel momento, quindi la scelta va
letta e calcolata: nessun cartello dice quale lato è meglio. I cartelli scrivono
sempre `SOLDATI`; dal livello 2 alcuni pannelli sono patti a rischio: `+30% SOLDATI`
ma `−25% VEL` fino a fine livello, oppure `−10% SOLDATI` e una reliquia casuale (il
cartello mostra l'effetto breve in grande e sotto costo e nome); con la folla al massimo
(`crowd.maxCount`) i soldati che il tetto non lascia entrare diventano secondi di fuoco
rapido ×2, uno ogni 40 soldati e mai meno di uno — la stessa regola vale per i pannelli,
per i premi dei barili e per il saccheggio), evita i barili — alcuni
corazzati, che si aprono solo da vicino — affronta le orde (dai livelli alti arrivano
anche di lato) e abbatte il boss finale a fasi, colpendo il suo punto debole.
Dal livello 2 ogni orda ha in testa un Corridore: un nemico arancione con un punto
esclamativo sopra la testa, più veloce degli altri (`enemies.runnerSpeed`), che
regge `enemies.runnerHits` colpi (2) prima di cadere e arriva da fuori il bordo
del ponte (`enemies.runnerFromSide`), alternando il lato a ogni orda, quindi il
fuoco frontale lo copre solo negli ultimi metri. Se arriva alla folla porta via `enemies.runnerLoss` soldati (3)
invece di uno: va abbattuto subito, spostando la folla sulla sua colonna. Il
livello 1 non ha corridori e resta identico.
Dal livello 2 ogni orda ha anche un Esplosivo: nemico viola con miccia, più
lento degli altri (`enemies.explosiveSpeed`), che si ferma a
`explosiveTriggerDistance` e accende un cerchio arancione a terra. Dopo
`explosiveFuseSeconds` scoppia e toglie `explosiveDamageFraction` della folla
se il centro è ancora dentro `explosiveRadius`; si può abbattere prima dello
scoppio (un colpo, `explosiveHits`) e chi esce dal cerchio non perde nulla.
Il livello 1 resta senza esplosivi.

Ogni 4 livelli cambia il bioma, sempre di notte: livelli 1-4 «Porto al neon»
(il tema di sempre, livello 1 compreso), 5-8 «Scogliera verde», 9-12
«Cratere di rame», poi si ricomincia. Cambiano palette del cielo, acqua, ponte
e neon, fitta della nebbia e sagome laterali (citta` lontana, scogli, guglie);
layout, ostacoli, numeri e difficolta` non dipendono dal bioma.

- Formato verticale 9:16, controlli touch o mouse (trascina per spostare la folla) e
  frecce / A-D sulla tastiera.
- Dal livello 2 pannelli, barili e orde seguono schemi curati (`patterns.js`): il
  primo è un'apertura sicura col pannello, lo schema dopo cambia il tipo dominante
  (pannelli, barili o orde) e non ripete gli ultimi due, e tra uno schema e l'altro
  non si attaccano due ostacoli uguali. Gli schemi con più orde arrivano dal livello 4,
  per non sommare troppe orde con pochi soldati. Il livello 1 resta sulla sequenza fissa di prima.
- Fuoco automatico, formazione circolare, livello da 300 m, boss con attacchi a corsia.
- Audio procedurale (WebAudio, nessun file da caricare) con pulsante mute nell'HUD; la
  preferenza è salvata in `localStorage`, come il record del livello più alto (mostrato nel
  menu e nel game over, che ora dice anche DA COSA è morta la folla: barile, orda, slam o
  pannello).
- La run si salva ogni pochi secondi (`localStorage`, `storage.js`): chiudendo la scheda il
  menu offre "Riprendi" con lo stesso livello, la stessa folla, le stesse reliquie, gli
  stessi scudi ancora carichi (quelli consumati non tornano) e lo stesso punto del ponte; il
  game over la cancella e i dati rotti vengono scartati. La scena
  3D non si salva: il livello si ricostruisce uguale (seed del numero) e la folla torna al
  punto salvato, con pannelli, barili e santuari superati che restano dietro. A boss
  sconfitto il checkpoint dice che il livello è vinto: chi chiude la scheda sulla vittoria,
  riaprendo la ritrova (il menu dice "Vittoria · Lv N"), con "Avanti" che porta al livello
  dopo, e non rifà lo scontro con lo stesso boss.
- Ogni livello vinto dà da 1 a 3 stelle: 3 senza perdite nel livello, 2 con perdite
  entro il 25% dei soldati visti (vivi + persi), 1 altrimenti. Si tiene il massimo per
  livello (`bridgeRush.levels` in `localStorage`). Dal menu "Livelli" si vedono le stelle
  e si rigiocano i livelli già vinti: si riparte da lì con la folla e le reliquie di inizio
  livello di quando lo si è vinto. Un record vecchio senza stelle sblocca i livelli già
  superati.
- I barili corazzati non si colpiscono da lontano (`barrels.armorDistance`): la corazza si
  apre solo negli ultimi secondi, quindi vanno schivati o finiti in fretta. Ogni tanto uno
  sbarramento ne mette due affiancati sullo stesso lato (metà ponte chiuso). Un simbolo
  sopra il barile dice il bonus (croce = soldati, saetta = fuoco rapido, gemma = reliquia)
  e travolgere un barile costa una frazione di folla proporzionale agli HP che gli restano
  (calcolata da `trampleLoss`): sparargli prima del contatto riduce il danno, e la frazione
  cala con il livello (`trampleFalloff`, pavimento `trampleFractionMin`); il livello 1 resta
  al 30%.
- Le leggendarie dei santuari si pagano: il cartello mostra `PATTO −25% FOLLA` e il prezzo
  si paga subito (`shrines.pactCost`), senza mai azzerare la folla.
- Dopo ogni slam il core del boss scivola verso la corsia appena colpita
  (`coreLaneOffset`): chi resta fermo nella corsia libera non lo centra più.
  Le corsie dello slam hanno anche tre frecce bianche a terra che puntano
  all'impatto, così l'avviso si legge anche senza distinguere il rosso;
  barile travolto, slam e sconfitta danno una vibrazione breve, dove il browser
  la supporta.
- Se gli fps restano sotto 32 per 3 secondi di fila, la grafica scende da sola
  di un gradino (alta → media → bassa) e salva la scelta; una scelta manuale
  nelle Opzioni blocca la discesa automatica e resta salvata anche dopo una
  ricarica (`bridgeRush.qualityManual` in `localStorage`).
- Elementi roguelike: ogni santuario offre tre reliquie (comune, rara o leggendaria) e la
  folla ottiene quella del piedistallo che attraversa. Le reliquie valgono per tutta la run:
  restano anche nei livelli successivi e si perdono solo con il game over. Si sommano tra
  loro (danno, cadenza, velocità, reclute, scudi) con rendimenti decrescenti: la prima copia
  di una reliquia vale l'effetto pieno del catalogo, le successive una quota via via minore
  (`stackDecay` in `docs/src/config.js`), così accumulare la stessa reliquia non fa esplodere
  il danno rispetto agli HP. Due reliquie cambiano una regola del combattimento: «Proiettili
  perforanti» lascia attraversare un nemico in più a ogni proiettile, «Schegge» fa cadere un
  altro nemico vicino a ogni nemico colpito (entro `splashRadius`). Valgono solo contro le
  orde: barili e boss fermano sempre il colpo. Restano fuori dal livello 1 (santuari e barili
  tesoro), che usa solo il catalogo di prima. Qualche barile "tesoro" ne lascia una.
  La folla non si azzera a ogni livello: si riparte con il 20% (`carryOverFraction`) di quella
  con cui si è finito il precedente, più un soldato per ogni reliquia raccolta, copie comprese
  (fino a 30: `carryOverRelicMax`), mai sotto il singolo soldato: la
  difficoltà sale e ripartire da zero annullava la crescita appena costruita, mentre il bonus
  delle reliquie tiene conto della build anche quando si arriva con pochi soldati. La run resta
  la serie di livelli che sopravvive al game over. Per questo boss e barili non crescono di
  resistenza per livello: i loro HP sono ancorati alla potenza di fuoco della run (danno ×
  cadenza delle reliquie, vedi `barrelHp` e `bossHp`) elevata a `hpPowerExponent` (0,85):
  a potenza 1 un barile dura ~2,5 s e il boss ~8 s, mentre le build forti accorciano
  davvero gli scontri (al livello 14, potenza ~1260: boss ~2,7 s, barile ~0,86 s) invece di
  annullare il vantaggio delle reliquie di danno. Il boss scala anche con la folla effettiva
  allo scontro: quando si attiva, `Level` gli ricalcola gli HP con `bossHp(power, crowd)`,
  rapportandola con esponente `bossCrowdExponent` (0,8) alla folla di riferimento
  `referenceCrowdEnd` (40), la stessa usata per tarare la durata; il livello 1 usa la folla di
  riferimento e la potenza 1, quindi il ricalcolo non ne cambia i valori. Senza, il trascinamento portava lo scontro del livello 8 da
  4,6 s a 0,7 s; con il ricalcolo sta a ~2,6 s e resta un vantaggio. Con la curva per livello, dal 4 in poi i barili diventavano muri
  indistruttibili e senza reliquie di danno il boss del livello 14 richiedeva ore di fuoco.
  Il livello 1 resta invariato (potenza 1). Le etichette in mondo di barili e boss mostrano la percentuale di HP
  residui (`formatHpPercent`, da `100%` a `1%`), non gli HP assoluti: il numero resta corto
  e leggibile anche quando la folla fa decine di migliaia di danno per proiettile. I
  valori precisi restano nella barra HP del boss nell'HUD.
- Le reliquie di cadenza hanno un tetto: il gioco spara al massimo
  `combat.maxVolleysPerSecond` salve al secondo (30, una per frame a 30 fps) e il loop
  recupera le salve arretrate quando la cadenza chiede di più, invece di fermarsi al
  frame rate. Il tetto vale anche per i numeri (`effectiveFireRate`): DPS, potenza della
  run e HP di boss e barili smettono di crescere oltre quella cadenza. Senza, gli HP del
  boss erano tarati su un fuoco che il motore non poteva consegnare e dai livelli 39-50
  lo scontro si allungava fino a ~9 s invece di restare sui 4,7-5,1.
- Ponte largo 11 unità, con tre corsie per i santuari; anche gli attacchi del boss
  coprono tutta la larghezza, quindi non ci sono zone sicure ai bordi.

## Provarlo dal telefono

**https://uchiha10.github.io/bridge-rush/**

Servito da GitHub Pages, che pubblica la cartella [`docs/`](docs). Apri il link e tocca
"Tocca per iniziare". Sotto il menu compare la versione della build (`VERSION` in
`docs/src/config.js`): `bun tools/bump-version.js` la alza di uno, alza anche la cache del
service worker e stampa l'indirizzo `?v=NN` da usare.

Il sito è installabile (`docs/manifest.webmanifest`, icone in `docs/icons/`): dal menu del
browser, "Aggiungi a schermata Home" o "Installa". Il service worker (`docs/sw.js`) tiene
una copia per l'offline ma chiede prima la rete, quindi pagina e moduli arrivano sempre
dalla stessa build e un deploy nuovo si vede alla prima apertura. Quando il service worker
nuovo prende il controllo la pagina si ricarica una volta sola, e solo nel menu: a metà
livello la build nuova arriva alla prossima apertura. In locale funziona uguale.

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
| `docs/manifest.webmanifest`, `docs/sw.js`, `docs/icons/` | Installazione sul telefono e cache offline legata alla versione |
| `docs/src/main.js` | Bootstrap del gioco |
| `docs/src/game.js`, `docs/src/level.js`, `docs/src/world.js` | Loop, livelli, ponte e ambiente |
| `docs/src/patterns.js` | Schemi curati degli ostacoli e vincoli anti-ripetizione (dal livello 2) |
| `docs/src/crowd.js`, `docs/src/projectiles.js`, `docs/src/enemies.js` | Folla, proiettili, orde |
| `docs/src/boss.js` | Boss a fasi, core, telegrafi delle corsie |
| `docs/src/panels.js`, `docs/src/barrels.js`, `docs/src/effects.js` | Pannelli matematici, barili, particelle |
| `docs/src/relics.js`, `docs/src/shrine.js` | Catalogo delle reliquie roguelike e santuari con tre scelte |
| `docs/src/config.js`, `docs/src/balance.js` | Parametri di gioco e bilanciamento |
| `docs/src/audio.js`, `docs/src/storage.js` | Effetti sonori procedurali, record, stelle dei livelli e preferenze |
| `server.js` | Server statico locale su `docs/` |
| `tools/relic-curve.js` | Simulazione ripetibile della curva delle reliquie (`bun tools/relic-curve.js`) |
| `tools/balance-sim.js` | Simulazione con orde e schivate, delta per livello (`bun tools/balance-sim.js`) |
| `tools/playtest-bot.js` | Bot che gioca i livelli veri senza browser (`bun tools/playtest-bot.js --crash`) |
| `tools/bump-version.js` | Alza la versione della build e stampa l'indirizzo da usare (`bun tools/bump-version.js`) |
| `test/math.test.js` | Test della matematica pura (`bun test`) |

### Misurare la curva delle reliquie

```sh
bun tools/relic-curve.js                       # livelli 1-14
bun tools/relic-curve.js --levels=20
bun tools/relic-curve.js --decay=0.9
```

Usa `relics.js`, `balance.js` e `config.js` veri e i santuari generati da `level.js`,
quindi le offerte sono esattamente quelle della partita (nessun rng separato). A ogni
santuario prende la reliquia con il valore maggiore (DPS × beneficio delle orde, pesato
sul bisogno reale del livello: se le orde sono già sotto controllo, Perforanti e Schegge
non battono il danno) e stampa, per livello, DPS accumulato, nemici per colpo contro le
orde, crescita del livello e HP del boss. La simulazione è deterministica; senza
`--decay`/`--floor` legge i valori dal config.

### Simulare orde e schivate

```sh
bun tools/balance-sim.js                # livelli 1-14, scenari teorico/attento/distratto
bun tools/balance-sim.js --levels=20
bun tools/balance-sim.js --seed=7       # un altro tracciato (default 1337)
bun tools/balance-sim.js --riskCrowd=30 --riskSlow=0.25 --riskRelic=10
bun tools/balance-sim.js --hp=0.8 --crowd=0.6
```

Stessa base di `relic-curve.js` (layout, santuari e offerte veri, scelta delle reliquie
per DPS × beneficio delle orde pesato sul bisogno reale del livello), ma simula la folla che
arriva davvero al boss: pannelli letti con una certa abilità, barili abbattuti prima del
contatto, orde affrontate a fuoco automatico, attacchi del boss schivati in una certa
quota e punto debole compreso (dopo ogni slam il core resta esposto per
`weakPointDuration` e i colpi che lo centrano fanno ×`weakPointMultiplier`; la quota che
lo centra è geometrica, raggio del core / raggio del boss, e `--core=0` riporta il
modello senza punto debole). Il ciclo degli attacchi è quello vero di `boss.js`
(`attackInterval + telegraph + impactDuration`): senza, il core resterebbe esposto 2 s su
cicli da 1,2 s, cioè sempre. La tabella "precedente → ciclo → con core" isola i due
effetti per livello: la colonna `precedente` è il modello con il solo cooldown come
periodo, `ciclo` aggiunge il periodo vero, `con core` aggiunge il punto debole, `totale`
è la somma. Il boss ha anche una durata minima (`balance.bossMinSeconds`, 6 s): gli HP
non scendono sotto quelli che il DPS di ingaggio consumerebbe in quei secondi, così ai
livelli alti arriva almeno il primo slam e punto debole e schivate contano. Il livello 1
resta invariato, perché la soglia (456 HP) è sotto i suoi 608. La tabella `Salve
discrete` rifà lo scontro a colpi veri (salve ogni `fireInterval` diviso la cadenza
delle reliquie, con il tetto `maxVolleysPerSecond` e la fase della prima provata su tutto
l'intervallo) e mostra due
basi: prima con gli HP tarati a inizio livello, ora con gli HP ricalcolati
all'ingaggio con la potenza corrente (reliquie del livello comprese, come fa
`Level.update`). Con la correzione la durata resta 4,69-5,06 s a tutti i livelli
(Δ entro ±0,7%), nessuno muore prima del primo slam e il core incassa 34-81 salve. Il
tetto degli HP (`bossHpMax`, 500 M) limita gli HP di progetto ma non il pavimento: fino
al livello 36 non viene toccato (416 M), poi il pavimento lo supera (5,4 G al 50) e la
durata minima resta valida. Barili e orde non hanno un asse di scenario: la simulazione
stampa i soldati persi e il margine minimo (secondi di fuoco per i barili, capacità di
fuoco rispetto ai nemici per le orde). Stampa anche "Costo di un contatto": frazione e
soldati persi per livello con un barile intatto e con uno a metà HP, più la colonna `max`,
cioè tutti i barili del livello travolti intatti in fila con la folla dell'attento (un
calcolo, non un giro giocato). Per i barili il tempo utile parte dall'apertura della
corazza, non dal raggio dei proiettili, e un contatto costa una frazione di folla
proporzionale agli HP residui: il
margine può quindi arrivare a zero (con il "ritardo massimo" al contatto) e le perdite
compaiono nei livelli dove la folla non fa in tempo. La simulazione non schiva i barili,
quindi resta il caso peggiore: in partita si può passare dall'altra parte. I pannelli a
rischio sono modellati come in partita: il lato lento riduce la velocità del livello usata
da barili e orde, il lato reliquia applica subito la reliquia (e la conta nel trascinamento
del teorico), e la scelta confronta folla, potenza di fuoco e velocità invece di prendere
sempre il lato con più folla. Le scelte casuali
entrano come valori attesi, quindi la simulazione è deterministica e i delta per livello
misurano il sistema, non il seme. Stampa folla al boss e durata dello scontro nei tre
scenari con il delta rispetto al teorico, gli scontri persi (se la folla si azzera prima
che il boss cada la riga dice `perso` con gli HP che restavano, invece di una durata
finta), e la durata media delle vittorie al variare di `hpPowerExponent` (o `--hp`)
sulle stesse folle di arrivo.

### Giocare un giro col bot

```sh
bun tools/playtest-bot.js                 # barili schivati
bun tools/playtest-bot.js --crash         # travolge i barili apposta
bun tools/playtest-bot.js --levels=20 --seed=7
```

Gioca i livelli veri senza browser: istanzia `Game` in modalità `headless`
(vedi `game.js`), quindi gira lo stesso ciclo di gioco del browser senza
renderer, mondo 3D, input, audio e HUD, che non toccano i numeri. Non ricopia
`updatePlaying`, così non può divergere in silenzio. Stampa per livello folla iniziale e
finale, folla e HP del boss, durata dello scontro, contatti con i barili (con la
folla e i soldati persi di ognuno), perdite da orde e da slam, ed esito.

Il bot prende sempre il lato migliore del pannello, schiva le corsie dello slam,
passa al centro dei santuari e si sposta sulla colonna del Corridore quando è
vicino, perché è la priorità. Il caso è seedato (`--seed`), quindi due giri
con gli stessi argomenti danno gli stessi numeri. Con `--crash` il bot resta
fuori dalla linea di tiro e si sposta sul barile solo negli ultimi metri, così
il barile arriva vivo al contatto e il suo costo si misura anche ai primi
livelli, dove puntarlo da lontano lo faceva abbattere dal fuoco.
`test/playtest-bot.test.js` esegue il bot e controlla che il giro finisca, che i
contatti siano coerenti, che due giri coincidano e che con `--crash` su più seed
quasi tutti i barili vengano travolti (perdite e barili mancati compresi).

### Test

```sh
bun test
```

Su GitHub la stessa cosa parte a ogni push (`.github/workflows/test.yml`, azione "Test"):
un commit con un test rotto diventa rosso nella pagina del commit, senza aprire il gioco.

Coprono la matematica pura, senza DOM né 3D: `formatCompact` (999, 1.000, 999,7 k),
`formatHpPercent` (etichette di barili e boss da 100% a 1%), `carriedCrowd` e `relicStartBonus`
(folla e reliquie che passano al livello successivo), `barrelHp`, `barrelHpForCrowd` e `bossHp`
(scalano con la potenza di fuoco della run e con la folla presente),
`stackWeight` (rendimenti decrescenti con il minimo) e `rollChoices` (scelte distinte,
deterministiche e mai `undefined`, anche a catalogo esaurito). In più bloccano la
matematica condivisa con la simulazione: `applyOperation` (tutte le operazioni, con e
senza bonus reliquie, senza arrotondamenti) e `shotsPerSecond`/`crowdDps` (soldati
visibili, cadenza con il tetto `effectiveFireRate`, danno per colpo oltre i visibili), così gioco e `tools/balance-sim.js`
non possono divergere in silenzio. Un blocco verifica che la scelta dei pannelli sia
una vera scelta: la percentuale conviene con la folla piccola, la quantità fissa con
quella grande, e il tutorial resta l'unica coppia premio/punizione. Un altro blocco
controlla i pannelli a rischio (fuori dal livello 1, con i due patti, effetto breve,
costo e nome della reliquia sul cartello e gli effetti su folla, velocità e reliquia).
Un altro blocco verifica che al tetto della folla i pannelli non sprecino la ricompensa: i soldati in
eccesso diventano secondi di fuoco rapido (mai sotto il minimo), mentre le operazioni in
perdita restano perdite. La stessa regola (`crowdOutcome`) copre i premi in soldati di
barili e saccheggio, e un test controlla che pannelli e premi in soldati diano lo stesso
esito. Un blocco gioca un pezzo di livello con `Game` headless e controlla che la ripresa
torni allo stesso punto con la stessa folla e le stesse reliquie. Un blocco controlla l'installazione: campi del manifest, icone esistenti con
la taglia dichiarata, ogni percorso citato da `index.html` e ogni file della
shell del service worker (`SHELL` in `docs/sw.js`), così un file spostato non
rompe l'icona o l'offline sul telefono in silenzio. Un ultimo test
esegue la simulazione come processo separato e verifica l'output: niente NaN, durate
positive, delta coerenti con le durate, sconfitte solo dove la folla può azzerarsi,
margine dei barili senza segno (con il ritardo dichiarato quando è zero), capacità di
fuoco delle orde almeno 1× e medie degli esponenti monotone.
