/**
 * collapse.js — Tratto di corsia che crolla.
 *
 * Un pericolo da schivare con il movimento: una corsia si crepa (avviso
 * lampeggiante con cartello "CROLLO") e poi cede per un tratto. Chi al momento
 * del crollo è ancora sulla corsia perde una frazione di folla; chi si è
 * spostato in un'altra corsia passa senza danni.
 *
 * Stati: 'idle' (normale), 'warning' (avviso), 'collapsed' (tratto aperto,
 * resta tale fino alla fine del livello).
 */
import * as THREE from '../vendor/three.module.js';
import { CONFIG } from './config.js';
import { collapseLoss } from './balance.js';
import { LabelSprite, formatCompact } from './utils.js';

const FALL_SECONDS = 0.7;

export class Collapse {
  constructor(parent, { z, laneX, laneWidth, effects = null }) {
    const cfg = CONFIG.collapses;
    this.z = z;
    this.laneX = laneX;
    this.laneWidth = laneWidth;
    this.length = cfg.length;
    this.warnDistance = cfg.warnDistance;
    this.effects = effects;
    this.state = 'idle';
    this.hit = false;
    this.fall = 0;

    /* --------------------------- avviso ------------------------------- */
    // Macchia e bordi luminosi sulla corsia: stesso linguaggio dello slam del
    // boss, ma in ambra per distinguerlo dal rosso del boss.
    this.warningMaterial = new THREE.MeshBasicMaterial({
      color: '#f59e0b',
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.warning = new THREE.Mesh(
      new THREE.PlaneGeometry(laneWidth - 0.12, this.length),
      this.warningMaterial
    );
    this.warning.rotation.x = -Math.PI / 2;
    // Sopra assi e trattini luminosi (che arrivano a 0,09), così il tratto si
    // legge come una striscia unica.
    this.warning.position.set(laneX, 0.095, z);
    this.warning.renderOrder = 3;
    this.warning.visible = false;
    parent.add(this.warning);

    this.edgeMaterial = new THREE.MeshBasicMaterial({
      color: '#fde68a',
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const edgeGeometry = new THREE.PlaneGeometry(0.26, this.length);
    this.edges = [];
    for (const side of [-1, 1]) {
      const edge = new THREE.Mesh(edgeGeometry, this.edgeMaterial);
      edge.rotation.x = -Math.PI / 2;
      edge.position.set(laneX + side * (laneWidth / 2 - 0.13), 0.1, z);
      edge.renderOrder = 4;
      edge.visible = false;
      parent.add(edge);
      this.edges.push(edge);
    }

    this.label = new LabelSprite({
      height: 0.9,
      background: 'rgba(180, 83, 9, 0.95)',
    });
    this.label.setText('CROLLO');
    this.label.position.set(laneX, 3.1, z);
    this.label.visible = false;
    parent.add(this.label);

    /* --------------------------- buco --------------------------------- */
    // Il buco è un piano scuro sopra l'impalcato: copre assi e trattini del
    // tratto, così il ponte sembra davvero aperto.
    this.hole = new THREE.Mesh(
      new THREE.PlaneGeometry(laneWidth - 0.06, this.length),
      new THREE.MeshBasicMaterial({
        color: '#050b14',
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    this.hole.rotation.x = -Math.PI / 2;
    this.hole.position.set(laneX, 0.1, z);
    this.hole.renderOrder = 4;
    this.hole.visible = false;
    parent.add(this.hole);

    /* -------------------------- assi che cadono ------------------------ */
    const theme = CONFIG.graphics.theme;
    const pieceLength = this.length / 3;
    const debrisGeometry = new THREE.BoxGeometry(laneWidth - 0.5, 0.12, pieceLength - 0.1);
    const debrisMaterial = new THREE.MeshStandardMaterial({
      color: theme.plank,
      emissive: theme.plankGlow,
      emissiveIntensity: 0.6,
      roughness: 1,
    });
    this.debris = [];
    for (let i = 0; i < 3; i += 1) {
      const pieceZ = z - this.length / 2 + pieceLength * (i + 0.5);
      const mesh = new THREE.Mesh(debrisGeometry, debrisMaterial);
      mesh.position.set(laneX, 0.02, pieceZ);
      mesh.visible = false;
      parent.add(mesh);
      this.debris.push({
        mesh,
        baseZ: pieceZ,
        delay: i * 0.07,
        tilt: (i - 1) * 0.5,
        drift: (i - 1) * 0.8,
      });
    }
  }

  /* ------------------------------------------------------------------ */
  /* Stati                                                               */
  /* ------------------------------------------------------------------ */

  startWarning(game) {
    this.state = 'warning';
    this.warning.visible = true;
    for (const edge of this.edges) edge.visible = true;
    this.label.visible = true;
    // Avviso sonoro: si sente anche se lo sguardo è altrove.
    game?.audio?.play('collapse');
  }

  collapse() {
    this.state = 'collapsed';
    this.warning.visible = false;
    for (const edge of this.edges) edge.visible = false;
    this.label.visible = false;
    this.hole.visible = true;
    this.fall = 0;
    for (const piece of this.debris) piece.mesh.visible = true;
    this.effects?.ring(this.laneX, this.z, '#f59e0b');
  }

  updateDebris(dt) {
    if (this.fall > FALL_SECONDS + 0.2) return;
    this.fall += dt;
    for (const piece of this.debris) {
      const local = Math.min(1, Math.max(0, (this.fall - piece.delay) / FALL_SECONDS));
      if (local <= 0) {
        piece.mesh.visible = false;
        continue;
      }
      piece.mesh.visible = local < 1;
      piece.mesh.position.set(
        this.laneX + piece.drift * local,
        0.02 - 7 * local * local,
        piece.baseZ - local * 0.4
      );
      piece.mesh.rotation.set(piece.tilt * local, 0, piece.tilt * 0.6 * local);
    }
  }

  update(dt, elapsed, crowd, game) {
    const half = this.length / 2;
    const startZ = this.z - half;
    const endZ = this.z + half;

    if (this.state === 'idle') {
      if (crowd.position.z < startZ - this.warnDistance) return;
      this.startWarning(game);
    }

    if (this.state === 'warning') {
      // Battito dell'avviso: si accende e si spegne finché la folla non arriva.
      const beat = 0.5 + 0.5 * Math.sin(elapsed * 12);
      this.warningMaterial.opacity = 0.18 + 0.16 * beat;
      this.edgeMaterial.opacity = 0.5 + 0.35 * beat;
      if (crowd.position.z < startZ) return;
      this.collapse();
    }

    if (this.state === 'collapsed') {
      this.updateDebris(dt);
      if (
        !this.hit &&
        game &&
        crowd.position.z >= startZ &&
        crowd.position.z <= endZ &&
        Math.abs(crowd.position.x - this.laneX) <= this.laneWidth / 2
      ) {
        this.hit = true;
        const lost = collapseLoss(crowd.count);
        if (lost > 0) {
          game.damageCrowd(lost, { x: this.laneX, z: this.z }, `-${formatCompact(lost)}`, 'crollo');
        }
      }
    }
  }
}
