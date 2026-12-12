/**
 * world.js — Ambiente: cielo, acqua, ponte, ringhiere e isole decorative.
 * Puramente estetico: nessuna logica di gioco.
 *
 * Notte al neon: cielo sfumato dipinto una volta su una tela piccola, materiali
 * scuri e strisce additive al posto di luci vere. Niente texture da scaricare,
 * niente passaggi a schermo intero: il costo è qualche disegno in più.
 */
import * as THREE from '../vendor/three.module.js';
import { CONFIG } from './config.js';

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

export function createWorld(scene) {
  const theme = CONFIG.graphics.theme;

  scene.background = new THREE.Color(theme.skyTop);
  scene.fog = new THREE.Fog(theme.fog, 60, 210);

  /* ------------------------------- cielo ------------------------------ */
  // Sfera vista da dentro con una sfumatura verticale: 4×256 pixel di tela,
  // un solo disegno. Prima il cielo era un colore piatto, un muro in alto.
  const skyCanvas = document.createElement('canvas');
  skyCanvas.width = 4;
  skyCanvas.height = 256;
  const skyContext = skyCanvas.getContext('2d');
  const skyGradient = skyContext.createLinearGradient(0, 0, 0, 256);
  skyGradient.addColorStop(0, theme.skyTop);
  skyGradient.addColorStop(0.55, theme.skyMid);
  skyGradient.addColorStop(1, theme.skyHorizon);
  skyContext.fillStyle = skyGradient;
  skyContext.fillRect(0, 0, 4, 256);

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
  // Luna fredda dall'alto e un riempimento viola di lato: due direzionali più
  // un emisfero, come prima per numero di luci.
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
  const water = new THREE.Mesh(
    new THREE.PlaneGeometry(420, length + 260),
    new THREE.MeshStandardMaterial({
      color: theme.water,
      emissive: theme.waterGlow,
      emissiveIntensity: 0.5,
      roughness: 0.25,
      metalness: 0.55,
    })
  );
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
  const deck = new THREE.Mesh(
    new THREE.BoxGeometry(width, 0.7, length + 20),
    new THREE.MeshStandardMaterial({
      color: theme.deck,
      emissive: theme.deckGlow,
      emissiveIntensity: 0.7,
      roughness: 0.85,
      metalness: 0.1,
    })
  );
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
  const startLine = new THREE.Mesh(
    new THREE.BoxGeometry(width - 1.2, 0.08, 0.4),
    neonMaterial(theme.neon, 0.9)
  );
  startLine.position.set(0, 0.05, 2);
  world.add(startLine);

  // Arena del boss: disco rosso spento e anello acceso sul bordo.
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

  /* --------------------------- isole lontane -------------------------- */
  const islandGeometry = new THREE.BoxGeometry(1, 1, 1);
  // Sagome con un filo di luce: si leggono nella nebbia senza diventare
  // il soggetto della scena.
  const islandMaterials = [
    new THREE.MeshStandardMaterial({
      color: theme.island,
      emissive: theme.islandGlow,
      emissiveIntensity: 0.5,
      roughness: 1,
    }),
    new THREE.MeshStandardMaterial({
      color: theme.islandLight,
      emissive: theme.islandGlowLight,
      emissiveIntensity: 0.5,
      roughness: 1,
    }),
  ];

  for (let i = 0; i < 26; i += 1) {
    const side = Math.random() < 0.5 ? -1 : 1;
    const height = 3 + Math.random() * 12;
    const island = new THREE.Mesh(islandGeometry, islandMaterials[i % 3 === 0 ? 0 : 1]);
    island.scale.set(4 + Math.random() * 10, height, 4 + Math.random() * 10);
    island.position.set(
      side * (18 + Math.random() * 42),
      -2.4 + height / 2,
      Math.random() * length
    );
    world.add(island);
  }
}
