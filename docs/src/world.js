/**
 * world.js — Ambiente: cielo, acqua, ponte, ringhiere e isole decorative.
 * Puramente estetico: nessuna logica di gioco.
 */
import * as THREE from '../vendor/three.module.js';
import { CONFIG } from './config.js';

export function createWorld(scene) {
  scene.background = new THREE.Color('#a8e4f4');
  scene.fog = new THREE.Fog('#a8e4f4', 60, 185);

  /* ------------------------------- luci ------------------------------- */
  scene.add(new THREE.HemisphereLight('#ffffff', '#78c6b4', 0.95));

  const sun = new THREE.DirectionalLight('#fff4d6', 1.65);
  sun.position.set(9, 18, -6);
  scene.add(sun);

  const fill = new THREE.DirectionalLight('#9ec9ff', 0.45);
  fill.position.set(-8, 8, 12);
  scene.add(fill);

  /* ------------------------------- ponte ------------------------------ */
  const world = new THREE.Group();
  scene.add(world);

  const width = CONFIG.bridge.deckWidth;
  const length = CONFIG.bridge.length;

  // Acqua sotto il ponte
  const water = new THREE.Mesh(
    new THREE.PlaneGeometry(420, length + 260),
    new THREE.MeshStandardMaterial({ color: '#4fbfe4', roughness: 0.22, metalness: 0.15 })
  );
  water.rotation.x = -Math.PI / 2;
  water.position.set(0, -2.4, length / 2);
  world.add(water);

  // Impalcato
  const deck = new THREE.Mesh(
    new THREE.BoxGeometry(width, 0.7, length + 20),
    new THREE.MeshStandardMaterial({ color: '#f4ead8', roughness: 0.9 })
  );
  deck.position.set(0, -0.35, length / 2);
  world.add(deck);

  // Assi trasversali (InstancedMesh: un solo draw call)
  const plankGeometry = new THREE.BoxGeometry(width - 0.5, 0.07, 0.16);
  const plankMaterial = new THREE.MeshStandardMaterial({ color: '#e2d3ba', roughness: 1 });
  const plankCount = Math.ceil(length / 2.6);
  const planks = new THREE.InstancedMesh(plankGeometry, plankMaterial, plankCount);
  const matrix = new THREE.Matrix4();
  for (let i = 0; i < plankCount; i += 1) {
    matrix.makeTranslation(0, 0.02, i * 2.6 + 1.3);
    planks.setMatrixAt(i, matrix);
  }
  planks.instanceMatrix.needsUpdate = true;
  planks.frustumCulled = false;
  world.add(planks);

  // Ringhiere laterali
  const railMaterial = new THREE.MeshStandardMaterial({ color: '#14b8a6', roughness: 0.45, metalness: 0.2 });
  const railGeometry = new THREE.BoxGeometry(0.3, 0.34, length + 20);
  const railBaseMaterial = new THREE.MeshStandardMaterial({ color: '#0f766e', roughness: 0.7 });
  const railBaseGeometry = new THREE.BoxGeometry(0.36, 0.5, length + 20);

  for (const side of [-1, 1]) {
    const rail = new THREE.Mesh(railGeometry, railMaterial);
    rail.position.set(side * (width / 2 - 0.05), 1.05, length / 2);
    world.add(rail);

    const base = new THREE.Mesh(railBaseGeometry, railBaseMaterial);
    base.position.set(side * (width / 2 - 0.05), 0.25, length / 2);
    world.add(base);
  }

  // Pali della ringhiera
  const postGeometry = new THREE.BoxGeometry(0.42, 1.25, 0.42);
  const postMaterial = new THREE.MeshStandardMaterial({ color: '#0f9b8e', roughness: 0.7 });
  const postsPerSide = Math.floor(length / 8) + 1;
  const posts = new THREE.InstancedMesh(postGeometry, postMaterial, postsPerSide * 2);
  let postIndex = 0;
  for (const side of [-1, 1]) {
    for (let z = 0; z <= length; z += 8) {
      matrix.makeTranslation(side * (width / 2 - 0.05), 0.5, z);
      posts.setMatrixAt(postIndex, matrix);
      postIndex += 1;
    }
  }
  posts.instanceMatrix.needsUpdate = true;
  posts.frustumCulled = false;
  world.add(posts);

  // Linea di partenza
  const startLine = new THREE.Mesh(
    new THREE.BoxGeometry(width - 1.2, 0.08, 0.4),
    new THREE.MeshStandardMaterial({ color: '#22c55e', roughness: 0.7 })
  );
  startLine.position.set(0, 0.05, 2);
  world.add(startLine);

  // Arena del boss
  const arena = new THREE.Mesh(
    new THREE.CylinderGeometry(4.3, 4.3, 0.12, 40),
    new THREE.MeshStandardMaterial({
      color: '#fb7185',
      roughness: 0.6,
      transparent: true,
      opacity: 0.26,
    })
  );
  arena.position.set(0, 0.07, length - CONFIG.boss.zClear);
  world.add(arena);

  /* --------------------------- isole lontane -------------------------- */
  const islandGeometry = new THREE.BoxGeometry(1, 1, 1);
  const islandMaterials = [
    new THREE.MeshStandardMaterial({ color: '#87cbb3', roughness: 1 }),
    new THREE.MeshStandardMaterial({ color: '#a9ddc9', roughness: 1 }),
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
