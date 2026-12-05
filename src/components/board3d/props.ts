import * as THREE from 'three';
import type { TileCoord } from '../../shared/gameRules';
import type { GameMapTheme, MapTerrainSettings } from '../../shared/types';
import {
  createContactShadowTexture,
  createFoliageClusterTexture,
  createGrassTuftTexture,
} from './textures';

const _mat4 = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _scale = new THREE.Vector3();
const _pos = new THREE.Vector3();
const _col = new THREE.Color();

export type TerrainSampler = (
  x: number,
  z: number,
  theme: GameMapTheme,
  relief: MapTerrainSettings['relief'],
  trackCoords: TileCoord[],
) => number;

/**
 * Attaches a crisp comic-book BackSide ink outline shell to a mesh using a shared outline material.
 * No extra geometry is allocated because it reuses `mesh.geometry`.
 */
export function attachInkOutline(
  mesh: THREE.Mesh,
  thickness = 0.045,
  outlineMat?: THREE.Material,
): THREE.Mesh | null {
  if (!outlineMat) return null;
  const shell = new THREE.Mesh(mesh.geometry, outlineMat);
  shell.scale.setScalar(1 + thickness);
  shell.castShadow = false;
  shell.receiveShadow = false;
  mesh.add(shell);
  return shell;
}

/**
 * Generates stratified stylized cartoon cliff geometry with bold stepped rock ledges.
 */
export function createStratifiedCliffGeometry(
  baseRadius: number,
  height: number,
  seed: number,
): THREE.BufferGeometry {
  const radialSegs = 16;
  const heightSegs = 8;
  const geo = new THREE.CylinderGeometry(
    baseRadius * 0.58,
    baseRadius,
    height,
    radialSegs,
    heightSegs,
    false,
  );
  geo.translate(0, height * 0.5, 0);

  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    const r = Math.hypot(vx, vz);
    if (r < 0.001) continue;

    const ang = Math.atan2(vz, vx);
    const yNorm = Math.max(0, Math.min(1, vy / height));

    const macroLobes =
      Math.cos(ang * 2.0 + seed) * 0.22 +
      Math.sin(ang * 3.0 - seed * 1.3) * 0.15;
    const strataStep = Math.sin(yNorm * Math.PI * 4.0 + seed) * 0.08;
    const crevice = Math.sin(ang * 5.0 + seed * 1.4 + yNorm * 2.0) * 0.06;
    const mesaShoulder = yNorm > 0.78 ? 0.88 - (yNorm - 0.78) * 0.45 : 1.04;
    const factor = Math.max(0.48, (1.0 + macroLobes + strataStep + crevice) * mesaShoulder);

    pos.setXYZ(i, vx * factor, vy, vz * factor);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates stylized chunky storybook boulders seated cleanly into terrain.
 */
export function createWeatheredBoulderGeometry(
  radius: number,
  seed: number,
  verticalStretch = 0.78,
): THREE.BufferGeometry {
  const geo = new THREE.DodecahedronGeometry(radius, 1);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    const d =
      0.88 +
      0.14 * Math.sin(vx * 2.1 + seed) +
      0.11 * Math.cos(vy * 2.6 - seed * 1.2) +
      0.08 * Math.sin((vz - vx) * 3.1 + seed);
    const flatBase = vy < -radius * 0.35 ? 0.5 : 1.0;
    pos.setXYZ(i, vx * d, vy * d * verticalStretch * flatBase, vz * d);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a lush sculpted storybook foliage crown (clustered multi-lobe billowing silhouette)
 * rather than flat intersecting cards or stiff spheres.
 */
function createStorybookCanopyGeometry(radius: number): THREE.BufferGeometry {
  const lobes: Array<[number, number, number, number, number, number]> = [
    [0, 0.15 * radius, 0, 1.08, 0.84, 1.08],
    [-0.58 * radius, -0.08 * radius, 0.34 * radius, 0.76, 0.66, 0.74],
    [0.56 * radius, -0.04 * radius, -0.32 * radius, 0.74, 0.66, 0.76],
    [0.14 * radius, -0.06 * radius, 0.56 * radius, 0.72, 0.62, 0.72],
    [-0.18 * radius, 0.52 * radius, -0.14 * radius, 0.68, 0.6, 0.68],
  ];

  const geos = lobes.map(([lx, ly, lz, sx, sy, sz], idx) => {
    const g = new THREE.IcosahedronGeometry(radius * 0.85, 1);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const vx = p.getX(i);
      const vy = p.getY(i);
      const vz = p.getZ(i);
      const puff = 1 + 0.1 * Math.sin(vx * 2.6 + idx) + 0.08 * Math.cos(vz * 2.4 - idx);
      p.setXYZ(i, vx * sx * puff + lx, vy * sy * puff + ly, vz * sz * puff + lz);
    }
    g.computeVertexNormals();
    return g;
  });

  return mergeSimpleGeometries(geos);
}

function mergeSimpleGeometries(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const totalVerts = geos.reduce((s, g) => s + g.attributes.position.count, 0);
  const posArr = new Float32Array(totalVerts * 3);
  const normArr = new Float32Array(totalVerts * 3);
  const uvArr = new Float32Array(totalVerts * 2);
  const idxArr: number[] = [];

  let vOffset = 0;
  for (const g of geos) {
    const pAttr = g.attributes.position;
    const nAttr = g.attributes.normal;
    const uAttr = g.attributes.uv;
    for (let i = 0; i < pAttr.count; i++) {
      posArr[(vOffset + i) * 3] = pAttr.getX(i);
      posArr[(vOffset + i) * 3 + 1] = pAttr.getY(i);
      posArr[(vOffset + i) * 3 + 2] = pAttr.getZ(i);
      normArr[(vOffset + i) * 3] = nAttr.getX(i);
      normArr[(vOffset + i) * 3 + 1] = nAttr.getY(i);
      normArr[(vOffset + i) * 3 + 2] = nAttr.getZ(i);
      uvArr[(vOffset + i) * 2] = uAttr ? uAttr.getX(i) : 0;
      uvArr[(vOffset + i) * 2 + 1] = uAttr ? uAttr.getY(i) : 0;
    }
    const idx = g.getIndex();
    if (idx) {
      for (let i = 0; i < idx.count; i++) {
        idxArr.push(idx.getX(i) + vOffset);
      }
    } else {
      for (let i = 0; i < pAttr.count; i++) {
        idxArr.push(vOffset + i);
      }
    }
    vOffset += pAttr.count;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normArr, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
  merged.setIndex(idxArr);
  return merged;
}

/**
 * Broad arching stylized banana/monstera leaf fan for tropical & jungle environments.
 */
export function buildTropicalLeafFan(
  leafMat: THREE.Material,
  scale: number,
  disposables: Array<{ dispose: () => void }>,
): THREE.Group {
  const g = new THREE.Group();
  const bladeGeo = new THREE.PlaneGeometry(0.95, 2.2, 2, 5);
  bladeGeo.translate(0, 1.1, 0);
  const pos = bladeGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const t = Math.max(0, Math.min(1, y / 2.2));
    const arch = t * 1.15 - t * t * 1.45;
    pos.setXYZ(i, x * (0.65 + Math.sin(t * Math.PI) * 0.55), y * 0.72 + arch * 0.35, t * 0.88 - Math.abs(x) * 0.14);
  }
  bladeGeo.computeVertexNormals();
  disposables.push(bladeGeo);

  for (let i = 0; i < 6; i++) {
    const leaf = new THREE.Mesh(bladeGeo, leafMat);
    leaf.rotation.y = (i / 6) * Math.PI * 2 + (i % 2) * 0.18;
    leaf.rotation.x = 0.25 + (i % 3) * 0.14;
    g.add(leaf);
  }
  g.scale.setScalar(scale);
  return g;
}

/**
 * Hanging stylized cartoon jungle vines with leaf clusters for cliff outcrops.
 */
export function buildHangingVineCluster(
  vineMat: THREE.Material,
  leafMat: THREE.Material,
  length: number,
  disposables: Array<{ dispose: () => void }>,
): THREE.Group {
  const g = new THREE.Group();
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0.18, -length * 0.35, 0.08),
    new THREE.Vector3(-0.14, -length * 0.7, 0.04),
    new THREE.Vector3(0.08, -length, -0.05),
  ]);
  const ropeGeo = new THREE.TubeGeometry(curve, 10, 0.055, 6, false);
  const budGeo = new THREE.PlaneGeometry(0.45, 0.55);
  g.add(new THREE.Mesh(ropeGeo, vineMat));

  for (let b = 0; b < 4; b++) {
    const pt = curve.getPointAt(0.2 + b * 0.22);
    const leaf = new THREE.Mesh(budGeo, leafMat);
    leaf.position.copy(pt);
    leaf.rotation.y = b * 1.4;
    leaf.rotation.z = b % 2 === 0 ? 0.5 : -0.5;
    g.add(leaf);
  }
  disposables.push(ropeGeo, budGeo);
  return g;
}

/**
 * Adds a lush cel-shaded storybook grove of sculpted trees, painted grass tufts, chunky boulders,
 * and soft contact shadows matching the 2D stylized cartoon art visual language.
 */
export function addBotanicalGroveAndProps(
  boardGroup: THREE.Group,
  theme: GameMapTheme,
  relief: MapTerrainSettings['relief'],
  trackCoords: TileCoord[],
  terrainAt: TerrainSampler,
  barkMat: THREE.Material,
  rockMat: THREE.Material,
  treeCount: number,
  leafPalette: { mid: string; highlight: string; shadow: string; flower: string | null },
  maxAniso: number,
  isSoftwareGl: boolean,
  disposables: Array<{ dispose: () => void }>,
  options?: {
    minRadius?: number;
    maxRadius?: number;
    grassCount?: number;
    skipRocks?: boolean;
    toonGradMap?: THREE.DataTexture;
    outlineMat?: THREE.Material;
  },
): void {
  const minRadius = options?.minRadius ?? 13.5;
  const maxRadius = options?.maxRadius ?? 28.5;
  const grassCount = options?.grassCount ?? Math.round(treeCount * 2.2);

  // Chunky cartoon trunk + forked limbs
  const trunkMain = new THREE.CylinderGeometry(0.18, 0.38, 2.2, 8);
  trunkMain.translate(0, 1.1, 0);
  const limbL = new THREE.CylinderGeometry(0.1, 0.17, 1.35, 6);
  limbL.rotateZ(0.55);
  limbL.translate(-0.46, 2.1, 0.1);
  const limbR = new THREE.CylinderGeometry(0.1, 0.16, 1.28, 6);
  limbR.rotateZ(-0.52);
  limbR.rotateY(0.9);
  limbR.translate(0.4, 2.0, -0.2);

  const treeSkeletonGeo = mergeSimpleGeometries([trunkMain, limbL, limbR]);

  const leafTex = createFoliageClusterTexture(
    leafPalette.mid,
    leafPalette.highlight,
    leafPalette.shadow,
    maxAniso,
  );
  const celLeafMat = new THREE.MeshToonMaterial({
    color: new THREE.Color(leafPalette.mid),
    gradientMap: options?.toonGradMap ?? null,
  });
  const fringeLeafMat = new THREE.MeshToonMaterial({
    map: leafTex,
    alphaTest: 0.36,
    side: THREE.DoubleSide,
    color: 0xffffff,
    gradientMap: options?.toonGradMap ?? null,
  });

  const crownGeo = createStorybookCanopyGeometry(1.52);
  const fringePlane = new THREE.PlaneGeometry(3.2, 2.5);
  const shadowTex = createContactShadowTexture();
  const shadowGeo = new THREE.PlaneGeometry(3.5, 3.5);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    opacity: 0.4,
    depthWrite: false,
  });

  const trunks = new THREE.InstancedMesh(treeSkeletonGeo, barkMat, treeCount);
  const crownLow = new THREE.InstancedMesh(crownGeo, celLeafMat, treeCount);
  const crownHigh = new THREE.InstancedMesh(crownGeo, celLeafMat, treeCount);
  const crownFringes = new THREE.InstancedMesh(fringePlane, fringeLeafMat, treeCount);
  const treeShadows = new THREE.InstancedMesh(shadowGeo, shadowMat, treeCount);

  trunks.castShadow = !isSoftwareGl;
  crownLow.castShadow = !isSoftwareGl;
  crownHigh.castShadow = !isSoftwareGl;

  for (let i = 0; i < treeCount; i++) {
    const ang = (i / treeCount) * Math.PI * 2 + (i % 3) * 0.17;
    let dist = minRadius + ((i * 3.7) % Math.max(4, maxRadius - minRadius));
    let tx = Math.cos(ang) * dist;
    let tz = Math.sin(ang) * dist;

    const tooCloseToTrack = trackCoords.some(
      (tc) => (tc.x - tx) * (tc.x - tx) + (tc.z - tz) * (tc.z - tz) < 11.5,
    );
    const inFrontSightline = tz > 9.5 && tx > -7 && tx < 13.5;
    if (tooCloseToTrack || inFrontSightline) {
      dist += 7.5;
      tx = Math.cos(ang) * dist;
      tz = Math.sin(ang) * dist;
    }

    const ty = terrainAt(tx, tz, theme, relief, trackCoords);
    const sc = 0.88 + ((i * 7) % 6) * 0.12;

    _euler.set(((i % 3) - 1) * 0.04, i * 1.37, ((i % 5) - 2) * 0.04);
    _quat.setFromEuler(_euler);
    _scale.set(sc, sc * (0.95 + (i % 2) * 0.16), sc);
    _pos.set(tx, ty - 0.12, tz);
    _mat4.compose(_pos, _quat, _scale);
    trunks.setMatrixAt(i, _mat4);

    _euler.set(0.05, i * 2.1, -0.05);
    _quat.setFromEuler(_euler);
    _pos.set(tx - 0.18 * sc, ty + 2.45 * sc, tz + 0.1 * sc);
    _scale.set(sc * 1.15, sc * 0.98, sc * 1.15);
    _mat4.compose(_pos, _quat, _scale);
    crownLow.setMatrixAt(i, _mat4);

    _euler.set(-0.06, i * 1.4 + 0.8, 0.06);
    _quat.setFromEuler(_euler);
    _pos.set(tx + 0.28 * sc, ty + 3.25 * sc, tz - 0.15 * sc);
    _scale.set(sc * 0.88, sc * 0.84, sc * 0.88);
    _mat4.compose(_pos, _quat, _scale);
    crownHigh.setMatrixAt(i, _mat4);

    // Painterly leaf-edge fringe billboard angled toward camera vista for illustrated contour feel
    _euler.set(0, i * 0.7, 0);
    _quat.setFromEuler(_euler);
    _pos.set(tx, ty + 2.85 * sc, tz);
    _scale.set(sc * 1.05, sc * 1.05, sc * 1.05);
    _mat4.compose(_pos, _quat, _scale);
    crownFringes.setMatrixAt(i, _mat4);

    _col.setHex(0xffffff);
    _col.offsetHSL(((i % 5) - 2) * 0.015, 0.04, -0.04 + ((i % 3) * 0.04));
    crownLow.setColorAt(i, _col);
    _col.setHex(0xffffff);
    _col.offsetHSL(((i % 4) - 1) * 0.012, 0.05, 0.08);
    crownHigh.setColorAt(i, _col);

    _euler.set(0, 0, 0);
    _quat.setFromEuler(_euler);
    _pos.set(tx, ty + 0.04, tz);
    _scale.set(sc * 1.2, 1, sc * 1.2);
    _mat4.compose(_pos, _quat, _scale);
    treeShadows.setMatrixAt(i, _mat4);
  }

  trunks.computeBoundingSphere();
  crownLow.computeBoundingSphere();
  crownHigh.computeBoundingSphere();
  crownFringes.computeBoundingSphere();
  treeShadows.computeBoundingSphere();
  boardGroup.add(treeShadows, trunks, crownLow, crownHigh, crownFringes);

  disposables.push(
    treeSkeletonGeo,
    leafTex,
    celLeafMat,
    fringeLeafMat,
    crownGeo,
    fringePlane,
    shadowTex,
    shadowGeo,
    shadowMat,
  );

  if (grassCount > 0) {
    const tuftTex = createGrassTuftTexture(
      leafPalette.shadow,
      leafPalette.highlight,
      leafPalette.flower,
      maxAniso,
    );
    const tuftMat = new THREE.MeshToonMaterial({
      map: tuftTex,
      alphaTest: 0.36,
      side: THREE.DoubleSide,
      color: 0xffffff,
      gradientMap: options?.toonGradMap ?? null,
    });
    const p1 = new THREE.PlaneGeometry(1.1, 0.82);
    p1.translate(0, 0.38, 0);
    const p2 = p1.clone();
    p2.rotateY(Math.PI / 2);
    const tuftGeo = mergeSimpleGeometries([p1, p2]);

    const tufts = new THREE.InstancedMesh(tuftGeo, tuftMat, grassCount);
    for (let i = 0; i < grassCount; i++) {
      const ang = (i * 2.39996) % (Math.PI * 2);
      const dist = i % 4 === 0 ? 1.2 + ((i * 0.7) % 4.2) : 4.5 + ((i * 1.93) % 19.5);
      let gx = Math.cos(ang) * dist;
      let gz = Math.sin(ang) * dist;
      const onTile = trackCoords.some(
        (tc) => (tc.x - gx) * (tc.x - gx) + (tc.z - gz) * (tc.z - gz) < 4.5,
      );
      if (onTile) {
        gx += Math.cos(ang) * 2.8;
        gz += Math.sin(ang) * 2.8;
      }
      const gy = terrainAt(gx, gz, theme, relief, trackCoords);
      const sc = 0.82 + (i % 5) * 0.16;
      _euler.set(0, i * 0.85, 0);
      _quat.setFromEuler(_euler);
      _scale.set(sc, sc, sc);
      _pos.set(gx, gy - 0.04, gz);
      _mat4.compose(_pos, _quat, _scale);
      tufts.setMatrixAt(i, _mat4);
    }
    tufts.computeBoundingSphere();
    boardGroup.add(tufts);
    disposables.push(tuftTex, tuftMat, tuftGeo);
  }

  if (!options?.skipRocks) {
    const rockCount = Math.max(8, Math.round(treeCount * 0.42));
    for (let r = 0; r < rockCount; r++) {
      const ang = (r / rockCount) * Math.PI * 2 + 0.35;
      const dist = 12.2 + (r % 4) * 2.8;
      let rx = Math.cos(ang) * dist;
      let rz = Math.sin(ang) * dist;
      const tooClose = trackCoords.some(
        (tc) => (tc.x - rx) * (tc.x - rx) + (tc.z - rz) * (tc.z - rz) < 6.8,
      );
      if (tooClose) {
        rx *= 1.25;
        rz *= 1.25;
      }
      const ry = terrainAt(rx, rz, theme, relief, trackCoords);
      const rad = 0.68 + (r % 3) * 0.32;
      const rGeo = createWeatheredBoulderGeometry(rad, r * 2.1, 0.72);
      const rMesh = new THREE.Mesh(rGeo, rockMat);
      rMesh.position.set(rx, ry - 0.08, rz);
      rMesh.rotation.y = r * 1.1;
      rMesh.receiveShadow = true;
      rMesh.castShadow = !isSoftwareGl;
      attachInkOutline(rMesh, 0.04, options?.outlineMat);
      boardGroup.add(rMesh);
      disposables.push(rGeo);
    }
  }
}

export function buildMasonryArchBridge(
  stoneMat: THREE.Material,
  deckMat: THREE.Material,
  isSoftwareGl: boolean,
  disposables: Array<{ dispose: () => void }>,
  outlineMat?: THREE.Material,
): THREE.Group {
  const g = new THREE.Group();

  const archShape = new THREE.Shape();
  archShape.moveTo(-4.8, 0);
  archShape.lineTo(-4.8, 1.55);
  archShape.quadraticCurveTo(0, 2.35, 4.8, 1.55);
  archShape.lineTo(4.8, 0);
  archShape.lineTo(2.7, 0);
  archShape.absarc(0, 0, 2.7, 0, Math.PI, false);
  archShape.lineTo(-4.8, 0);

  const spanGeo = new THREE.ExtrudeGeometry(archShape, {
    depth: 2.3,
    bevelEnabled: true,
    bevelThickness: 0.07,
    bevelSize: 0.06,
    bevelSegments: 2,
  });
  spanGeo.translate(0, 0, -1.15);
  const span = new THREE.Mesh(spanGeo, stoneMat);
  span.castShadow = !isSoftwareGl;
  span.receiveShadow = true;
  attachInkOutline(span, 0.028, outlineMat);

  const parapetGeo = new THREE.BoxGeometry(9.4, 0.42, 0.24);
  const pF = new THREE.Mesh(parapetGeo, stoneMat);
  pF.position.set(0, 1.98, 1.04);
  const pB = new THREE.Mesh(parapetGeo, stoneMat);
  pB.position.set(0, 1.98, -1.04);

  const deckGeo = new THREE.BoxGeometry(9.3, 0.14, 1.9);
  const deck = new THREE.Mesh(deckGeo, deckMat);
  deck.position.set(0, 1.84, 0);

  const postGeo = new THREE.BoxGeometry(0.42, 0.72, 0.42);
  const postPositions: Array<[number, number]> = [
    [-4.55, 1.04],
    [4.55, 1.04],
    [-4.55, -1.04],
    [4.55, -1.04],
  ];
  for (const [px, pz] of postPositions) {
    const post = new THREE.Mesh(postGeo, stoneMat);
    post.position.set(px, 1.85, pz);
    attachInkOutline(post, 0.045, outlineMat);
    g.add(post);
  }

  g.add(span, deck, pF, pB);
  disposables.push(spanGeo, parapetGeo, deckGeo, postGeo);
  return g;
}

export function buildSandstoneCitadel(
  cliffMat: THREE.Material,
  masonryMat: THREE.Material,
  domeMat: THREE.Material,
  goldMat: THREE.Material,
  woodMat: THREE.Material,
  windowMat: THREE.Material,
  isSoftwareGl: boolean,
  disposables: Array<{ dispose: () => void }>,
  outlineMat?: THREE.Material,
): THREE.Group {
  const g = new THREE.Group();

  const mesaBase = new THREE.Mesh(createStratifiedCliffGeometry(6.8, 3.2, 5.2), cliffMat);
  mesaBase.receiveShadow = true;
  attachInkOutline(mesaBase, 0.025, outlineMat);
  g.add(mesaBase);
  disposables.push(mesaBase.geometry);

  const wallGeo = new THREE.BoxGeometry(8.2, 3.2, 6.2);
  const wall = new THREE.Mesh(wallGeo, masonryMat);
  wall.position.set(0, 4.4, 0);
  wall.castShadow = !isSoftwareGl;
  wall.receiveShadow = true;
  attachInkOutline(wall, 0.024, outlineMat);
  g.add(wall);
  disposables.push(wallGeo);

  const merlonGeo = new THREE.BoxGeometry(0.68, 0.55, 0.46);
  for (let m = -3; m <= 3; m++) {
    const merlon = new THREE.Mesh(merlonGeo, masonryMat);
    merlon.position.set(m * 1.15, 6.25, 2.95);
    g.add(merlon);
  }
  disposables.push(merlonGeo);

  const archFrameGeo = new THREE.BoxGeometry(2.1, 2.3, 0.4);
  const archFrame = new THREE.Mesh(archFrameGeo, woodMat);
  archFrame.position.set(0, 4.05, 3.02);
  g.add(archFrame);
  disposables.push(archFrameGeo);

  const keepGeo = new THREE.CylinderGeometry(2.45, 2.85, 4.6, 8);
  const keep = new THREE.Mesh(keepGeo, masonryMat);
  keep.position.set(0, 8.1, -0.4);
  keep.castShadow = !isSoftwareGl;
  attachInkOutline(keep, 0.028, outlineMat);
  const domeGeo = new THREE.SphereGeometry(2.1, 18, 12, 0, Math.PI * 2, 0, Math.PI / 2);
  const dome = new THREE.Mesh(domeGeo, domeMat);
  dome.position.set(0, 10.35, -0.4);
  attachInkOutline(dome, 0.032, outlineMat);
  const spireGeo = new THREE.ConeGeometry(0.24, 1.35, 8);
  const spire = new THREE.Mesh(spireGeo, goldMat);
  spire.position.set(0, 12.95, -0.4);
  g.add(keep, dome, spire);
  disposables.push(keepGeo, domeGeo, spireGeo);

  const towerGeo = new THREE.CylinderGeometry(1.05, 1.25, 5.2, 10);
  const tDomeGeo = new THREE.SphereGeometry(1.12, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2);
  const winGeo = new THREE.BoxGeometry(0.45, 0.85, 0.16);
  const tSpireGeo = new THREE.ConeGeometry(0.14, 0.78, 8);

  const towerSpots: Array<[number, number, number]> = [
    [-3.6, 5.9, 2.3],
    [3.6, 5.9, 2.3],
    [3.2, 6.4, -2.4],
  ];
  for (const [tx, ty, tz] of towerSpots) {
    const t = new THREE.Mesh(towerGeo, masonryMat);
    t.position.set(tx, ty, tz);
    t.castShadow = !isSoftwareGl;
    attachInkOutline(t, 0.035, outlineMat);
    const d = new THREE.Mesh(tDomeGeo, domeMat);
    d.position.set(tx, ty + 2.55, tz);
    attachInkOutline(d, 0.04, outlineMat);
    const sp = new THREE.Mesh(tSpireGeo, goldMat);
    sp.position.set(tx, ty + 3.9, tz);
    const w = new THREE.Mesh(winGeo, windowMat);
    w.position.set(tx, ty + 0.9, tz + 1.06);
    g.add(t, d, sp, w);
  }
  disposables.push(towerGeo, tDomeGeo, winGeo, tSpireGeo);
  return g;
}

export function buildSandstoneVillageHouse(
  masonryMat: THREE.Material,
  roofMat: THREE.Material,
  woodMat: THREE.Material,
  windowMat: THREE.Material,
  isSoftwareGl: boolean,
  disposables: Array<{ dispose: () => void }>,
  scale = 1,
  outlineMat?: THREE.Material,
): THREE.Group {
  const g = new THREE.Group();
  const plinthGeo = new THREE.BoxGeometry(3.4, 0.45, 2.8);
  const bodyGeo = new THREE.BoxGeometry(3.0, 1.9, 2.4);
  const roofGeo = new THREE.ConeGeometry(2.45, 1.15, 4);
  const doorGeo = new THREE.BoxGeometry(0.65, 1.15, 0.14);
  const winGeo = new THREE.BoxGeometry(0.55, 0.55, 0.14);
  const beamGeo = new THREE.BoxGeometry(3.25, 0.16, 2.65);

  const plinth = new THREE.Mesh(plinthGeo, masonryMat);
  plinth.position.y = 0.22;
  const body = new THREE.Mesh(bodyGeo, masonryMat);
  body.position.y = 1.38;
  body.castShadow = !isSoftwareGl;
  attachInkOutline(body, 0.032, outlineMat);
  const beam = new THREE.Mesh(beamGeo, woodMat);
  beam.position.y = 2.36;
  const roof = new THREE.Mesh(roofGeo, roofMat);
  roof.position.y = 2.98;
  roof.rotation.y = Math.PI / 4;
  attachInkOutline(roof, 0.035, outlineMat);
  const door = new THREE.Mesh(doorGeo, woodMat);
  door.position.set(-0.55, 1.0, 1.21);
  const win = new THREE.Mesh(winGeo, windowMat);
  win.position.set(0.65, 1.45, 1.21);

  g.add(plinth, body, beam, roof, door, win);
  g.scale.setScalar(scale);
  disposables.push(plinthGeo, bodyGeo, roofGeo, doorGeo, winGeo, beamGeo);
  return g;
}

export function buildTimberCottage(
  barkMat: THREE.Material,
  roofMat: THREE.Material,
  stoneMat: THREE.Material,
  windowMat: THREE.Material,
  isSoftwareGl: boolean,
  disposables: Array<{ dispose: () => void }>,
  outlineMat?: THREE.Material,
): THREE.Group {
  const cottage = new THREE.Group();
  const foundation = new THREE.Mesh(createWeatheredBoulderGeometry(3.3, 2.2, 0.32), stoneMat);
  foundation.position.y = 0.18;
  const wallsGeo = new THREE.BoxGeometry(4.6, 2.75, 3.8);
  const walls = new THREE.Mesh(wallsGeo, barkMat);
  walls.position.y = 1.65;
  walls.castShadow = !isSoftwareGl;
  attachInkOutline(walls, 0.028, outlineMat);

  const roofLGeo = new THREE.BoxGeometry(5.35, 0.24, 2.95);
  const roofL = new THREE.Mesh(roofLGeo, roofMat);
  roofL.position.set(0, 3.55, -1.12);
  roofL.rotation.x = Math.PI / 5.0;
  attachInkOutline(roofL, 0.025, outlineMat);
  const roofR = new THREE.Mesh(roofLGeo, roofMat);
  roofR.position.set(0, 3.55, 1.12);
  roofR.rotation.x = -Math.PI / 5.0;
  attachInkOutline(roofR, 0.025, outlineMat);

  const chimneyGeo = new THREE.BoxGeometry(0.74, 2.4, 0.74);
  const chimney = new THREE.Mesh(chimneyGeo, stoneMat);
  chimney.position.set(1.45, 3.8, -0.82);
  attachInkOutline(chimney, 0.04, outlineMat);

  const smokeMat = new THREE.MeshBasicMaterial({
    color: 0xe2e8f0,
    transparent: true,
    opacity: 0.48,
    depthWrite: false,
  });
  const smokeGeo = new THREE.SphereGeometry(0.32, 8, 6);
  for (let s = 0; s < 3; s++) {
    const puff = new THREE.Mesh(smokeGeo, smokeMat);
    puff.position.set(1.45 + s * 0.25, 5.25 + s * 0.55, -0.82);
    puff.scale.setScalar(0.85 + s * 0.38);
    cottage.add(puff);
  }

  const porchGeo = new THREE.BoxGeometry(1.9, 0.14, 1.25);
  const porch = new THREE.Mesh(porchGeo, roofMat);
  porch.position.set(0, 2.25, 2.35);
  porch.rotation.x = 0.28;

  const winGeo = new THREE.BoxGeometry(0.86, 0.96, 0.16);
  const win1 = new THREE.Mesh(winGeo, windowMat);
  win1.position.set(-1.25, 1.72, 1.91);
  const win2 = new THREE.Mesh(winGeo, windowMat);
  win2.position.set(1.25, 1.72, 1.91);
  const roundWinGeo = new THREE.CylinderGeometry(0.28, 0.28, 0.16, 12);
  roundWinGeo.rotateX(Math.PI / 2);
  const gableWin = new THREE.Mesh(roundWinGeo, windowMat);
  gableWin.position.set(0, 3.2, 1.92);

  const porchLampGeo = new THREE.SphereGeometry(0.19, 10, 8);
  const porchLamp = new THREE.Mesh(porchLampGeo, windowMat);
  porchLamp.position.set(0.55, 2.0, 2.28);

  cottage.add(foundation, walls, roofL, roofR, chimney, porch, win1, win2, gableWin, porchLamp);
  disposables.push(
    foundation.geometry,
    wallsGeo,
    roofLGeo,
    chimneyGeo,
    smokeMat,
    smokeGeo,
    porchGeo,
    winGeo,
    roundWinGeo,
    porchLampGeo,
  );
  return cottage;
}

export function buildLanternVillageHouse(
  stoneMat: THREE.Material,
  plasterMat: THREE.Material,
  barkMat: THREE.Material,
  roofMat: THREE.Material,
  windowMat: THREE.Material,
  isSoftwareGl: boolean,
  disposables: Array<{ dispose: () => void }>,
  outlineMat?: THREE.Material,
): THREE.Group {
  const house = new THREE.Group();
  const plinthGeo = new THREE.BoxGeometry(6.0, 0.72, 4.8);
  const bodyGeo = new THREE.BoxGeometry(5.3, 2.4, 4.1);
  const eaveGeo = new THREE.BoxGeometry(6.2, 0.16, 4.95);
  const roofGeo = new THREE.ConeGeometry(4.45, 1.9, 4);
  const doorGeo = new THREE.BoxGeometry(1.4, 1.75, 0.14);
  const shojiGeo = new THREE.BoxGeometry(1.1, 1.15, 0.14);

  const plinth = new THREE.Mesh(plinthGeo, stoneMat);
  plinth.position.y = 0.36;
  const body = new THREE.Mesh(bodyGeo, plasterMat);
  body.position.y = 1.92;
  body.castShadow = !isSoftwareGl;
  attachInkOutline(body, 0.028, outlineMat);
  const eave = new THREE.Mesh(eaveGeo, barkMat);
  eave.position.y = 3.12;
  const roof = new THREE.Mesh(roofGeo, roofMat);
  roof.position.y = 4.12;
  roof.rotation.y = Math.PI / 4;
  attachInkOutline(roof, 0.032, outlineMat);
  const door = new THREE.Mesh(doorGeo, barkMat);
  door.position.set(-0.9, 1.6, 2.06);
  const shoji = new THREE.Mesh(shojiGeo, windowMat);
  shoji.position.set(1.1, 1.85, 2.06);

  house.add(plinth, body, eave, roof, door, shoji);
  disposables.push(plinthGeo, bodyGeo, eaveGeo, roofGeo, doorGeo, shojiGeo);
  return house;
}

export function buildStoneLantern(
  stoneMat: THREE.Material,
  glowMat: THREE.Material,
  disposables: Array<{ dispose: () => void }>,
  outlineMat?: THREE.Material,
): THREE.Group {
  const g = new THREE.Group();
  const baseGeo = new THREE.CylinderGeometry(0.24, 0.32, 0.25, 6);
  const postGeo = new THREE.CylinderGeometry(0.11, 0.14, 0.9, 8);
  const boxGeo = new THREE.BoxGeometry(0.32, 0.32, 0.32);
  const capGeo = new THREE.ConeGeometry(0.36, 0.28, 6);

  const b = new THREE.Mesh(baseGeo, stoneMat);
  b.position.y = 0.12;
  const p = new THREE.Mesh(postGeo, stoneMat);
  p.position.y = 0.65;
  const f = new THREE.Mesh(boxGeo, glowMat);
  f.position.y = 1.24;
  const c = new THREE.Mesh(capGeo, stoneMat);
  c.position.y = 1.54;
  attachInkOutline(c, 0.06, outlineMat);

  g.add(b, p, f, c);
  disposables.push(baseGeo, postGeo, boxGeo, capGeo);
  return g;
}

export function buildFantasyKeep(
  stoneMat: THREE.Material,
  spireMat: THREE.Material,
  goldMat: THREE.Material,
  windowMat: THREE.Material,
  isSoftwareGl: boolean,
  disposables: Array<{ dispose: () => void }>,
  outlineMat?: THREE.Material,
): THREE.Group {
  const keep = new THREE.Group();
  const mound = new THREE.Mesh(createStratifiedCliffGeometry(5.2, 2.4, 4.1), stoneMat);
  attachInkOutline(mound, 0.025, outlineMat);
  const wallGeo = new THREE.BoxGeometry(6.6, 2.8, 5.2);
  const wall = new THREE.Mesh(wallGeo, stoneMat);
  wall.position.y = 3.4;
  wall.castShadow = !isSoftwareGl;
  attachInkOutline(wall, 0.025, outlineMat);

  const baseTowerGeo = new THREE.CylinderGeometry(2.1, 2.4, 4.8, 12);
  const baseTower = new THREE.Mesh(baseTowerGeo, stoneMat);
  baseTower.position.set(0, 6.2, -0.4);
  attachInkOutline(baseTower, 0.03, outlineMat);
  const mainRoofGeo = new THREE.ConeGeometry(2.55, 2.8, 12);
  const mainRoof = new THREE.Mesh(mainRoofGeo, spireMat);
  mainRoof.position.set(0, 9.9, -0.4);
  attachInkOutline(mainRoof, 0.035, outlineMat);

  const flagPoleGeo = new THREE.CylinderGeometry(0.05, 0.05, 1.4, 6);
  const flagPole = new THREE.Mesh(flagPoleGeo, goldMat);
  flagPole.position.set(0, 11.7, -0.4);

  const sideTowerGeo = new THREE.CylinderGeometry(1.1, 1.3, 4.2, 10);
  const sideRoofGeo = new THREE.ConeGeometry(1.42, 1.9, 10);
  const winGeo = new THREE.BoxGeometry(0.45, 0.85, 0.16);
  for (const sx of [-2.85, 2.85]) {
    const st = new THREE.Mesh(sideTowerGeo, stoneMat);
    st.position.set(sx, 4.8, 1.4);
    attachInkOutline(st, 0.035, outlineMat);
    const sr = new THREE.Mesh(sideRoofGeo, spireMat);
    sr.position.set(sx, 7.8, 1.4);
    attachInkOutline(sr, 0.04, outlineMat);
    const w = new THREE.Mesh(winGeo, windowMat);
    w.position.set(sx, 5.2, 2.52);
    keep.add(st, sr, w);
  }

  keep.add(mound, wall, baseTower, mainRoof, flagPole);
  disposables.push(
    mound.geometry,
    wallGeo,
    baseTowerGeo,
    mainRoofGeo,
    flagPoleGeo,
    sideTowerGeo,
    sideRoofGeo,
    winGeo,
  );
  return keep;
}
