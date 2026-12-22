/**
 * world.test.js — Il cambio bioma aggiorna scena e sagome laterali.
 *
 * Il test usa il DOM finto (tools/dom-stub.js) e Three.js senza renderer.
 */
import '../tools/dom-stub.js';
import * as THREE from '../docs/vendor/three.module.js';
import { describe, expect, test } from 'bun:test';
import { biomeForLevel } from '../docs/src/biomes.js';
import { createWorld } from '../docs/src/world.js';

const hex = (color) => new THREE.Color(color).getHexString();

describe('Mondo: il cambio bioma aggiorna scena e sagome', () => {
  test('applica palette e nebbia del bioma e mostra un solo gruppo di ostacoli', () => {
    const scene = new THREE.Scene();
    const world = createWorld(scene);
    const base = biomeForLevel(1);

    expect(scene.background.getHexString()).toBe(hex(base.theme.skyTop));
    expect(scene.fog.color.getHexString()).toBe(hex(base.theme.fog));
    expect(scene.fog.near).toBe(base.theme.fogNear);
    expect(scene.fog.far).toBe(base.theme.fogFar);

    const groups = () => {
      const found = [];
      scene.traverse((object) => {
        if (object.userData?.biomeId) found.push(object);
      });
      return found;
    };
    expect(groups().filter((group) => group.visible).map((group) => group.userData.biomeId)).toEqual([
      'porto',
    ]);

    const next = biomeForLevel(6);
    world.setBiome(next);
    expect(scene.background.getHexString()).toBe(hex(next.theme.skyTop));
    expect(scene.fog.color.getHexString()).toBe(hex(next.theme.fog));
    expect(scene.fog.near).toBe(next.theme.fogNear);
    expect(scene.fog.far).toBe(next.theme.fogFar);
    const active = groups().filter((group) => group.visible);
    expect(active.map((group) => group.userData.biomeId)).toEqual([next.id]);
    expect(active[0].children.length).toBeGreaterThan(0);

    // Tornando indietro il gruppo del porto si riusa: niente doppioni.
    world.setBiome(base);
    expect(groups().filter((group) => group.visible).map((group) => group.userData.biomeId)).toEqual([
      'porto',
    ]);
    expect(groups().length).toBe(2);
  });
});
