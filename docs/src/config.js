/**
 * config.js — Pannello di controllo del gioco.
 *
 * Tutti i numeri "da game designer" stanno qui: velocità, rateo di fuoco,
 * valori dei pannelli, durate obiettivo di barili e boss, dimensione delle
 * orde. Modifica questi valori e ricarica la pagina: nessun altro file va toccato.
 */
/**
 * Versione della build pubblicata, mostrata nel menu. Aggiornala quando pubblichi
 * (la stessa stringa va nell'indirizzo: `?v=35`, così il telefono salta la cache).
 */
export const VERSION = 'v63';

// Tema del bioma "Porto al neon" (livelli 1-4). È il primo elemento di
// `biomes.list`: gli altri biomi cambiano palette, nebbia e sagome laterali,
// restando tutti di notte.
const NIGHT_THEME = {
  skyTop: '#05070f',
  skyMid: '#0e1c36',
  skyHorizon: '#2b4470',
  fog: '#101d33',
  fogNear: 60,
  fogFar: 210,
  water: '#0e2740',
  waterGlow: '#0e3555',
  deck: '#2b3650',
  deckGlow: '#0e1728',
  plank: '#46526f',
  plankGlow: '#101b2e',
  rail: '#0e1c2f',
  railBase: '#0a1728',
  post: '#16233a',
  island: '#1b2c46',
  islandLight: '#243a5c',
  islandGlow: '#0d1c33',
  islandGlowLight: '#101f3a',
  neon: '#22d3ee',
  neonAlt: '#a855f7',
};

export const CONFIG = {
  /* ------------------------------------------------------------------ */
  /* Grafica (scelta nel menu Opzioni)                                   */
  /* ------------------------------------------------------------------ */
  graphics: {
    // Tetto del pixel ratio, cioè quanti pixel veri si disegnano per ogni
    // punto dello schermo. Bassa = 1 pixel per punto: la più leggera sui
    // telefoni lenti. Media = 1,5. Alta = 2, nitida sui display "retina" ma
    // più cara da disegnare. La scelta è una preferenza salvata (storage.js),
    // quindi vale anche nei livelli successivi e alla partita dopo.
    pixelRatio: { low: 1, medium: 1.5, high: 2 },
    // Qualità automatica: se gli fps restano sotto `minFps` per `seconds`
    // secondi di fila, il gioco scende di un gradino (alta → media → bassa) e
    // lo salva. Una scelta manuale nelle Opzioni blocca la discesa (e resta
    // salvata dopo una ricarica), così il gioco non combatte con chi vuole una
    // qualità più alta.
    autoQuality: { minFps: 32, seconds: 3 },
  },

  /* ------------------------------------------------------------------ */
  /* Biomi: palette, nebbia e ostacoli laterali ogni 4 livelli           */
  /* ------------------------------------------------------------------ */
  // Un solo tema notturno per tutta la run: cambia il colore della notte, non
  // l'ora del giorno. I biomi sono solo estetica (nessun effetto su layout,
  // difficoltà o numeri casuali del livello) e ruotano ogni `every` livelli.
  // Il primo bioma usa il tema di sempre: il livello 1 resta identico.
  biomes: {
    every: 4,
    list: [
      {
        id: 'porto',
        name: 'Porto al neon',
        theme: NIGHT_THEME,
        obstacles: 'city',
      },
      {
        id: 'scogliera',
        name: 'Scogliera verde',
        theme: {
          skyTop: '#04100e',
          skyMid: '#0a2723',
          skyHorizon: '#1f5c4f',
          fog: '#0b211e',
          fogNear: 48,
          fogFar: 172,
          water: '#07231d',
          waterGlow: '#0c3d32',
          deck: '#1c3832',
          deckGlow: '#081f1b',
          plank: '#3d6157',
          plankGlow: '#0b251f',
          rail: '#09201c',
          railBase: '#061612',
          post: '#102a24',
          island: '#15332c',
          islandLight: '#214a3f',
          islandGlow: '#08211c',
          islandGlowLight: '#0d2d25',
          neon: '#5eead4',
          neonAlt: '#fbbf24',
        },
        obstacles: 'rocks',
      },
      {
        id: 'cratere',
        name: 'Cratere di rame',
        theme: {
          skyTop: '#0d0807',
          skyMid: '#25130d',
          skyHorizon: '#5b2d1b',
          fog: '#1f120d',
          fogNear: 52,
          fogFar: 182,
          water: '#1b0e09',
          waterGlow: '#3d1c10',
          deck: '#32221a',
          deckGlow: '#160c08',
          plank: '#593f30',
          plankGlow: '#1b0f0a',
          rail: '#23150e',
          railBase: '#150c08',
          post: '#2c1911',
          island: '#301d16',
          islandLight: '#482d21',
          islandGlow: '#1e110b',
          islandGlowLight: '#2b160f',
          neon: '#fb923c',
          neonAlt: '#38bdf8',
        },
        obstacles: 'spires',
      },
    ],
  },

  /* ------------------------------------------------------------------ */
  /* Ponte                                                               */
  /* ------------------------------------------------------------------ */
  bridge: {
    length: 300, // lunghezza totale del livello in unità (metri)
    deckWidth: 11, // larghezza del ponte (tre corsie larghe per i santuari)
  },

  /* ------------------------------------------------------------------ */
  /* Camera (terza persona dietro la folla)                              */
  /* ------------------------------------------------------------------ */
  camera: {
    fov: 72,
    height: 9.2,
    behind: 14.2, // distanza dal centro della folla
    lookAhead: 7.5, // quanto avanti guarda rispetto alla folla
    lookHeight: 1.6,
    followX: 0.6, // la camera segue solo in parte l'asse X
    smooth: 5.5,
  },

  /* ------------------------------------------------------------------ */
  /* Folla e controlli                                                   */
  /* ------------------------------------------------------------------ */
  crowd: {
    startCount: 1,
    // Quanti soldati si portano al livello successivo, come frazione della
    // folla con cui si è finito il livello (minimo startCount, massimo
    // maxCount). Senza trascinamento si ripartiva dall'unico soldato e la
    // crescita appena costruita spariva, mentre la difficoltà sale.
    carryOverFraction: 0.2,
    // Bonus dalle reliquie all'inizio del livello successivo: un soldato per
    // ogni reliquia raccolta, copie comprese, fino a questo tetto. Il valore
    // per reliquia è fisso a 1 (vedi relicStartBonus): non c'è una seconda
    // manopola da tenere coerente, per raddoppiare il bonus si raddoppia il
    // tetto. Le reliquie non si perdono tra i livelli, ma il tetto evita che
    // decine di esemplari facciano esplodere la folla iniziale. Il tetto di 30
    // si raggiunge verso i 30 esemplari (livelli 6-7), non subito; siccome una
    // copia vale quanto una reliquia nuova, conta solo il numero totale e non
    // la distribuzione tra i tipi.
    carryOverRelicMax: 30,
    maxCount: 400, // limite logico (il numero sopra la folla)
    maxVisibleSoldiers: 48, // limite di mesh visibili (e di colpi per salva)
    spacing: 0.64, // distanza tra i soldati nella formazione circolare
    maxRadius: 3.05, // raggio massimo della formazione
    dragWorldPerScreen: 9.5, // unità di mondo per uno swipe a tutta larghezza
    followSmoothing: 13, // reattività della folla al trascinamento
    edgeMargin: 0.55, // margine del centro folla dai bordi del ponte
    // Velocità laterale con le frecce (o A/D): unità di mondo al secondo. Con
    // il trascinamento conta la distanza percorsa dal dito, qui conta il tempo,
    // quindi è un numero a sé e non una conversione dal drag.
    keyboardSpeed: 7.5,
  },

  /* ------------------------------------------------------------------ */
  /* Avanzamento automatico                                              */
  /* ------------------------------------------------------------------ */
  movement: {
    baseSpeed: 7.2, // unità/secondo
    speedPerLevel: 0.22, // accelerazione per ogni livello successivo
    maxSpeed: 10.4,
    stopBeforeBoss: 8.6, // dove la folla si ferma davanti al boss
  },

  /* ------------------------------------------------------------------ */
  /* Punteggio e traguardo                                               */
  /* ------------------------------------------------------------------ */
  scoring: {
    // Punti di un livello vinto: soldati vivi, reliquie raccolte e livello.
    // Sono solo numeri da leggere: non cambiano né il gioco né la difficoltà.
    soldier: 10,
    relic: 250,
    level: 500,
    // Traguardo: battere il boss di questo livello chiude la run, e il livello
    // vinto non manda al successivo. A 10 livelli la run dura circa 7 minuti.
    finalLevel: 10,
    // Stelle di un livello vinto: 3 senza perdite, 2 se le perdite sono entro
    // `twoStarLossShare` dei soldati visti nel livello (folla finale + persi),
    // 1 altrimenti. Sono un voto, non cambiano il gioco.
    maxStars: 3,
    twoStarLossShare: 0.25,
  },

  /* ------------------------------------------------------------------ */
  /* Combattimento                                                       */
  /* ------------------------------------------------------------------ */
  combat: {
    fireInterval: 0.5, // secondi tra una salva e la successiva
    bulletSpeed: 60,
    bulletLife: 0.9, // secondi (raggio ~54 unità: gli ostacoli non si sparano da lontano)
    bulletDamage: 1,
    extraSoldiersPerDamage: 24, // oltre i visibili: +1 danno ogni 24 soldati
    bulletSpread: 0.35, // dispersione orizzontale dei proiettili
    // Raggio entro cui una Scheggia colpisce un altro nemico vicino a quello
    // appena colpito (reliquia «Schegge»). Perforanti non ha un raggio: passa
    // al nemico successivo lungo la traiettoria.
    splashRadius: 2.2,
    // Dimensione fissa del pool di proiettili. A cadenza piena i colpi sono più
    // dei posti: `projectiles.js` ricicla prima quelli che non hanno un
    // bersaglio davanti, così la gittata utile resta quella di `bulletLife`
    // (54 unità) invece di dimezzarsi, e non si perde danno.
    poolSize: 600,
    rapidFireMultiplier: 2, // moltiplicatore del rateo con il bonus
    rapidFireDuration: 6, // secondi
    // Tetto al rateo di fuoco: 24 salve al secondo. Con 30 il pool girava più
    // spesso e il telefono faticava a tenere il frame; a 24 i colpi in volo
    // restano gli stessi (il pool è pieno lo stesso) ma ne nascono meno, quindi
    // c'è meno lavoro per frame. Le reliquie di cadenza ai livelli alti
    // chiedono centinaia di salve al secondo: oltre questo tetto il rateo non
    // cresce più, né nel gioco né nei numeri (DPS, HP di boss e barili). Senza,
    // gli HP crescevano su una cadenza che il motore non poteva consegnare e
    // gli scontri si allungavano dal livello 39 in poi (fino a ~9 s invece di
    // ~4,7-5,1).
    maxVolleysPerSecond: 24,
    // Danno di riporto: la parte di rateo che il motore non riesce a sparare
    // diventa danno per colpo (vedi `overflowDamage` in balance.js). Un rateo
    // richiesto R volte il tetto moltiplica il danno dei proiettili per
    // R^questo esponente, e gli HP di boss e barili per lo stesso fattore: le
    // durate degli scontri restano identiche, ma le reliquie di cadenza
    // continuano a contare invece di fermarsi al tetto (build ottimizzata al
    // tetto già al livello 13, 70% del rateo sprecato al 50). Con 0,5 servono
    // 4 volte il tetto per raddoppiare il danno; con 1 il rateo oltre il tetto
    // vale quanto il danno e le build di sola cadenza diventano troppo forti.
    // Vale anche per il fuoco rapido (×2): al tetto le salve non possono
    // crescere, quindi il bonus diventa danno di riporto invece di non fare
    // niente. Gli HP restano tarati senza il bonus, che è temporaneo.
    overflowDamageExponent: 0.5,
  },

  /* ------------------------------------------------------------------ */
  /* Pannelli matematici                                                 */
  /* ------------------------------------------------------------------ */
  panels: {
    firstZ: 26,
    minGap: 20,
    maxGap: 26,
    height: 2.4,
    // Ogni coppia affianca una PERCENTUALE (blu: +25% o +40%) e una QUANTITÀ
    // FISSA (verde). La percentuale cresce con la folla, il fisso con la folla
    // tipica a quel punto del ponte: con pochi soldati conviene il fisso, con
    // molti la percentuale, quindi non c'è più un lato da prendere sempre
    // (prima il blu era gratis e il rosso una punizione senza contropartita).
    // Il ×2 è fuori catalogo: raddoppiare la folla non lasciava una scelta in
    // nessun pannello (misurato: era il lato migliore dal livello 2 in poi).
    percent: [
      { kind: 'addPercent', value: 25 },
      { kind: 'addPercent', value: 40 },
    ],
    // Modello dichiarato della folla ai pannelli (non una misura): serve a dare
    // la taglia giusta al lato fisso, sia al primo pannello sia ai centrali.
    // Con il vecchio fisso (8 + 4 a livello) il lato verde perdeva sempre 2-4
    // volte contro la percentuale da metà ponte in poi, quindi non era una
    // scelta.
    panelCrowd: {
      // Folla tipica con cui si entra nel livello (colonna "inizio" della
      // simulazione, senza più il ×2 che gonfiava la folla): 8 al livello 2,
      // 13 al 3, 20 al 4, 28 al 5, 39 al 6, 51 al 7, 68 all'8, poi si stabilizza
      // su ~85-90. I valori si ritarano con `tools/balance-sim.js` se cambiano
      // le reliquie o i premi dei barili.
      start: 8,
      growth: 1.45,
      max: 86,
      // Quanto cresce la folla passando da un pannello al successivo dentro lo
      // stesso livello: i pannelli centrali si incontrano più avanti sul ponte,
      // con più soldati addosso (misurato: ~×1,4 per pannello, barili compresi),
      // e il fisso deve seguirli.
      growthPerPanel: 1.4,
      // Quota della folla tipica usata dal fisso: sta in mezzo alle due
      // percentuali (0,33 ≈ metà fra 25% e 40%), così con la folla tipica i due
      // lati restano vicini e vince chi conviene sul numero che si ha davvero
      // (vincolo verificato in test/math.test.js).
      flatShare: 0.33,
    },
    // Prima coppia del livello 1: resta "premio contro punizione" (+10 / −5),
    // così la regola del pannello rosso si impara una volta sola.
    tutorial: { good: { kind: 'add', value: 10 }, bad: { kind: 'sub', value: 5 } },
    // Pannelli a rischio (dal livello 2, mai nel livello 1 né nel tutorial):
    // una coppia speciale affianca due patti, uno per lato. Lato "folla": più
    // soldati subito ma la folla va più piano fino alla fine del livello. Lato
    // "reliquia": meno soldati in cambio di una reliquia casuale, di cui il
    // cartello scrive nome breve ed effetto. Quale coppia sia a rischio lo
    // decide il generatore del livello (`chance` per coppia).
    risk: {
      fromLevel: 2,
      chance: 0.35,
      crowdPercent: 30,
      slowFraction: 0.25,
      minSpeedMul: 0.4,
      relicPercent: 10,
    },
    // Folla al massimo (`crowd.maxCount`): i pannelli non possono più aggiungere
    // soldati, quindi i soldati che il tetto non lascia entrare diventano
    // secondi di fuoco rapido (×2), 1 s ogni `overflowSecondsPerSoldiers` e mai
    // meno di `overflowMinSeconds`. Senza, vicino al tetto ogni pannello non
    // dava più niente e la scelta spariva proprio con la folla più forte. Il
    // valore 40 fa sì che un +40% al tetto valga ~4 s e un fisso ~1 s.
    overflowSecondsPerSoldiers: 40,
    overflowMinSeconds: 1,
  },

  /* ------------------------------------------------------------------ */
  /* Schemi dei livelli (dal livello 2)                                  */
  /* ------------------------------------------------------------------ */
  patterns: {
    // Il livello 1 resta sulla vecchia sequenza fissa; dal livello 2 il
    // generatore usa gli schemi curati di `patterns.js`. Non si ripropone uno
    // schema usato nelle ultime `avoidRecent` scelte dello stesso livello; il
    // primo schema è sempre un'apertura sicura (pannello per primo, mai
    // un'orda), così con pochi soldati non si arriva subito a un muro. Gli
    // schemi con focus orde (due orde su quattro ostacoli) arrivano dal livello
    // `hordeFocusFromLevel`: ai livelli 2-3 una coppia con l'apertura farebbe
    // tre orde con 7-10 soldati, troppe per il modello attento.
    fromLevel: 2,
    avoidRecent: 2,
    hordeFocusFromLevel: 4,
  },

  /* ------------------------------------------------------------------ */
  /* Santuari delle reliquie (elemento roguelike)                        */
  /* ------------------------------------------------------------------ */
  shrines: {
    firstZ: 54,
    minGap: 50,
    maxGap: 66,
    clearance: 11, // spazio libero prima e dopo il santuario
    spread: 4.2, // distanza dei piedistalli dal centro del ponte
    choices: 3,
    // Prezzo delle reliquie leggendarie ("patto"): una frazione della folla
    // pagata al momento della scelta, scritta sul cartello. Le altre reliquie
    // restano gratuite, quindi con pochi soldati si può prendere altro.
    pactCost: 0.25,
    // Inquadratura del santuario: la camera centra il cancello e arretra,
    // così i tre cartelli restano interi anche con la folla al bordo.
    focusDistance: 24, // unità prima del cancello in cui inizia la centratura
    focusRelease: 8, // unità dopo il cancello per tornare a seguire la folla
    focusCenter: 0.8, // quanta centratura sul cancello (0 = nessuna, 1 = totale)
    // Arretramento massimo (frazione di behind). Misurato a 390×844 con la
    // folla a ±4,95 e la centratura a 0,8: 0,45 è il minimo che tiene interi
    // i tre cartelli ma lascia ~5 px di margine, 0,5 ne lascia ~11 px. Si
    // tiene 0,5 per non avere i cartelli a filo dello schermo al passaggio.
    // Se cambi la larghezza dei cartelli del santuario, va rimisurato.
    focusZoom: 0.5,
  },

  /* ------------------------------------------------------------------ */
  /* Barili                                                              */
  /* ------------------------------------------------------------------ */
  barrels: {
    minGap: 20,
    maxGap: 26,
    radius: 0.72,
    bonusSoldiers: 5,
    // Travolgere un barile costa una frazione della folla proporzionale agli
    // HP che gli restano: il 30% se è intatto, meno se lo si è già consumato
    // (a metà HP si perde metà frazione). Gli HP dei barili crescono con la
    // run (fino a centinaia di migliaia), i soldati no: senza il tetto un solo
    // contatto azzerava la run. Così sparare serve anche quando il contatto è
    // inevitabile, e un contatto non è più un tutto-o-niente.
    trampleFraction: 0.3,
    // La folla cresce con i livelli, la frazione fissa no: al 14 due contatti
    // toglievano 129 soldati su 350. Dal livello 2 la frazione cala di
    // `trampleFalloff` per livello, fino al pavimento `trampleFractionMin`
    // (un contatto non diventa mai gratis). Il livello 1 resta al 30%.
    trampleFalloff: 0.92,
    trampleFractionMin: 0.12,
    // Barili corazzati: non si possono colpire da lontano, la corazza si apre
    // solo a questa distanza dalla folla. Diventano un ostacolo da schivare
    // oppure da finire negli ultimi secondi: la finestra utile va da qui al
    // contatto, (armorDistance − raggio folla ~1,6)/velocità, cioè ~1,4 s a
    // velocità iniziale e ~1,0 s a quella massima, contro i `barrelSeconds`
    // (2,5) di un barile integro: chi non si sposta paga una frazione di
    // folla. All'apertura gli HP si ritarano sulla folla presente
    // (`balance.barrelHpForCrowd`), come il boss all'ingaggio, altrimenti con
    // una folla grande il barile si scioglierebbe nella finestra e la corazza
    // non cambierebbe nulla.
    armorChance: 0.55,
    armorDistance: 12,
    // Dal livello indicato i barili possono nascere corazzati: al primo la
    // folla è ancora sotto la consistenza di riferimento e un contatto
    // costerebbe una fetta di soldati mentre si sta imparando.
    armorFromLevel: 2,
    // Riduzione degli HP dei corazzati dal livello indicato: 0,5 = metà degli
    // HP ricalcolati sulla folla presente (`balance.barrelHpForCrowd`). NON
    // sono "metà di un barile normale": quello è tarato sulla folla di
    // riferimento (10-40 soldati) e con una folla grande si scioglie in un
    // attimo, mentre il corazzato è tarato sulla folla vera. Nello stesso punto
    // resta quindi più duro di un normale, ed è per questo che paga il premio
    // doppio. Da qui in poi con qualche reliquia di danno o di rateo si riesce
    // ad abbatterli dentro la finestra; sotto la soglia il fattore è 1 e
    // restano un ostacolo da schivare.
    armorHpFactor: 0.5,
    armorHpFactorFromLevel: 5,
    // Premio dei corazzati: non si possono colpire da lontano, quindi chi li
    // abbatte deve essere ripagato più che con un barile normale, altrimenti
    // conviene sempre schivarli. Moltiplica le due quantità del premio:
    // soldati (5 → 10) e durata del fuoco rapido (6 → 12 s).
    armorRewardMul: 2,
    // Probabilità di reliquia dei corazzati, scritta per esteso: la reliquia
    // resta una sola, quindi non c'è niente da raddoppiare e qui il numero è
    // direttamente quello che succede (36% dei barili corazzati).
    armorRelicChance: 0.36,
    // Ogni tanto uno "sbarramento": due barili affiancati sullo stesso lato,
    // metà ponte chiuso, quindi bisogna passare dall'altra parte.
    barricadeChance: 0.3,
    barricadeSpread: 1.9, // distanza fra i due barili dello sbarramento
    rapidFireChance: 0.45, // altrimenti il bonus è "+soldati"
    relicChance: 0.18, // barile speciale: rilascia una reliquia casuale
  },

  /* ------------------------------------------------------------------ */
  /* Corsie che crollano                                                 */
  /* ------------------------------------------------------------------ */
  collapses: {
    // Tratti di corsia che cedono, con un avviso prima: si schivano spostandosi
    // in un'altra corsia. Usa le stesse tre corsie dello slam del boss
    // (`CONFIG.boss.laneCenters`, `laneWidth`), ma non tocca il layout né il
    // generatore casuale degli altri ostacoli.
    fromLevel: 2,
    baseCount: 2, // al livello fromLevel
    moreEvery: 3, // +1 ogni tre livelli (livelli 5, 8, ...)
    maxCount: 4,
    length: 7, // lunghezza di ogni tratto che cede
    warnDistance: 16, // metri prima del tratto in cui parte l'avviso
    // I tratti si distribuiscono lungo il ponte tra queste due frazioni di
    // endZ: ogni tratto pesca una posizione casuale dentro la sua fascia, così
    // posizione e corsia cambiano a ogni tentativo (riprova compresa).
    firstTarget: 0.15,
    lastTarget: 0.85,
    minZ: 24, // non più vicino dell'inizio del ponte
    // Margini liberi oltre il tratto: pannelli e santuari più larghi perché la
    // scelta e i cartelli restano leggibili, barili e orde solo per non
    // sovrapporsi. Se il ponte è troppo affollato si riprova con questi
    // margini dimezzati (`relaxedScale`), mai sotto il tratto stesso. Tra due
    // crolli l'avviso del secondo parte dopo che la folla ha superato il primo.
    panelClearance: 10,
    obstacleClearance: 8, // barili e orde
    shrineClearance: 14,
    relaxedScale: 0.5,
    collapseClearance: 20,
    // Frazione di folla persa se si è sulla corsia quando cede, mai meno di 1.
    lossFraction: 0.2,
  },

  /* ------------------------------------------------------------------ */
  /* Orde di nemici                                                      */
  /* ------------------------------------------------------------------ */
  enemies: {
    minGap: 26,
    maxGap: 34,
    baseCount: 4,
    countPerLevel: 1,
    maxCount: 14,
    speed: 3.6,
    activationDistance: 48, // iniziano a caricare a questa distanza
    // Da che livello le orde possono arrivare anche dai lati (da fuori il
    // ponte) invece che tutte davanti: chi converge di lato buca il fuoco
    // frontale, quindi bisogna spostarsi invece di restare fermi a sparare.
    flankFromLevel: 2,
    flankChance: 0.4,
    spreadX: 3.6,
    spreadZ: 1.6,
    // Corridore: nemico che chiede una priorità. Dal livello 2 ogni orda ne
    // schiera `runnerPerHorde` in testa (sostituendo un nemico normale, senza
    // estrarre altri numeri casuali): è più veloce (`runnerSpeed`), chiede
    // `runnerHits` colpi per cadere e se arriva alla folla porta via
    // `runnerLoss` soldati invece di uno. Il livello 1 resta senza corridori,
    // quindi il suo tracciato e le sue orde non cambiano.
    runnerFromLevel: 2,
    runnerPerHorde: 1,
    runnerSpeed: 9.5,
    runnerHits: 2, // colpi necessari per abbatterlo
    // Arriva da fuori il bordo del ponte, come le orde laterali, alternando il
    // lato a ogni orda: il fuoco frontale non lo copre finché non entra nella
    // linea di tiro.
    runnerFromSide: true,
    runnerSideMargin: 3.5, // metri oltre il bordo del ponte (a 4.0 il bot dei barili perde troppo)
    runnerSideJitter: 2.4, // variazione casuale del punto di partenza
    // Quota del tempo di avvicinamento in cui il Corridore laterale resta
    // nella linea di fuoco: è solo del modello (balance-sim, relic-curve), non del gioco.
    runnerSideExposure: 0.01,
    runnerLoss: 3,
    // Esplosivo: nemico lento e grosso che si ferma a distanza, accende un
    // cerchio a terra e dopo la miccia esplode colpendo la folla nel raggio.
    // Dal livello 2, uno per orda (prende il posto di un nemico normale, senza
    // estrarre altri numeri casuali). Si può abbattere prima dello scoppio:
    // l'avviso a terra serve a scegliere se spararlo o uscire dal cerchio.
    explosiveFromLevel: 2,
    explosivePerHorde: 1,
    explosiveSpeed: 2.5,
    explosiveHits: 1,
    explosiveTriggerDistance: 7,
    explosiveFuseSeconds: 1.1,
    explosiveRadius: 3.4,
    explosiveDamageFraction: 0.15,
  },

  /* ------------------------------------------------------------------ */
  /* Boss finale                                                         */
  /* ------------------------------------------------------------------ */
  boss: {
    zClear: 7, // distanza del boss dalla fine del ponte
    radius: 3.0,
    // Raggio del core (punto debole): serve al gioco per il bersaglio e alla
    // simulazione per la quota di colpi che lo centra quando è esposto.
    weakPointRadius: 0.85,

    // Attacchi a corsia: le tre corsie coprono tutta la larghezza del ponte,
    // così non resta una fascia laterale dove evitare ogni attacco.
    laneWidth: 3.7,
    laneDepth: 15,
    laneCenters: { left: -3.66, center: 0, right: 3.66 },
    firstAttackDelay: 1.2,
    impactDuration: 0.35,

    // Punto debole: si apre dopo ogni slam e moltiplica il danno dei colpi
    // che centrano il core (bersaglio separato, più piccolo del corpo).
    weakPointMultiplier: 3,
    weakPointDuration: 2.0,
    // Il core, quando si apre, scivola verso la corsia appena colpita: chi
    // resta nella corsia libera non lo centra più e deve riposizionarsi. Il
    // valore è lo spostamento massimo (corsie laterali); il corpo del boss
    // resta fermo, quindi il core resta dentro il petto.
    coreLaneOffset: 1.1,

    // Da questo livello lo slam include SEMPRE la corsia dove sta la folla: se
    // il pattern della fase non la prevede, si sostituisce una delle sue
    // corsie, quindi almeno una resta libera. Prima le tre corsie si
    // accendevano a turno e chi restava fermo veniva preso una volta su tre,
    // perciò i livelli alti si finivano senza mai spostarsi.
    aimFromLevel: 3,

    // Secondi in cui la folla non spara dopo uno slam incassato: il colpo non
    // toglie solo soldati, butta giù la folla. Chi si sposta non lo prende mai;
    // chi resta fermo perde folla e fuoco insieme, quindi lo scontro si
    // allunga e gli slam arrivano più spesso: da soli fermare la folla non li
    // fermava perché gli HP del boss muoiono in ~5 s, cioè 2-3 slam, e 2-3
    // colpi al 30% non azzerano una folla grande (0,7^3 = 34% resta).
    // 0,6 s è la misura scelta. A 1,0 s il verdetto era lo stesso (chi resta
    // fermo perdeva 13/14 scontri), ma costava più caro a chi si muove: gli
    // scontri di chi schiva l'85% si allungavano fino a +18% (Lv 1 +37%) e
    // quelli di chi schiva la metà fino a +96%. A 0,6 s restano +4-12%
    // (Lv 1 +32%) e +13-42%, con lo stesso esito per chi sta fermo.
    stunSeconds: 0.6,

    // Danno moderato (30%, minimo 10) ma attacchi molto ravvicinati:
    // un solo errore è recuperabile; restare fermo per tutto lo scontro uccide.
    // Le fasi sotto possono sovrascrivere questi valori se necessario.

    // Soglie di fase (frazione di HP): sopra 66% fase 1, sopra 33% fase 2.
    // `rimOpacity`: opacità del bordo acceso del corpo (boss.js). In fase 3
    // il rosso è più cupo, quindi il bordo sale a 0,4 per staccarlo dal fondo.
    phaseThresholds: [0.66, 0.33],
    phases: [
      {
        name: 'FASE 1',
        color: '#a81c28',
        glow: 0.1,
        rimOpacity: 0.32,
        attackInterval: 1.2,
        telegraph: 0.8,
        damageFraction: 0.3,
        minDamage: 10,
        patterns: [['center'], ['left'], ['right']],
      },
      {
        name: 'FASE 2',
        color: '#841420',
        glow: 0.3,
        rimOpacity: 0.32,
        attackInterval: 1.0,
        telegraph: 0.7,
        damageFraction: 0.3,
        minDamage: 10,
        patterns: [
          ['left', 'center'],
          ['center', 'right'],
          ['left', 'right'],
        ],
      },
      {
        name: 'FASE 3',
        color: '#6d1220',
        glow: 0.55,
        rimOpacity: 0.4,
        attackInterval: 0.8,
        telegraph: 0.6,
        damageFraction: 0.3,
        minDamage: 10,
        patterns: [
          ['left', 'center'],
          ['center', 'right'],
          ['left', 'right'],
        ],
      },
    ],
  },

  /* ------------------------------------------------------------------ */
  /* Reliquie: rendimenti decrescenti                                    */
  /* ------------------------------------------------------------------ */
  relics: {
    // La prima copia di una reliquia vale l'effetto pieno del catalogo; le
    // copie successive ne danno una frazione geometrica (0,85 → 100%, 85%,
    // 72%, 61%...). Si riduce solo l'incremento dei moltiplicatori (danno,
    // cadenza, velocità, reclute): i bonus piatti restano interi.
    stackDecay: 0.85,
    // Nessuna copia scende sotto questa quota: accumulare ha sempre senso.
    stackFloor: 0.2,
  },

  /* ------------------------------------------------------------------ */
  /* Bilanciamento (HP da durata obiettivo)                              */
  /* ------------------------------------------------------------------ */
  balance: {
    // Folla usata come riferimento per gli HP: cresce lungo il ponte. Non è un
    // limite di gioco.
    referenceCrowdStart: 10,
    referenceCrowdEnd: 40,

    // Gli HP di boss e barili crescono con la potenza di fuoco della run
    // (danno × cadenza delle reliquie) elevata a questo esponente. Sotto 1 le
    // build forti accorciano davvero gli scontri senza che quelle deboli
    // restino bloccate: potenza 1000 → scontri ~2,8 volte più rapidi.
    // Misurato con le offerte reali dei santuari (folla 40 sul boss, 25 a metà
    // ponte per il barile): al livello 14 il boss passa da 8,0 s a ~2,7 s e il
    // barile da 2,5 s a ~0,86 s; al livello 1 non cambia nulla.
    // Con 1 il vantaggio delle reliquie di danno si annulla (gli HP crescono
    // quanto il danno), con 0 gli HP sarebbero fissi.
    hpPowerExponent: 0.85,

    // Boss e barili non hanno una curva di resistenza per livello: gli HP si
    // ricavano dalla durata obiettivo × potenza di fuoco della run (danno ×
    // cadenza delle reliquie, vedi balance.js), quindi gli stessi secondi di
    // fuoco a ogni livello e con qualsiasi build.

    // Gli HP del boss scalano con la folla EFFETTIVA al momento dello scontro
    // (non con quella di inizio livello): il fattore è
    // (DPS della folla ingaggiata / DPS di referenceCrowdEnd) elevato a questo
    // esponente. Con 0 il boss diventa una formalità quando si arriva in tanti
    // (0,3-0,7 s), con 1 il vantaggio della folla viene annullato del tutto.
    // Misurato sui livelli 8-14 con e senza trascinamento: con 0,6 il boss
    // scende a 1,9 s al livello 8 (da 4,6 s) e a 1,2 s al 14; con 0,8 resta
    // 2,6 s e 1,8 s, più leggibile come scontro. Nessun livello diventa più
    // difficile con il trascinamento. Il livello 1 è escluso dal ricalcolo e
    // usa quindi il riferimento, mantenendo i suoi valori.
    bossCrowdExponent: 0.8,

    // Percentuale del DPS teorico che colpisce davvero (proiettili a vuoto,
    // tempo di volo, dispersione). Il boss è un bersaglio molto più grande
    // del barile, quindi assorbe una quota maggiore dei colpi.
    barrelHitEfficiency: 0.62,
    bossHitEfficiency: 0.95,

    // Le regole dei barili corazzati (proporzione, premi e soglie di livello)
    // stanno in CONFIG.barrels.

    // Durate obiettivo alla folla di riferimento.
    barrelSeconds: 2.5,
    bossSeconds: 8,

    // Durata minima dello scontro: gli HP non scendono sotto quelli che la
    // folla di ingaggio consumerebbe in questi secondi. Serve perché con il
    // trascinamento la folla cresce e il boss dei livelli alti moriva in 1,5 s,
    // prima del primo slam: punto debole e schivate non esistevano. Il livello
    // 1 resta invariato, perché a potenza 1 la soglia (456 HP) è sotto i 608
    // HP del suo boss.
    bossMinSeconds: 6,

    // Primo livello: si arriva al boss con una ventina di soldati, non con i 40
    // di riferimento, quindi con gli HP di sempre lo scontro durava ~16 s,
    // il più lungo della run. Questa riduzione riporta il primo boss sui
    // ~11 s; gli altri livelli non la usano, perché i loro HP si tarano sulla
    // folla che hanno davvero addosso.
    bossFirstLevelScale: 0.73,

    // Limiti di sicurezza per non generare HP assurdi. Alti apposta: gli HP
    // crescono con la potenza della run, quindi il tetto è un paracadute per
    // build estreme, non una bilancia.
    // Devono restare SOPRA il pavimento di durata (bossMinSeconds), che ha
    // sempre l'ultima parola: con 5 M il boss scavalcava il tetto già dal
    // livello 15 (~165 M di pavimento al 30) e il numero non diceva più la
    // verità. Il tetto dei barili vale per gli HP alla folla di riferimento
    // (la base), non per il ricalcolo sulla folla presente dei corazzati.
    barrelHpMin: 12,
    barrelHpMax: 50000000,
    bossHpMin: 80,
    bossHpMax: 500000000,
  },
};
