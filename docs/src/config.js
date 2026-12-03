/**
 * config.js — Pannello di controllo del gioco.
 *
 * Tutti i numeri "da game designer" stanno qui: velocità, rateo di fuoco,
 * valori dei pannelli, durate obiettivo di barili e boss, dimensione delle
 * orde. Modifica questi valori e ricarica la pagina: nessun altro file va toccato.
 */
export const CONFIG = {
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
    maxCount: 400, // limite logico (il numero sopra la folla)
    maxVisibleSoldiers: 48, // limite di mesh visibili (e di colpi per salva)
    spacing: 0.64, // distanza tra i soldati nella formazione circolare
    maxRadius: 3.05, // raggio massimo della formazione
    dragWorldPerScreen: 9.5, // unità di mondo per uno swipe a tutta larghezza
    followSmoothing: 13, // reattività della folla al trascinamento
    edgeMargin: 0.55, // margine del centro folla dai bordi del ponte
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
  /* Combattimento                                                       */
  /* ------------------------------------------------------------------ */
  combat: {
    fireInterval: 0.5, // secondi tra una salva e la successiva
    bulletSpeed: 60,
    bulletLife: 0.9, // secondi (raggio ~54 unità: gli ostacoli non si sparano da lontano)
    bulletDamage: 1,
    extraSoldiersPerDamage: 24, // oltre i visibili: +1 danno ogni 24 soldati
    bulletSpread: 0.35, // dispersione orizzontale dei proiettili
    poolSize: 600, // dimensione fissa del pool di proiettili
    rapidFireMultiplier: 2, // moltiplicatore del rateo con il bonus
    rapidFireDuration: 6, // secondi
  },

  /* ------------------------------------------------------------------ */
  /* Pannelli matematici                                                 */
  /* ------------------------------------------------------------------ */
  panels: {
    firstZ: 26,
    minGap: 20,
    maxGap: 26,
    height: 2.4,
    // Operazioni "blu" (aiutano la folla). Sono percentuali: restano
    // rilevanti sia con 20 sia con 200 soldati. Il tutorial usa valori fissi.
    good: [
      { kind: 'addPercent', value: 25 },
      { kind: 'addPercent', value: 50 },
      { kind: 'mul', value: 2 },
    ],
    // Operazioni "rosse" (danneggiano la folla)
    bad: [
      { kind: 'subPercent', value: 20 },
      { kind: 'subPercent', value: 25 },
      { kind: 'div', value: 2 },
    ],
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
    // Travolgere un barile toglie i suoi HP residui, ma mai più di questa
    // frazione della folla: gli HP dei barili crescono con il livello (fino a
    // centinaia di migliaia), i soldati no. Senza il tetto, dal livello 4 un
    // solo contatto azzerava la run.
    trampleFraction: 0.5,
    rapidFireChance: 0.45, // altrimenti il bonus è "+soldati"
    relicChance: 0.18, // barile speciale: rilascia una reliquia casuale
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
    spreadX: 3.6,
    spreadZ: 1.6,
  },

  /* ------------------------------------------------------------------ */
  /* Boss finale                                                         */
  /* ------------------------------------------------------------------ */
  boss: {
    zClear: 7, // distanza del boss dalla fine del ponte
    radius: 3.0,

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

    // Danno moderato (30%, minimo 10) ma attacchi molto ravvicinati:
    // un solo errore è recuperabile; restare fermo per tutto lo scontro uccide.
    // Le fasi sotto possono sovrascrivere questi valori se necessario.

    // Soglie di fase (frazione di HP): sopra 66% fase 1, sopra 33% fase 2.
    phaseThresholds: [0.66, 0.33],
    phases: [
      {
        name: 'FASE 1',
        color: '#dc2626',
        glow: 0,
        attackInterval: 1.2,
        telegraph: 0.8,
        damageFraction: 0.3,
        minDamage: 10,
        patterns: [['center'], ['left'], ['right']],
      },
      {
        name: 'FASE 2',
        color: '#b91c1c',
        glow: 0.3,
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
        color: '#991b1b',
        glow: 0.55,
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

    // Resistenza per livello. Il livello 1 vale sempre 1, quindi i suoi valori
    // restano quelli di prima.
    //
    // Il DPS del giocatore non cresce in modo uniforme: con i rendimenti
    // decrescenti delle reliquie i primi livelli valgono ~2-3× di DPS, poi la
    // curva si appiattisce (~1,3×). Una crescita HP unica quindi lascia i
    // livelli 4-6 più facili del primo. Per questo la crescita è a due tratti:
    // le prime `hpEarlyLevels` transizioni (dal livello 1 al livello
    // `hpEarlyLevels + 1`) usano `hpEarlyGrowth`, poi si passa alla crescita di
    // regime `hpGrowthPerLevel` (dunque dal livello `hpEarlyLevels + 2`).
    // Misurato con `bun tools/relic-curve.js` (colonna DPS/HP, offerte reali
    // dei santuari):
    //   tratto unico ×2 (1 / 1):  2,9× al livello 1, 6,3× al 4, pareggio all'11
    //   questi valori:            2,9× al 1, 3,2× al 4, 1,3× al 10, 0,9× al 12,
    //                             pareggio al 12: gobba dei livelli 4-6 ridotta
    //                             a +12% sul primo invece di +120%
    hpEarlyGrowth: 1.5, // ×2,5 per transizione, per le prime hpEarlyLevels
    hpEarlyLevels: 4, // 4 transizioni: livelli 1→5, regime dal 6
    hpGrowthPerLevel: 0.6, // ×1,6 di regime

    // Percentuale del DPS teorico che colpisce davvero (proiettili a vuoto,
    // tempo di volo, dispersione). Il boss è un bersaglio molto più grande
    // del barile, quindi assorbe una quota maggiore dei colpi.
    barrelHitEfficiency: 0.62,
    bossHitEfficiency: 0.95,

    // Durate obiettivo alla folla di riferimento.
    barrelSeconds: 2.5,
    bossSeconds: 8,

    // Limiti di sicurezza per non generare HP assurdi. Alti apposta: con la
    // crescita composta il tetto serve solo da paracadute, non da bilancia.
    barrelHpMin: 12,
    barrelHpMax: 1000000,
    bossHpMin: 80,
    bossHpMax: 5000000,
  },
};
