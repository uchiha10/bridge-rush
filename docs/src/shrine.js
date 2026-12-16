/**
 * shrine.js — Santuario delle reliquie: tre piedistalli affiancati sul ponte.
 *
 * Arrivando si leggono nome ed effetto di ogni reliquia; attraversando la
 * soglia la folla ottiene quella del piedistallo più vicino al suo centro
 * (come i pannelli: una sola scelta, poi il santuario si spegne).
 *
 * Le leggendarie hanno un prezzo ("patto", CONFIG.shrines.pactCost): una
 * frazione della folla pagata subito. Il costo è scritto sul cartello, quindi
 * la scelta tiene conto anche di quanti soldati ci sono.
 */
import * as THREE from '../vendor/three.module.js';
import { CONFIG } from './config.js';
import { RARITIES } from './relics.js';
import { LabelSprite, glowSprite, markShared, mergeColored } from './utils.js';

/** Proporzione dei cartelli del santuario: più larghi della pillola standard. */
const LABEL_ASPECT = 3.4;

/** Pezzi uguali per tutti i piedistalli: geometrie e materiale creati una volta. */
const BASE_GEOMETRY = new THREE.CylinderGeometry(0.66, 0.82, 0.34, 6);
const BEAM_GEOMETRY = new THREE.CylinderGeometry(0.52, 0.52, 2.9, 16, 1, true);
const CRYSTAL_GEOMETRY = new THREE.OctahedronGeometry(0.46, 0);
const RING_GEOMETRY = new THREE.RingGeometry(0.8, 1.0, 30);
const STONE_MATERIAL = new THREE.MeshStandardMaterial({
  color: '#243447',
  roughness: 0.75,
  metalness: 0.2,
});
markShared(BASE_GEOMETRY, BEAM_GEOMETRY, CRYSTAL_GEOMETRY, RING_GEOMETRY);

export class Shrine {
  constructor(parent, { z, width, spread, relics, deferPedestals = false }) {
    this.z = z;
    this.relics = relics;
    this.spread = spread;
    this.active = true;
    this.chosen = -1;
    this.fade = 1;
    this.hold = 0;
    // Da lontano i cartelli sono solo rumore: compaiono entro ~40 unità.
    this.labelFade = 0;
    this.choices = [];
    this.costs = relics.map((relic) =>
      relic.rarity === 'legendary' ? CONFIG.shrines.pactCost : 0
    );
    this.fadeMaterials = [];
    this.labels = [];
    this.glows = [];
    // Basi e fasci si fondono in una mesh sola per santuario (vedi rebuildStatic).
    this.baseParts = [];
    this.beamParts = [];
    this.bases = null;
    this.beams = null;

    this.group = new THREE.Group();
    this.group.position.z = z;
    parent.add(this.group);

    // Fascia dorata a terra: segnala il santuario da lontano.
    const stripeMaterial = new THREE.MeshBasicMaterial({
      color: '#fbbf24',
      transparent: true,
      opacity: 0.3,
      depthWrite: false,
    });
    this.fadeMaterials.push({ material: stripeMaterial, base: 0.3 });

    const stripe = new THREE.Mesh(new THREE.PlaneGeometry(width - 0.8, 0.5), stripeMaterial);
    stripe.rotation.x = -Math.PI / 2;
    stripe.position.y = 0.05;
    this.group.add(stripe);

    // Fasci di luce: una mesh sola per santuario, colore della rarità nei
    // vertici. Visti da fuori, basta la faccia esterna (FrontSide).
    this.beamMaterial = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.13,
      depthWrite: false,
    });
    this.fadeMaterials.push({ material: this.beamMaterial, base: 0.13 });

    if (!deferPedestals) {
      relics.forEach((relic, index) => this.addPedestal(index));
    }
  }

  /**
   * Aggiunge il piedistallo `index` (cristallo, anello e cartelli).
   *
   * È separato dal costruttore perché ogni piedistallo crea i suoi canvas
   * (tre o quattro etichette): il livello lo chiama un passo per frame, così
   * all'inizio del round non ci sono tutti questi canvas in un solo frame.
   */
  addPedestal(index) {
    const x = (index - (this.relics.length - 1) / 2) * this.spread;
    this.choices.push(this.createPedestal(x, this.relics[index], index));
    this.rebuildStatic();
  }

  /** Rifà le mesh unite di basi e fasci con i piedistalli creati finora. */
  rebuildStatic() {
    for (const mesh of [this.bases, this.beams]) {
      if (!mesh) continue;
      this.group.remove(mesh);
      mesh.geometry.dispose();
    }
    this.bases = new THREE.Mesh(mergeColored(this.baseParts), STONE_MATERIAL);
    this.beams = new THREE.Mesh(mergeColored(this.beamParts), this.beamMaterial);
    this.group.add(this.bases, this.beams);
  }

  createPedestal(x, relic, index) {
    const rarity = RARITIES[relic.rarity];

    const group = new THREE.Group();
    group.position.x = x;
    this.group.add(group);

    // Base e fascio vanno nelle mesh unite del santuario: qui si accumulano i
    // pezzi nella posizione del piedistallo.
    this.baseParts.push({ geometry: BASE_GEOMETRY, position: [x, 0.17, 0] });
    this.beamParts.push({ geometry: BEAM_GEOMETRY, color: rarity.color, position: [x, 1.6, 0] });

    const crystalMaterial = new THREE.MeshStandardMaterial({
      color: rarity.color,
      emissive: rarity.glow,
      emissiveIntensity: 0.8,
      roughness: 0.22,
      metalness: 0.35,
      transparent: true,
    });
    this.fadeMaterials.push({ material: crystalMaterial, base: 1 });

    const crystal = new THREE.Mesh(CRYSTAL_GEOMETRY, crystalMaterial);
    crystal.position.y = 1.75;
    crystal.scale.y = 1.35;
    group.add(crystal);

    // Alone attorno al cristallo: rafforza il colore della rarità quando il
    // santuario è vicino, senza aggiungere una luce vera alla scena. Compare
    // insieme ai cartelli, così quelli lontani non lasciano macchie di colore.
    const crystalGlow = glowSprite(rarity.glow, 3.2, 0.3);
    crystalGlow.position.set(0, 1.75, -0.2);
    group.add(crystalGlow);
    this.glows.push(crystalGlow);
    this.fadeMaterials.push({ material: crystalGlow.material, base: 0.3 });

    // Anello piatto visto dall'alto: basta la faccia superiore (FrontSide),
    // così Three lo disegna in una passata sola.
    const ringMaterial = new THREE.MeshBasicMaterial({
      color: rarity.color,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    this.fadeMaterials.push({ material: ringMaterial, base: 0.85 });

    const ring = new THREE.Mesh(RING_GEOMETRY, ringMaterial);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.03;
    group.add(ring);

    // Etichette: rarità, nome, effetto. Sono larghe (3,4:1) perché con la
    // pillola 2:1 il testo lungo si rimpiccioliva troppo su un telefono.
    // Le altezze sono scelte per lasciare ~0,2 unità di spazio fra le pillole.
    const rarityLabel = new LabelSprite({
      height: 0.85,
      aspect: LABEL_ASPECT,
      background: rarity.background,
    });
    rarityLabel.setText(rarity.label.toUpperCase());
    rarityLabel.position.set(x, 5.32, -0.1);
    this.group.add(rarityLabel);

    const nameLabel = new LabelSprite({
      height: 1.05,
      aspect: LABEL_ASPECT,
      background: 'rgba(15, 23, 42, 0.9)',
    });
    nameLabel.setText(relic.short);
    nameLabel.position.set(x, 4.24, -0.1);
    this.group.add(nameLabel);

    const effectLabel = new LabelSprite({
      height: 1.2,
      aspect: LABEL_ASPECT,
      background: 'rgba(15, 23, 42, 0.72)',
    });
    effectLabel.setText(relic.shortEffect);
    effectLabel.position.set(x, 2.95, -0.1);
    this.group.add(effectLabel);

    this.labels.push(rarityLabel, nameLabel, effectLabel);

    // Prezzo del patto: solo le leggendarie lo hanno, e si legge prima di
    // attraversare il cancello (sotto l'effetto, dove non copre il nome).
    const cost = this.costs[index];
    if (cost > 0) {
      const costLabel = new LabelSprite({
        height: 0.8,
        aspect: LABEL_ASPECT,
        background: 'rgba(180, 83, 9, 0.96)',
      });
      costLabel.setText(`PATTO −${Math.round(cost * 100)}% FOLLA`);
      costLabel.position.set(x, 2.0, -0.1);
      this.group.add(costLabel);
      this.labels.push(costLabel);
    }

    return { relic, x, index, crystal, crystalMaterial, ring, phase: index * 1.7 };
  }

  /**
   * Consuma il santuario: restituisce la reliquia del piedistallo più vicino
   * alla X della folla, illumina il prescelto e avvia la dissolvenza.
   */
  consume(crowdX) {
    // Piedistalli non ancora costruiti (costruzione diluita sui frame): il
    // santuario resta da scegliere, come se la folla non fosse ancora arrivata.
    if (!this.active || this.choices.length === 0) return null;

    this.active = false;
    this.hold = 0.45;

    let best = 0;
    let bestDistance = Infinity;

    this.choices.forEach((choice, index) => {
      const distance = Math.abs(crowdX - choice.x);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = index;
      }
    });

    this.chosen = best;

    for (const choice of this.choices) {
      const picked = choice.index === best;
      choice.crystalMaterial.emissiveIntensity = picked ? 2.6 : 0.2;
      choice.crystal.scale.setScalar(picked ? 1.55 : 1);
      choice.crystal.scale.y = picked ? 2.0 : 1.35;
    }

    // Reliquia e prezzo insieme: chi chiama applica l'una e paga l'altro nello
    // stesso istante (il costo non deve restare appeso se la scelta è annullata).
    return { relic: this.choices[best].relic, cost: this.costs[best] };
  }

  update(dt, elapsed, crowdZ = 0) {
    for (const choice of this.choices) {
      const picked = this.chosen === choice.index;
      choice.crystal.rotation.y += dt * (picked ? 4 : 1.2);
      choice.crystal.position.y = 1.75 + Math.sin(elapsed * 2 + choice.phase) * 0.11;
      choice.ring.rotation.z = elapsed * (picked ? 3 : 0.9);
    }

    // I cartelli si accendono avvicinandosi, così quelli dei santuari
    // lontani non si accavallano in una macchia illeggibile all'orizzonte.
    const distance = this.z - crowdZ;
    const wanted = distance > 60 ? 0 : distance > 40 ? 1 - (distance - 40) / 20 : 1;
    this.labelFade += (wanted - this.labelFade) * Math.min(1, dt * 8);

    // Breve pausa per godersi la reliquia, poi il santuario svanisce.
    if (!this.active) {
      this.hold = Math.max(0, this.hold - dt);
      if (this.hold <= 0) this.fade = Math.max(0, this.fade - dt * 1.7);
    }

    const labelOpacity = this.fade * this.labelFade;
    const labelsVisible = labelOpacity > 0.01;
    for (const label of this.labels) {
      label.material.opacity = labelOpacity;
      label.visible = labelsVisible;
    }
    for (const glow of this.glows) glow.visible = labelsVisible;

    if (this.active) return;

    for (const entry of this.fadeMaterials) {
      entry.material.opacity = entry.base * this.fade;
    }

    if (this.fade <= 0) this.group.visible = false;
  }
}
