/**
 * world.js — Ambiente: cielo, acqua, ponte, ringhiere e sagome laterali.
 * Puramente estetico: nessuna logica di gioco.
 *
 * Notte al neon: cielo sfumato dipinto una volta su una tela piccola, materiali
 * scuri e strisce additive al posto di luci vere. Niente texture da scaricare,
 * niente passaggi a schermo intero: il costo è qualche disegno in più.
 *
 * `setBiome` cambia palette, nebbia e sagome laterali a ogni bioma (vedi
 * CONFIG.biomes): il mondo si costruisce una volta sola e aggiorna i materiali.
 */
import * as THREE from '../vendor/three.module.js';
import { CONFIG } from './config.js';
import { biomeForLevel } from './biomes.js';
import { mulberry32 } from './utils.js';

/** Materiale che si accende: colore pieno, somma sulla scena, niente ombre. */
function neonMaterial(color, opacity) {
  return new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
}

/** Due materiali per le sagome lontane: chiare e scure, con un filo di luce. */
function obstacleMaterials(theme, flatShading = false) {
  return [
    new THREE.MeshStandardMaterial({
      color: theme.island,
      emissive: theme.islandGlow,
      emissiveIntensity: 0.5,
      roughness: 1,
      flatShading,
    }),
    new THREE.MeshStandardMaterial({
      color: theme.islandLight,
      emissive: theme.islandGlowLight,
      emissiveIntensity: 0.5,
      roughness: 1,
      flatShading,
    }),
  ];
}

/**
 * Sagome laterali di un bioma. Sono ostacoli solo di scena (mai sulla corsia):
 * citta` lontana per il porto, scogli per la scogliera, guglie per il cratere.
 */
const OBSTACLE_SHAPES = {
  city: {
    geometry: () => new THREE.BoxGeometry(1, 1, 1),
    count: 26,
    flat: false,
    place: (mesh, rng, length) => {
      const side = rng() < 0.5 ? -1 : 1;
      const height = 3 + rng() * 12;
      mesh.scale.set(4 + rng() * 10, height, 4 + rng() * 10);
      mesh.position.set(side * (18 + rng() * 42), -2.4 + height / 2, rng() * length);
    },
  },
  rocks: {
    geometry: () => new THREE.DodecahedronGeometry(1, 0),
    count: 28,
    flat: true,
    place: (mesh, rng, length) => {
      const side = rng() < 0.5 ? -1 : 1;
      const radius = 2.4 + rng() * 5.5;
      const height = 2.5 + rng() * 5.5;
      mesh.scale.set(radius, height, radius * (0.8 + rng() * 0.4));
      mesh.rotation.y = rng() * Math.PI * 2;
      mesh.position.set(side * (13 + rng() * 36), -2.4 + height * 0.35, rng() * length);
    },
  },
  spires: {
    geometry: () => new THREE.ConeGeometry(1, 1, 5),
    count: 26,
    flat: true,
    place: (mesh, rng, length) => {
      const side = rng() < 0.5 ? -1 : 1;
      const radius = 1.5 + rng() * 2.8;
      const height = 5 + rng() * 11;
      mesh.scale.set(radius, height, radius);
      mesh.rotation.y = rng() * Math.PI * 2;
      mesh.position.set(side * (16 + rng() * 40), -2.4 + height / 2, rng() * length);
    },
  },
};

function createObstacleGroup(biome, length, index) {
  const group = new THREE.Group();
  group.userData.biomeId = biome.id;
  // Il primo bioma conserva le stesse chiamate a Math.random di sempre, così
  // la scena del livello 1 (e del menu) resta identica. Gli altri usano un
  // generatore proprio: costruirli non tocca i numeri casuali del livello.
  const rng = index === 0 ? Math.random : mulberry32(0xb10 + index * 97);
  const shape = OBSTACLE_SHAPES[biome.obstacles] ?? OBSTACLE_SHAPES.city;
  const geometry = shape.geometry();
  const materials = obstacleMaterials(biome.theme, shape.flat);
  for (let i = 0; i < shape.count; i += 1) {
    const mesh = new THREE.Mesh(geometry, materials[i % 3 === 0 ? 0 : 1]);
    shape.place(mesh, rng, length);
    group.add(mesh);
  }
  return group;
}

export function createWorld(scene) {
  const firstBiome = biomeForLevel(1);
  const theme = firstBiome.theme;

  scene.background = new THREE.Color(theme.skyTop);
  scene.fog = new THREE.Fog(theme.fog, theme.fogNear, theme.fogFar);

  /* ------------------------------- cielo ------------------------------ */
  // Sfera vista da dentro con una sfumatura verticale: 4×256 pixel di tela.
  const skyCanvas = document.createElement('canvas');
  skyCanvas.width = 4;
  skyCanvas.height = 256;
  const skyContext = skyCanvas.getContext('2d');
  const paintSky = (next) => {
    const gradient = skyContext.createLinearGradient(0, 0, 0, 256);
    gradient.addColorStop(0, next.skyTop);
    gradient.addColorStop(0.55, next.skyMid);
    gradient.addColorStop(1, next.skyHorizon);
    skyContext.fillStyle = gradient;
    skyContext.fillRect(0, 0, 4, 256);
  };

  const skyTexture = new THREE.CanvasTexture(skyCanvas);
  skyTexture.colorSpace = THREE.SRGBColorSpace;
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(360, 16, 12),
    new THREE.MeshBasicMaterial({
      map: skyTexture,
      side: THREE.BackSide,
      fog: false,
      depthWrite: false,
    })
  );
  scene.add(sky);

  // La sfera resta sulla camera: altrimenti a fine ponte la camera le arriva
  // vicina e la sfumatura si stringe. Un solo disegno, nessun costo in più.
  sky.onBeforeRender = (renderer, sceneRef, camera) => {
    sky.position.copy(camera.position);
    sky.updateMatrixWorld();
  };

  /* ------------------------------- luci ------------------------------- */
  // Luna fredda dall'alto e un riempimento del colore d'accento del bioma:
  // due direzionali più un emisfero, come prima per numero di luci.
  scene.add(new THREE.HemisphereLight('#6f8fc9', '#0a1020', 0.85));

  const moon = new THREE.DirectionalLight('#cfe0ff', 1.8);
  moon.position.set(8, 20, -10);
  scene.add(moon);

  const fill = new THREE.DirectionalLight(theme.neonAlt, 0.7);
  fill.position.set(-10, 5, 14);
  scene.add(fill);

  /* ------------------------------- ponte ------------------------------ */
  const world = new THREE.Group();
  scene.add(world);

  const width = CONFIG.bridge.deckWidth;
  const length = CONFIG.bridge.length;

  // Acqua sotto il ponte
  const waterMaterial = new THREE.MeshStandardMaterial({
    color: theme.water,
    emissive: theme.waterGlow,
    emissiveIntensity: 0.5,
    roughness: 0.25,
    metalness: 0.55,
  });
  const water = new THREE.Mesh(new THREE.PlaneGeometry(420, length + 260), waterMaterial);
  water.rotation.x = -Math.PI / 2;
  water.position.set(0, -2.4, length / 2);
  world.add(water);

  // Riflesso dei neon sull'acqua: due strisce additive ai lati del ponte.
  const reflectionMaterial = neonMaterial(theme.neon, 0.14);
  const reflectionGeometry = new THREE.PlaneGeometry(3.2, length + 40);
  for (const side of [-1, 1]) {
    const reflection = new THREE.Mesh(reflectionGeometry, reflectionMaterial);
    reflection.rotation.x = -Math.PI / 2;
    reflection.position.set(side * (width / 2 + 2.4), -2.34, length / 2);
    world.add(reflection);
  }

  // Impalcato
  // Un filo di emissione sull'impalcato: sotto la camera arriva poca luce,
  // così il primo tratto non diventa un buco nero. Non alza il resto della scena.
  const deckMaterial = new THREE.MeshStandardMaterial({
    color: theme.deck,
    emissive: theme.deckGlow,
    emissiveIntensity: 0.7,
    roughness: 0.85,
    metalness: 0.1,
  });
  const deck = new THREE.Mesh(new THREE.BoxGeometry(width, 0.7, length + 20), deckMaterial);
  deck.position.set(0, -0.35, length / 2);
  world.add(deck);

  const matrix = new THREE.Matrix4();

  // Assi trasversali (InstancedMesh: un solo draw call)
  const plankGeometry = new THREE.BoxGeometry(width - 0.5, 0.07, 0.16);
  const plankMaterial = new THREE.MeshStandardMaterial({
    color: theme.plank,
    emissive: theme.plankGlow,
    emissiveIntensity: 0.6,
    roughness: 1,
  });
  const plankCount = Math.ceil(length / 2.6);
  const planks = new THREE.InstancedMesh(plankGeometry, plankMaterial, plankCount);
  for (let i = 0; i < plankCount; i += 1) {
    matrix.makeTranslation(0, 0.02, i * 2.6 + 1.3);
    planks.setMatrixAt(i, matrix);
  }
  planks.instanceMatrix.needsUpdate = true;
  planks.frustumCulled = false;
  world.add(planks);

  // Trattini luminosi ogni tre assi, uno per lato: leggono come pista.
  const dashGeometry = new THREE.BoxGeometry(0.22, 0.02, 0.55);
  const dashMaterial = neonMaterial(theme.neon, 0.6);
  const dashes = new THREE.InstancedMesh(dashGeometry, dashMaterial, Math.ceil(plankCount / 3) * 2);
  let dashIndex = 0;
  for (let i = 0; i < plankCount; i += 3) {
    for (const side of [-1, 1]) {
      matrix.makeTranslation(side * (width / 2 - 1.05), 0.08, i * 2.6 + 1.3);
      dashes.setMatrixAt(dashIndex, matrix);
      dashIndex += 1;
    }
  }
  dashes.instanceMatrix.needsUpdate = true;
  dashes.frustumCulled = false;
  world.add(dashes);

  // Ringhiere laterali
  const railMaterial = new THREE.MeshStandardMaterial({
    color: theme.rail,
    roughness: 0.35,
    metalness: 0.7,
  });
  const railGeometry = new THREE.BoxGeometry(0.3, 0.34, length + 20);
  const railBaseMaterial = new THREE.MeshStandardMaterial({
    color: theme.railBase,
    roughness: 0.8,
    metalness: 0.3,
  });
  const railBaseGeometry = new THREE.BoxGeometry(0.36, 0.5, length + 20);
  // Striscia luminosa sul corrimano: è il neon che si vede da lontano.
  const railGlowMaterial = neonMaterial(theme.neon, 0.85);
  const railGlowGeometry = new THREE.BoxGeometry(0.13, 0.09, length + 20);

  for (const side of [-1, 1]) {
    const rail = new THREE.Mesh(railGeometry, railMaterial);
    rail.position.set(side * (width / 2 - 0.05), 1.05, length / 2);
    world.add(rail);

    const base = new THREE.Mesh(railBaseGeometry, railBaseMaterial);
    base.position.set(side * (width / 2 - 0.05), 0.25, length / 2);
    world.add(base);

    const glow = new THREE.Mesh(railGlowGeometry, railGlowMaterial);
    glow.position.set(side * (width / 2 - 0.05), 1.24, length / 2);
    world.add(glow);
  }

  // Pali della ringhiera, con la punta accesa
  const postGeometry = new THREE.BoxGeometry(0.42, 1.25, 0.42);
  const postMaterial = new THREE.MeshStandardMaterial({
    color: theme.post,
    roughness: 0.7,
    metalness: 0.35,
  });
  const capGeometry = new THREE.BoxGeometry(0.2, 0.12, 0.2);
  const capMaterial = neonMaterial(theme.neonAlt, 0.9);
  const postsPerSide = Math.floor(length / 8) + 1;
  const posts = new THREE.InstancedMesh(postGeometry, postMaterial, postsPerSide * 2);
  const caps = new THREE.InstancedMesh(capGeometry, capMaterial, postsPerSide * 2);
  let postIndex = 0;
  for (const side of [-1, 1]) {
    for (let z = 0; z <= length; z += 8) {
      matrix.makeTranslation(side * (width / 2 - 0.05), 0.5, z);
      posts.setMatrixAt(postIndex, matrix);
      matrix.makeTranslation(side * (width / 2 - 0.05), 1.2, z);
      caps.setMatrixAt(postIndex, matrix);
      postIndex += 1;
    }
  }
  posts.instanceMatrix.needsUpdate = true;
  posts.frustumCulled = false;
  caps.instanceMatrix.needsUpdate = true;
  caps.frustumCulled = false;
  world.add(posts, caps);

  // Linea di partenza
  const startLineMaterial = neonMaterial(theme.neon, 0.9);
  const startLine = new THREE.Mesh(
    new THREE.BoxGeometry(width - 1.2, 0.08, 0.4),
    startLineMaterial
  );
  startLine.position.set(0, 0.05, 2);
  world.add(startLine);

  // Arena del boss: disco rosso spento e anello acceso sul bordo. Resta rossa
  // in tutti i biomi: è il colore del pericolo, non dell'ambiente.
  const arenaZ = length - CONFIG.boss.zClear;
  const arena = new THREE.Mesh(
    new THREE.CylinderGeometry(4.3, 4.3, 0.12, 40),
    new THREE.MeshStandardMaterial({
      color: '#fb7185',
      emissive: '#7f1d3a',
      emissiveIntensity: 0.8,
      roughness: 0.6,
      transparent: true,
      opacity: 0.2,
    })
  );
  arena.position.set(0, 0.07, arenaZ);
  world.add(arena);

  const arenaRing = new THREE.Mesh(new THREE.RingGeometry(4.24, 4.44, 48), neonMaterial('#f472b6', 0.55));
  arenaRing.rotation.x = -Math.PI / 2;
  arenaRing.position.set(0, 0.14, arenaZ);
  world.add(arenaRing);

  /* -------------------------- cambio bioma ---------------------------- */
  const obstacleGroups = new Map();
  let activeBiomeId = null;

  const applyTheme = (next) => {
    scene.background.set(next.skyTop);
    scene.fog.color.set(next.fog);
    scene.fog.near = next.fogNear;
    scene.fog.far = next.fogFar;
    paintSky(next);
    skyTexture.needsUpdate = true;
    fill.color.set(next.neonAlt);
    waterMaterial.color.set(next.water);
    waterMaterial.emissive.set(next.waterGlow);
    reflectionMaterial.color.set(next.neon);
    deckMaterial.color.set(next.deck);
    deckMaterial.emissive.set(next.deckGlow);
    plankMaterial.color.set(next.plank);
    plankMaterial.emissive.set(next.plankGlow);
    dashMaterial.color.set(next.neon);
    railMaterial.color.set(next.rail);
    railBaseMaterial.color.set(next.railBase);
    railGlowMaterial.color.set(next.neon);
    postMaterial.color.set(next.post);
    capMaterial.color.set(next.neonAlt);
    startLineMaterial.color.set(next.neon);
  };

  const setBiome = (biome) => {
    if (biome.id === activeBiomeId) return;
    applyTheme(biome.theme);
    let group = obstacleGroups.get(biome.id);
    if (!group) {
      const index = CONFIG.biomes.list.indexOf(biome);
      group = createObstacleGroup(biome, length, index);
      obstacleGroups.set(biome.id, group);
      world.add(group);
    }
    for (const [id, other] of obstacleGroups) other.visible = id === biome.id;
    activeBiomeId = biome.id;
  };

  setBiome(firstBiome);
  return { setBiome };
}
