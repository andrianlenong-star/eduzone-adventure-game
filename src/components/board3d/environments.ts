import * as THREE from 'three';
import { MAP_THEME_INFO } from '../../shared/avatars';
import type { TileCoord } from '../../shared/gameRules';
import type {
  GameMapTheme,
  MapEnvironmentSettings,
  MapLightingSettings,
  MapTerrainSettings,
} from '../../shared/types';
import {
  addBotanicalGroveAndProps,
  attachInkOutline,
  buildFantasyKeep,
  buildHangingVineCluster,
  buildLanternVillageHouse,
  buildMasonryArchBridge,
  buildSandstoneCitadel,
  buildSandstoneVillageHouse,
  buildStoneLantern,
  buildTimberCottage,
  buildTropicalLeafFan,
  createStratifiedCliffGeometry,
  createWeatheredBoulderGeometry,
} from './props';
import {
  createPanoramaFadeAlphaTexture,
  createPbrSurfacePair,
  createSkyGradientTexture,
  createSoftGlowTexture,
  createSunbeamTexture,
  createTropicalFrondClusterTexture,
  createWaterfallFoamTexture,
  loadEnvironmentImageTexture,
  type PbrSurfaceKind,
} from './textures';

export interface AnimatedEnvironmentRefs {
  clouds: THREE.Group[];
  waterTextures: THREE.Texture[];
  waterfallTex?: THREE.Texture;
  lanternMats: THREE.MeshToonMaterial[];
  ambientParticles?: THREE.Points;
  palmCrowns: THREE.Group[];
  planetRings: THREE.Mesh[];
}

const _mat4 = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _scale = new THREE.Vector3();
const _pos = new THREE.Vector3();
const _col = new THREE.Color();

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function fbm2(x: number, z: number): number {
  return (
    Math.sin(x * 0.11 + z * 0.07) * 1.45 +
    Math.cos(x * 0.21 - z * 0.17) * 0.85 +
    Math.sin((x - z) * 0.37) * 0.42 +
    Math.cos((x + z) * 0.58) * 0.18
  );
}

/**
 * Computes organic continuous terrain height while keeping the playable corridor smoothly leveled
 * and opening the rear horizon vista so distant 2D/3D landmarks & panorama never hide behind hills.
 */
export function terrainHeightAt(
  x: number,
  z: number,
  theme: GameMapTheme,
  relief: MapTerrainSettings['relief'],
  trackCoords: TileCoord[],
): number {
  const reliefMult = relief === 'flat' ? 0.18 : relief === 'dramatic' ? 1.4 : 1.0;

  let minTrackDistSq = 9999;
  let nearestTrackY = 0;
  for (let i = 0; i < trackCoords.length; i++) {
    const tc = trackCoords[i];
    const dx = x - tc.x;
    const dz = z - tc.z;
    const d2 = dx * dx + dz * dz;
    if (d2 < minTrackDistSq) {
      minTrackDistSq = d2;
      nearestTrackY = tc.y;
    }
  }
  const distToTrack = Math.sqrt(minTrackDistSq);
  const corridorBlend = smoothstep(2.0, 6.8, distToTrack);

  const radial = Math.hypot(x, z);
  const rimT = smoothstep(13, 46, radial);
  const noise = fbm2(x, z);

  const rearVistaFlatten = z < -12 ? 1 - 0.72 * Math.exp(-Math.pow(x / 24, 2)) : 1.0;

  let outerY = -0.18;
  if (theme === 'canyon_citadel') {
    const riverChannel = Math.exp(-Math.pow((z + 13.5 - x * 0.16) / 4.2, 2));
    outerY =
      (rimT * rimT * 6.4 * rearVistaFlatten + Math.abs(noise) * 1.15 * rimT) * reliefMult -
      riverChannel * 1.35;
  } else if (theme === 'lantern_village') {
    outerY =
      (rimT * rimT * 6.8 * rearVistaFlatten + Math.max(0, noise) * 0.95 * rimT) * reliefMult;
  } else if (theme === 'enchanted_glade' || theme === 'forest') {
    outerY = (rimT * 4.4 * rearVistaFlatten + noise * 0.88 * rimT) * reliefMult;
  } else if (theme === 'science') {
    const streamDip = Math.exp(-Math.pow((x + 0.35 * z) / 3.8, 2));
    outerY = (rimT * 3.8 * rearVistaFlatten + noise * 0.65 * rimT) * reliefMult - streamDip * 0.9;
  } else if (theme === 'tropical') {
    const seaSlope = smoothstep(-5, 15, x - z * 0.35);
    outerY =
      (rimT * 3.0 * (1 - seaSlope * 0.85) + noise * 0.45 * rimT) * reliefMult -
      seaSlope * 0.75;
  } else if (theme === 'ocean') {
    outerY = -0.35 + (noise * 0.45 + Math.sin(x * 0.18) * 0.3) * rimT * reliefMult;
  } else if (theme === 'space') {
    outerY = -0.35 + noise * 0.55 * rimT * reliefMult;
  } else {
    outerY = (rimT * rimT * 5.2 * rearVistaFlatten + noise * 0.9 * rimT) * reliefMult;
  }

  const corridorGround =
    theme === 'space' || theme === 'ocean'
      ? -0.35
      : Math.max(-0.22, nearestTrackY - 0.14);
  return corridorGround * (1 - corridorBlend) + outerY * corridorBlend;
}

function createArchedPalmFrondGeometry(length = 2.95, width = 0.86): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(width, length, 2, 7);
  geo.translate(0, length * 0.5, 0);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const t = Math.max(0, Math.min(1, y / length));
    const taper = Math.sin(Math.pow(t, 0.72) * Math.PI) * 1.18 + 0.14;
    const archZ = t * 1.48 - Math.pow(t, 2.15) * 2.15;
    const foldZ = Math.abs(x) * 0.24;
    pos.setXYZ(i, x * taper, archZ * 0.95 + 0.25, y * 0.92 - foldZ * 0.35);
  }
  geo.computeVertexNormals();
  return geo;
}

function buildCurvedCoconutPalm(
  woodMat: THREE.Material,
  frondMat: THREE.Material,
  toonGradMap: THREE.DataTexture,
  outlineMat: THREE.Material,
  height: number,
  lean: number,
  isSoftwareGl: boolean,
  disposables: Array<{ dispose: () => void }>,
): { group: THREE.Group; crown: THREE.Group } {
  const g = new THREE.Group();
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(lean * 0.32, height * 0.36, 0.12),
    new THREE.Vector3(lean * 0.82, height * 0.75, 0.24),
    new THREE.Vector3(lean * 1.12, height, 0.3),
  ]);
  const trunkGeo = new THREE.TubeGeometry(curve, 12, 0.22, 8, false);
  const tPos = trunkGeo.attributes.position;
  for (let i = 0; i < tPos.count; i++) {
    const yRatio = Math.max(0, Math.min(1, tPos.getY(i) / height));
    const taper = 1.25 - yRatio * 0.58;
    const center = curve.getPointAt(Math.min(1, yRatio));
    tPos.setX(i, center.x + (tPos.getX(i) - center.x) * taper);
    tPos.setZ(i, center.z + (tPos.getZ(i) - center.z) * taper);
  }
  trunkGeo.computeVertexNormals();
  const trunk = new THREE.Mesh(trunkGeo, woodMat);
  trunk.castShadow = !isSoftwareGl;
  attachInkOutline(trunk, 0.05, outlineMat);
  g.add(trunk);

  const crown = new THREE.Group();
  crown.position.set(lean * 1.12, height, 0.3);

  const coconutGeo = new THREE.SphereGeometry(0.16, 8, 6);
  const coconutMat = new THREE.MeshToonMaterial({
    color: 0x6b3e22,
    gradientMap: toonGradMap,
  });
  for (let c = 0; c < 3; c++) {
    const ang = (c / 3) * Math.PI * 2;
    const nut = new THREE.Mesh(coconutGeo, coconutMat);
    nut.position.set(Math.cos(ang) * 0.16, -0.1, Math.sin(ang) * 0.16);
    attachInkOutline(nut, 0.06, outlineMat);
    crown.add(nut);
  }

  const frondGeo = createArchedPalmFrondGeometry(2.95, 0.88);
  disposables.push(trunkGeo, coconutGeo, coconutMat, frondGeo);

  for (let f = 0; f < 10; f++) {
    const frond = new THREE.Mesh(frondGeo, frondMat);
    const tier = f < 6 ? 0 : 1;
    const yaw = (f / (tier === 0 ? 6 : 4)) * Math.PI * 2 + tier * 0.42;
    frond.rotation.y = yaw;
    frond.rotation.x = tier === 0 ? 0.28 : -0.18;
    frond.scale.setScalar(tier === 0 ? 1.0 : 0.8);
    frond.castShadow = !isSoftwareGl;
    crown.add(frond);
  }
  g.add(crown);
  return { group: g, crown };
}

function buildStylizedSeabird(
  birdMat: THREE.Material,
  disposables: Array<{ dispose: () => void }>,
): THREE.Group {
  const bird = new THREE.Group();
  const wingGeo = new THREE.PlaneGeometry(0.55, 0.16);
  const wL = new THREE.Mesh(wingGeo, birdMat);
  wL.position.set(-0.24, 0, 0);
  wL.rotation.z = 0.32;
  const wR = new THREE.Mesh(wingGeo, birdMat);
  wR.position.set(0.24, 0, 0);
  wR.rotation.z = -0.32;
  bird.add(wL, wR);
  disposables.push(wingGeo);
  return bird;
}

export function buildRealisticEnvironment(
  _scene: THREE.Scene,
  boardGroup: THREE.Group,
  theme: GameMapTheme,
  accentHex: string,
  decorDensity: 'minimal' | 'normal' | 'lush',
  environmentImageUrl: string,
  envSettings: MapEnvironmentSettings,
  terrainSettings: MapTerrainSettings,
  lightingSettings: MapLightingSettings,
  trackCoords: TileCoord[],
  maxAniso: number,
  isSoftwareGl: boolean,
  disposables: Array<{ dispose: () => void }>,
  animatedRefs: AnimatedEnvironmentRefs,
  toonGradMap: THREE.DataTexture,
  outlineMat: THREE.MeshBasicMaterial,
  onAsyncTextureReady: () => void,
): void {
  const info = MAP_THEME_INFO[theme] ?? MAP_THEME_INFO.fantasy;
  const densityMult = decorDensity === 'minimal' ? 0.6 : decorDensity === 'lush' ? 1.35 : 1.0;

  // 1) Atmospheric Stylized Sky Dome
  if (envSettings.skyDomeVisible) {
    const skyTex = createSkyGradientTexture(theme, lightingSettings.preset);
    const skyGeo = new THREE.SphereGeometry(118, 28, 18);
    const skyMat = new THREE.MeshBasicMaterial({
      map: skyTex,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    const skyDome = new THREE.Mesh(skyGeo, skyMat);
    boardGroup.add(skyDome);
    disposables.push(skyTex, skyGeo, skyMat);
  }

  // 2) Panoramic 3D Horizon Cyclorama showcasing the uploaded/assigned 2D stylized cartoon art
  if (environmentImageUrl) {
    const alphaFadeTex = createPanoramaFadeAlphaTexture();
    const panoRadius = 60 * Math.max(0.6, Math.min(1.6, envSettings.scale));
    const panoHeight = 36 * Math.max(0.65, Math.min(1.65, envSettings.scale));
    const panoGeo = new THREE.CylinderGeometry(
      panoRadius,
      panoRadius * 1.03,
      panoHeight,
      48,
      1,
      true,
    );
    const panoMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      side: THREE.BackSide,
      transparent: true,
      opacity: Math.max(0.62, Math.min(1.0, envSettings.horizonBlend + 0.3)),
      alphaMap: alphaFadeTex,
      depthWrite: false,
      fog: false,
    });
    const panoMesh = new THREE.Mesh(panoGeo, panoMat);
    panoMesh.position.y = panoHeight * 0.36 + envSettings.offsetY * 12;
    panoMesh.rotation.y = Math.PI + envSettings.offsetX * Math.PI * 2;
    boardGroup.add(panoMesh);
    disposables.push(alphaFadeTex, panoGeo, panoMat);

    const horizonCropRatio =
      theme === 'canyon_citadel'
        ? 0.42
        : theme === 'enchanted_glade'
          ? 0.38
          : theme === 'lantern_village' || theme === 'city'
            ? 0.36
            : theme === 'forest' || theme === 'science'
              ? 0.72
              : theme === 'ocean' || theme === 'tropical'
                ? 0.62
                : 0.75;

    const cropMargins =
      theme === 'tropical' ? { left: 0.14, right: 0.86, top: 0.14 } : undefined;

    loadEnvironmentImageTexture(
      environmentImageUrl,
      maxAniso,
      (loadedTex) => {
        const cloned = loadedTex.clone();
        cloned.needsUpdate = true;
        cloned.wrapS = THREE.MirroredRepeatWrapping;
        cloned.wrapT = THREE.ClampToEdgeWrapping;
        cloned.repeat.set(3, 1);
        cloned.offset.set(envSettings.offsetX, envSettings.offsetY * 0.2);
        panoMat.map = cloned;
        panoMat.needsUpdate = true;
        disposables.push(cloned);
        onAsyncTextureReady();
      },
      horizonCropRatio,
      cropMargins,
    );
  }

  // 3) Hand-Painted Cel-Shaded Terrain
  const surfKind: PbrSurfaceKind =
    terrainSettings.surfaceStyle === 'sand'
      ? 'sand'
      : terrainSettings.surfaceStyle === 'stone'
        ? theme === 'canyon_citadel'
          ? 'grass'
          : 'cobble'
        : terrainSettings.surfaceStyle === 'wood'
          ? 'wood'
          : terrainSettings.surfaceStyle === 'cyber'
            ? 'cyber'
            : 'grass';

  const baseColor =
    theme === 'canyon_citadel'
      ? '#d4b483'
      : theme === 'enchanted_glade'
        ? '#2f5e36'
        : theme === 'lantern_village'
          ? '#b89a72'
          : theme === 'tropical'
            ? '#f5e2ba'
            : theme === 'ocean'
              ? '#b9e8f5'
              : theme === 'space'
                ? '#1e293b'
                : theme === 'forest'
                  ? '#558b2f'
                  : info.groundColor;

  const accentColor =
    theme === 'canyon_citadel'
      ? '#a45b32'
      : theme === 'enchanted_glade'
        ? '#1b3d22'
        : theme === 'tropical'
          ? '#d6b47e'
          : theme === 'ocean'
            ? '#7dd3fc'
            : theme === 'space'
              ? '#38bdf8'
              : '#2e6b21';

  const paintedTerrain = createPbrSurfacePair(surfKind, baseColor, accentColor, maxAniso, 22);
  const segs = isSoftwareGl ? 36 : 60;
  const terrainGeo = new THREE.PlaneGeometry(128, 128, segs, segs);
  terrainGeo.rotateX(-Math.PI / 2);

  const posAttr = terrainGeo.attributes.position;
  const vColors = new Float32Array(posAttr.count * 3);

  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    const y = terrainHeightAt(x, z, theme, terrainSettings.relief, trackCoords);
    posAttr.setY(i, y);

    if (theme === 'canyon_citadel') {
      if (y < -0.25) _col.setHex(0xe8ca98);
      else if (y > 2.1) _col.setHex(0xc86d3b);
      else if (z > 1.5 && Math.abs(x) < 11) _col.setHex(0xdfc08e);
      else _col.setHex(0x75a343);
    } else if (theme === 'tropical') {
      if (y < -0.15) _col.setHex(0x8be4ee);
      else if (y > 1.1) _col.setHex(0x4c9436);
      else _col.setHex(0xfcf0d2);
    } else if (theme === 'ocean') {
      if (y < -0.1) _col.setHex(0x38bdf8);
      else _col.setHex(0xe0f2fe);
    } else if (theme === 'enchanted_glade') {
      if (y > 1.6) _col.setHex(0x1b3a22);
      else _col.setHex(0x3e6e3f);
    } else if (theme === 'lantern_village') {
      if (y > 1.6) _col.setHex(0x638444);
      else _col.setHex(0xd6bf9a);
    } else if (theme === 'forest') {
      if (y > 1.6) _col.setHex(0x3c6b29);
      else _col.setHex(0x75a83b);
    } else {
      _col.setHex(0xffffff);
    }

    vColors[i * 3] = _col.r;
    vColors[i * 3 + 1] = _col.g;
    vColors[i * 3 + 2] = _col.b;
  }
  terrainGeo.setAttribute('color', new THREE.BufferAttribute(vColors, 3));
  terrainGeo.computeVertexNormals();

  const terrainMat = new THREE.MeshToonMaterial({
    map: paintedTerrain.map,
    gradientMap: toonGradMap,
    vertexColors: true,
    color: 0xffffff,
  });
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = true;
  boardGroup.add(terrainMesh);
  disposables.push(
    paintedTerrain.map,
    paintedTerrain.normalMap,
    paintedTerrain.roughnessMap,
    terrainGeo,
    terrainMat,
  );

  // 4) Fluffy Cel-Shaded Cartoon Clouds for daytime worlds
  if (theme !== 'space' && lightingSettings.preset !== 'cosmic') {
    const cloudMat = new THREE.MeshToonMaterial({
      color: lightingSettings.preset === 'twilight' ? 0x475569 : 0xffffff,
      gradientMap: toonGradMap,
      transparent: true,
      opacity: lightingSettings.preset === 'twilight' ? 0.45 : 0.85,
    });
    const puffGeo = new THREE.IcosahedronGeometry(1.75, 1);
    disposables.push(cloudMat, puffGeo);

    for (let c = 0; c < 6; c++) {
      const cg = new THREE.Group();
      for (let p = 0; p < 4; p++) {
        const puff = new THREE.Mesh(puffGeo, cloudMat);
        puff.position.set((p - 1.5) * 1.5, p === 1 ? 0.58 : 0.12, (p % 2) * 0.48);
        puff.scale.set(1.32, 0.62, 0.94);
        cg.add(puff);
      }
      const ang = (c / 6) * Math.PI * 2;
      cg.position.set(Math.cos(ang) * 44, 24 + (c % 2) * 3.5, Math.sin(ang) * 44);
      boardGroup.add(cg);
      animatedRefs.clouds.push(cg);
    }
  }

  // 5) Theme-Specific 2D Stylized Cartoon Art Props & Architecture
  const barkPainted = createPbrSurfacePair('wood', '#784a2a', '#4d2b16', maxAniso, 3);
  const barkMat = new THREE.MeshToonMaterial({
    map: barkPainted.map,
    gradientMap: toonGradMap,
  });
  disposables.push(barkPainted.map, barkPainted.normalMap, barkPainted.roughnessMap, barkMat);

  if (theme === 'canyon_citadel') {
    const sandRock = createPbrSurfacePair('sandstone', '#cf7a48', '#8f4722', maxAniso, 4);
    const masonry = createPbrSurfacePair('cobble', '#e0b07b', '#b57445', maxAniso, 4);
    const roofTerra = createPbrSurfacePair('shingle', '#c25912', '#85310f', maxAniso, 3);

    const cliffMat = new THREE.MeshToonMaterial({
      map: sandRock.map,
      gradientMap: toonGradMap,
    });
    const masonryMat = new THREE.MeshToonMaterial({
      map: masonry.map,
      gradientMap: toonGradMap,
    });
    const roofMat = new THREE.MeshToonMaterial({
      map: roofTerra.map,
      gradientMap: toonGradMap,
    });
    const mossCapMat = new THREE.MeshToonMaterial({
      color: 0x5ca038,
      gradientMap: toonGradMap,
    });
    const domeMat = new THREE.MeshToonMaterial({
      color: 0x0ea5e9,
      gradientMap: toonGradMap,
    });
    const goldMat = new THREE.MeshToonMaterial({
      color: 0xfacc15,
      gradientMap: toonGradMap,
    });
    const winMat = new THREE.MeshToonMaterial({
      color: 0x1e293b,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.65,
      gradientMap: toonGradMap,
    });

    const waterPainted = createPbrSurfacePair('water', '#0ea5e9', '#bae6fd', maxAniso, 8);
    const waterMat = new THREE.MeshToonMaterial({
      map: waterPainted.map,
      gradientMap: toonGradMap,
      transparent: true,
      opacity: 0.92,
    });
    animatedRefs.waterTextures.push(waterPainted.map);

    const wfTex = createWaterfallFoamTexture(maxAniso);
    wfTex.repeat.set(1.5, 2.5);
    const wfMat = new THREE.MeshBasicMaterial({
      map: wfTex,
      transparent: true,
      opacity: 0.94,
      side: THREE.DoubleSide,
    });
    animatedRefs.waterfallTex = wfTex;

    disposables.push(
      sandRock.map,
      sandRock.normalMap,
      sandRock.roughnessMap,
      masonry.map,
      masonry.normalMap,
      masonry.roughnessMap,
      roofTerra.map,
      roofTerra.normalMap,
      roofTerra.roughnessMap,
      cliffMat,
      masonryMat,
      roofMat,
      mossCapMat,
      domeMat,
      goldMat,
      winMat,
      waterPainted.map,
      waterPainted.normalMap,
      waterPainted.roughnessMap,
      waterMat,
      wfTex,
      wfMat,
    );

    const riverGeo = new THREE.PlaneGeometry(66, 7.2, 24, 4);
    riverGeo.rotateX(-Math.PI / 2);
    const riverMesh = new THREE.Mesh(riverGeo, waterMat);
    riverMesh.position.set(-1, -0.34, -13.5);
    riverMesh.rotation.y = 0.16;
    boardGroup.add(riverMesh);
    disposables.push(riverGeo);

    const bankRockGeo = createWeatheredBoulderGeometry(1.15, 3.7, 0.58);
    const bankCount = 16;
    const bankRocks = new THREE.InstancedMesh(bankRockGeo, cliffMat, bankCount);
    for (let b = 0; b < bankCount; b++) {
      const rx = -21 + b * 2.8;
      const side = b % 2 === 0 ? -3.4 : 3.4;
      const rz = -13.5 - rx * 0.16 + side + Math.sin(b * 1.9) * 0.6;
      const sc = 0.72 + (b % 3) * 0.25;
      _euler.set(0, b * 1.1, 0);
      _quat.setFromEuler(_euler);
      _scale.set(sc * 1.2, sc * 0.7, sc);
      _pos.set(rx, -0.32, rz);
      _mat4.compose(_pos, _quat, _scale);
      bankRocks.setMatrixAt(b, _mat4);
    }
    bankRocks.computeBoundingSphere();
    boardGroup.add(bankRocks);
    disposables.push(bankRockGeo);

    const mesaGroup = new THREE.Group();
    const cliffTier1 = new THREE.Mesh(createStratifiedCliffGeometry(6.2, 6.2, 1.4), cliffMat);
    attachInkOutline(cliffTier1, 0.024, outlineMat);
    const cliffTier2 = new THREE.Mesh(createStratifiedCliffGeometry(4.4, 8.8, 2.9), cliffMat);
    cliffTier2.position.set(-2.4, 0, -1.2);
    attachInkOutline(cliffTier2, 0.025, outlineMat);
    const cliffShoulder = new THREE.Mesh(createStratifiedCliffGeometry(3.8, 4.4, 4.1), cliffMat);
    cliffShoulder.position.set(3.4, 0, -0.8);
    attachInkOutline(cliffShoulder, 0.028, outlineMat);
    const mossCap = new THREE.Mesh(createStratifiedCliffGeometry(4.1, 0.55, 1.9), mossCapMat);
    mossCap.position.set(-1.4, 8.55, -0.8);

    const wfGeo = new THREE.PlaneGeometry(2.5, 9.2, 4, 8);
    const wfMesh = new THREE.Mesh(wfGeo, wfMat);
    wfMesh.position.set(1.2, 4.4, 3.8);
    wfMesh.rotation.x = -0.18;

    const foamRingGeo = new THREE.RingGeometry(0.9, 2.7, 20);
    foamRingGeo.rotateX(-Math.PI / 2);
    const foamRingMat = new THREE.MeshBasicMaterial({
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    });
    const foamRing = new THREE.Mesh(foamRingGeo, foamRingMat);
    foamRing.position.set(1.2, 0.08, 4.65);

    mesaGroup.add(cliffTier1, cliffTier2, cliffShoulder, mossCap, wfMesh, foamRing);
    mesaGroup.position.set(-13.8, -0.38, -13.6);
    mesaGroup.rotation.y = 0.25;
    boardGroup.add(mesaGroup);
    disposables.push(
      cliffTier1.geometry,
      cliffTier2.geometry,
      cliffShoulder.geometry,
      mossCap.geometry,
      wfGeo,
      foamRingGeo,
      foamRingMat,
    );

    const bridge = buildMasonryArchBridge(masonryMat, cliffMat, isSoftwareGl, disposables, outlineMat);
    bridge.position.set(-1.2, -0.45, -13.2);
    bridge.rotation.y = 0.16;
    boardGroup.add(bridge);

    const citadel = buildSandstoneCitadel(
      cliffMat,
      masonryMat,
      domeMat,
      goldMat,
      barkMat,
      winMat,
      isSoftwareGl,
      disposables,
      outlineMat,
    );
    citadel.position.set(14.5, -0.45, -13.2);
    citadel.rotation.y = -0.52;
    boardGroup.add(citadel);

    const housePlacements: Array<[number, number, number, number]> = [
      [-14.2, 3.8, 0.78, 0.92],
      [-11.8, -4.8, 0.42, 0.84],
      [14.8, 2.2, -0.82, 0.94],
    ];
    for (const [hx, hz, rot, sc] of housePlacements) {
      const hy = terrainHeightAt(hx, hz, theme, terrainSettings.relief, trackCoords);
      const house = buildSandstoneVillageHouse(
        masonryMat,
        sc > 0.9 ? roofMat : domeMat,
        barkMat,
        winMat,
        isSoftwareGl,
        disposables,
        sc,
        outlineMat,
      );
      house.position.set(hx, hy - 0.08, hz);
      house.rotation.y = rot;
      boardGroup.add(house);
    }

    addBotanicalGroveAndProps(
      boardGroup,
      theme,
      terrainSettings.relief,
      trackCoords,
      terrainHeightAt,
      barkMat,
      cliffMat,
      Math.round(24 * densityMult),
      {
        mid: '#4a9836',
        highlight: '#a3e635',
        shadow: '#1e5420',
        flower: '#fb923c',
      },
      maxAniso,
      isSoftwareGl,
      disposables,
      {
        minRadius: 12.2,
        maxRadius: 27.5,
        grassCount: Math.round(48 * densityMult),
        toonGradMap,
        outlineMat,
      },
    );
  } else if (theme === 'enchanted_glade') {
    const shingle = createPbrSurfacePair('shingle', '#475569', '#293548', maxAniso, 3);
    const cobble = createPbrSurfacePair('cobble', '#94a3b8', '#64748b', maxAniso, 4);
    const roofMat = new THREE.MeshToonMaterial({ map: shingle.map, gradientMap: toonGradMap });
    const stoneMat = new THREE.MeshToonMaterial({ map: cobble.map, gradientMap: toonGradMap });
    const windowMat = new THREE.MeshToonMaterial({
      color: 0xfef08a,
      emissive: 0xf59e0b,
      emissiveIntensity: 1.4,
      gradientMap: toonGradMap,
    });
    disposables.push(
      shingle.map,
      shingle.normalMap,
      shingle.roughnessMap,
      cobble.map,
      cobble.normalMap,
      cobble.roughnessMap,
      roofMat,
      stoneMat,
      windowMat,
    );

    const cy = terrainHeightAt(-13.8, -12.2, theme, terrainSettings.relief, trackCoords);
    const cottage = buildTimberCottage(
      barkMat,
      roofMat,
      stoneMat,
      windowMat,
      isSoftwareGl,
      disposables,
      outlineMat,
    );
    cottage.position.set(-13.8, cy - 0.14, -12.2);
    cottage.rotation.y = 0.58;
    boardGroup.add(cottage);

    const warmGlow = new THREE.PointLight(0xfbbf24, 3.6, 26);
    warmGlow.position.set(-11.2, cy + 3.0, -9.8);
    boardGroup.add(warmGlow);

    const pebbleGeo = new THREE.CylinderGeometry(0.42, 0.48, 0.08, 10);
    const pebbleMat = new THREE.MeshToonMaterial({ color: 0xe2e8f0, gradientMap: toonGradMap });
    for (let s = 0; s < 10; s++) {
      const px = -11.4 + s * 0.78;
      const pz = -9.6 + s * 0.42 + Math.sin(s * 0.7) * 0.35;
      const py = terrainHeightAt(px, pz, theme, terrainSettings.relief, trackCoords);
      const step = new THREE.Mesh(pebbleGeo, pebbleMat);
      step.position.set(px, py + 0.03, pz);
      step.scale.set(1.1 + (s % 2) * 0.2, 1, 0.88);
      attachInkOutline(step, 0.05, outlineMat);
      boardGroup.add(step);
    }
    disposables.push(pebbleGeo, pebbleMat);

    const signGroup = new THREE.Group();
    const sPostGeo = new THREE.CylinderGeometry(0.11, 0.14, 2.1, 8);
    const sBoardGeo = new THREE.BoxGeometry(1.15, 0.42, 0.12);
    const signMat = new THREE.MeshToonMaterial({ color: 0x991b1b, gradientMap: toonGradMap });
    const sPost = new THREE.Mesh(sPostGeo, barkMat);
    sPost.position.y = 1.05;
    const sBoard = new THREE.Mesh(sBoardGeo, signMat);
    sBoard.position.set(0.32, 1.72, 0);
    attachInkOutline(sBoard, 0.05, outlineMat);
    const sy = terrainHeightAt(-7.6, -9.8, theme, terrainSettings.relief, trackCoords);
    signGroup.add(sPost, sBoard);
    signGroup.position.set(-7.6, sy - 0.05, -9.8);
    signGroup.rotation.y = 0.45;
    boardGroup.add(signGroup);
    disposables.push(sPostGeo, sBoardGeo, signMat);

    const capMat = new THREE.MeshToonMaterial({ color: 0xef4444, gradientMap: toonGradMap });
    const stemMat = new THREE.MeshToonMaterial({ color: 0xfef3c7, gradientMap: toonGradMap });
    const glowSporeMat = new THREE.MeshToonMaterial({
      color: 0xfde047,
      emissive: 0xf59e0b,
      emissiveIntensity: 1.2,
      gradientMap: toonGradMap,
    });
    disposables.push(capMat, stemMat, glowSporeMat);
    for (let m = 0; m < 10; m++) {
      const ang = (m / 10) * Math.PI * 2 + 0.3;
      const dist = 13.8 + (m % 3) * 1.9;
      const mx = Math.cos(ang) * dist;
      const mz = Math.sin(ang) * dist;
      const my = terrainHeightAt(mx, mz, theme, terrainSettings.relief, trackCoords);
      const mush = new THREE.Group();
      const st = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.19, 0.48, 8), stemMat);
      st.position.y = 0.24;
      const cp = new THREE.Mesh(
        new THREE.SphereGeometry(0.38, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2),
        capMat,
      );
      cp.position.y = 0.45;
      attachInkOutline(cp, 0.06, outlineMat);
      const sp = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 8), glowSporeMat);
      sp.position.set(0.48, 0.16, 0.22);
      mush.add(st, cp, sp);
      mush.position.set(mx, my - 0.04, mz);
      boardGroup.add(mush);
      disposables.push(st.geometry, cp.geometry, sp.geometry);
    }

    addBotanicalGroveAndProps(
      boardGroup,
      theme,
      terrainSettings.relief,
      trackCoords,
      terrainHeightAt,
      barkMat,
      stoneMat,
      Math.round(28 * densityMult),
      {
        mid: '#226b3d',
        highlight: '#4ade80',
        shadow: '#0f2d1c',
        flower: '#fb7185',
      },
      maxAniso,
      isSoftwareGl,
      disposables,
      {
        minRadius: 12.5,
        maxRadius: 27.5,
        grassCount: Math.round(44 * densityMult),
        toonGradMap,
        outlineMat,
      },
    );
  } else if (theme === 'lantern_village') {
    const redRoof = createPbrSurfacePair('shingle', '#b91c1c', '#7f1d1d', maxAniso, 3);
    const stone = createPbrSurfacePair('cobble', '#78716c', '#57534e', maxAniso, 4);
    const roofMat = new THREE.MeshToonMaterial({ map: redRoof.map, gradientMap: toonGradMap });
    const stoneMat = new THREE.MeshToonMaterial({ map: stone.map, gradientMap: toonGradMap });
    const plasterMat = new THREE.MeshToonMaterial({ color: 0xf5f5f4, gradientMap: toonGradMap });
    const shojiMat = new THREE.MeshToonMaterial({
      color: 0xfef3c7,
      emissive: 0xfbbf24,
      emissiveIntensity: 0.55,
      gradientMap: toonGradMap,
    });
    disposables.push(
      redRoof.map,
      redRoof.normalMap,
      redRoof.roughnessMap,
      stone.map,
      stone.normalMap,
      stone.roughnessMap,
      roofMat,
      stoneMat,
      plasterMat,
      shojiMat,
    );

    const streetGeo = new THREE.PlaneGeometry(42, 4.4);
    streetGeo.rotateX(-Math.PI / 2);
    const streetMesh = new THREE.Mesh(streetGeo, stoneMat);
    streetMesh.position.set(0, -0.05, -14.2);
    streetMesh.receiveShadow = true;
    boardGroup.add(streetMesh);
    disposables.push(streetGeo);

    const houseCoords: Array<[number, number, number]> = [
      [-15.5, -11.5, 0.42],
      [15.5, -11.5, -0.42],
      [-16.8, 7.5, 1.25],
      [16.8, 7.5, -1.25],
    ];
    for (const [hx, hz, rot] of houseCoords) {
      const hy = terrainHeightAt(hx, hz, theme, terrainSettings.relief, trackCoords);
      const house = buildLanternVillageHouse(
        stoneMat,
        plasterMat,
        barkMat,
        roofMat,
        shojiMat,
        isSoftwareGl,
        disposables,
        outlineMat,
      );
      house.position.set(hx, hy - 0.14, hz);
      house.rotation.y = rot;
      boardGroup.add(house);
    }

    const palette = [0xfef08a, 0xef4444, 0x22c55e, 0x38bdf8, 0xf97316];
    const gates: Array<[number, number, number]> = [
      [0, -14.2, 0],
      [-14.2, -1.2, Math.PI / 2],
      [14.2, -1.2, Math.PI / 2],
    ];
    for (const [gx, gz, grot] of gates) {
      const gy = terrainHeightAt(gx, gz, theme, terrainSettings.relief, trackCoords);
      const gate = new THREE.Group();
      const postGeo = new THREE.CylinderGeometry(0.16, 0.21, 3.8, 10);
      const pL = new THREE.Mesh(postGeo, barkMat);
      pL.position.set(-2.7, 1.9, 0);
      attachInkOutline(pL, 0.05, outlineMat);
      const pR = new THREE.Mesh(postGeo, barkMat);
      pR.position.set(2.7, 1.9, 0);
      attachInkOutline(pR, 0.05, outlineMat);
      const beamGeo = new THREE.CylinderGeometry(0.13, 0.13, 6.4, 10);
      const beam = new THREE.Mesh(beamGeo, barkMat);
      beam.rotation.z = Math.PI / 2;
      beam.position.set(0, 3.75, 0);
      attachInkOutline(beam, 0.05, outlineMat);
      gate.add(pL, pR, beam);
      disposables.push(postGeo, beamGeo);

      for (let l = 0; l < 5; l++) {
        const col = palette[l % palette.length];
        const lMat = new THREE.MeshToonMaterial({
          color: col,
          emissive: col,
          emissiveIntensity: 0.78,
          gradientMap: toonGradMap,
        });
        animatedRefs.lanternMats.push(lMat);
        const lGeo = new THREE.SphereGeometry(0.26, 10, 8);
        lGeo.scale(0.85, 1.25, 0.85);
        const lantern = new THREE.Mesh(lGeo, lMat);
        lantern.position.set((l - 2) * 1.05, 3.3, 0);
        attachInkOutline(lantern, 0.06, outlineMat);
        gate.add(lantern);
        disposables.push(lMat, lGeo);
      }

      gate.position.set(gx, gy - 0.1, gz);
      gate.rotation.y = grot;
      boardGroup.add(gate);
    }

    for (const lx of [-8.5, -4.5, 4.5, 8.5]) {
      const toro = buildStoneLantern(stoneMat, shojiMat, disposables, outlineMat);
      const ly = terrainHeightAt(lx, -11.4, theme, terrainSettings.relief, trackCoords);
      toro.position.set(lx, ly - 0.05, -11.4);
      boardGroup.add(toro);
    }

    addBotanicalGroveAndProps(
      boardGroup,
      theme,
      terrainSettings.relief,
      trackCoords,
      terrainHeightAt,
      barkMat,
      stoneMat,
      Math.round(20 * densityMult),
      {
        mid: '#438938',
        highlight: '#84cc16',
        shadow: '#1e421b',
        flower: '#f43f5e',
      },
      maxAniso,
      isSoftwareGl,
      disposables,
      {
        minRadius: 13.5,
        maxRadius: 27.5,
        grassCount: Math.round(34 * densityMult),
        toonGradMap,
        outlineMat,
      },
    );
  } else if (theme === 'tropical') {
    const waterPainted = createPbrSurfacePair('water', '#06b6d4', '#cffafe', maxAniso, 10);
    const oceanMat = new THREE.MeshToonMaterial({
      map: waterPainted.map,
      gradientMap: toonGradMap,
      transparent: true,
      opacity: 0.9,
    });
    animatedRefs.waterTextures.push(waterPainted.map);

    const rockPainted = createPbrSurfacePair('sandstone', '#9a6842', '#603b22', maxAniso, 4);
    const rockMat = new THREE.MeshToonMaterial({ map: rockPainted.map, gradientMap: toonGradMap });
    const leafTex = createTropicalFrondClusterTexture('#4da432', '#bef264', '#166534', maxAniso);
    const frondMat = new THREE.MeshToonMaterial({
      map: leafTex,
      alphaTest: 0.32,
      side: THREE.DoubleSide,
      color: 0xffffff,
      gradientMap: toonGradMap,
    });
    disposables.push(
      waterPainted.map,
      waterPainted.normalMap,
      waterPainted.roughnessMap,
      oceanMat,
      rockPainted.map,
      rockPainted.normalMap,
      rockPainted.roughnessMap,
      rockMat,
      leafTex,
      frondMat,
    );

    const seaGeo = new THREE.PlaneGeometry(126, 126, 16, 16);
    seaGeo.rotateX(-Math.PI / 2);
    const seaMesh = new THREE.Mesh(seaGeo, oceanMat);
    seaMesh.position.y = -0.28;
    boardGroup.add(seaMesh);
    disposables.push(seaGeo);

    // Bold stylized white seafoam wave curve hugging the sandy cove
    const foamGeo = new THREE.PlaneGeometry(58, 1.85, 18, 1);
    foamGeo.rotateX(-Math.PI / 2);
    const fPos = foamGeo.attributes.position;
    for (let i = 0; i < fPos.count; i++) {
      const fx = fPos.getX(i);
      fPos.setZ(i, fPos.getZ(i) + Math.sin(fx * 0.25) * 0.95);
    }
    const foamMat = new THREE.MeshBasicMaterial({
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    const foamMesh = new THREE.Mesh(foamGeo, foamMat);
    foamMesh.position.set(11.5, -0.25, -2.5);
    foamMesh.rotation.y = -1.24;
    boardGroup.add(foamMesh);
    disposables.push(foamGeo, foamMat);

    // Coastal sandstone headland + lush foliage mound + broad banana/tropical leaf fans
    const headlandRock = new THREE.Mesh(createStratifiedCliffGeometry(5.2, 3.6, 4.4), rockMat);
    headlandRock.position.set(-14.2, -0.2, -13.2);
    attachInkOutline(headlandRock, 0.025, outlineMat);
    const headlandBush = new THREE.Mesh(
      createWeatheredBoulderGeometry(4.0, 2.7, 0.55),
      new THREE.MeshToonMaterial({ color: 0x4ca634, gradientMap: toonGradMap }),
    );
    headlandBush.position.set(-14.0, 3.4, -13.2);
    boardGroup.add(headlandRock, headlandBush);
    disposables.push(
      headlandRock.geometry,
      headlandBush.geometry,
      headlandBush.material as THREE.Material,
    );

    const palmSpots: Array<[number, number, number, number]> = [
      [-13.8, -10.5, 6.2, 1.35],
      [-16.2, 4.2, 5.4, 0.9],
      [13.8, -10.0, 6.8, -1.25],
      [13.2, 10.2, 5.6, -1.0],
      [-10.5, 13.5, 5.2, 0.85],
    ];
    for (const [px, pz, h, lean] of palmSpots) {
      const py = Math.max(-0.15, terrainHeightAt(px, pz, theme, terrainSettings.relief, trackCoords));
      const { group, crown } = buildCurvedCoconutPalm(
        barkMat,
        frondMat,
        toonGradMap,
        outlineMat,
        h,
        lean,
        isSoftwareGl,
        disposables,
      );
      group.position.set(px, py - 0.15, pz);
      group.rotation.y = px * 0.25;
      boardGroup.add(group);
      animatedRefs.palmCrowns.push(crown);
    }

    // Broad arching tropical banana leaf clusters along left sandy shoreline (matching attached beach art)
    for (let f = 0; f < 10; f++) {
      const ang = (f / 10) * Math.PI * 2 + 0.3;
      const dist = 13.2 + (f % 3) * 2.5;
      const fx = Math.cos(ang) * dist;
      const fz = Math.sin(ang) * dist;
      const fy = terrainHeightAt(fx, fz, theme, terrainSettings.relief, trackCoords);
      if (fy > -0.15) {
        const fan = buildTropicalLeafFan(frondMat, 0.85 + (f % 3) * 0.2, disposables);
        fan.position.set(fx, fy - 0.08, fz);
        boardGroup.add(fan);
      }
    }

    // Stylized gliding seagulls silhouette high over cove
    const birdMat = new THREE.MeshBasicMaterial({ color: 0x0f172a, side: THREE.DoubleSide });
    disposables.push(birdMat);
    for (let b = 0; b < 5; b++) {
      const bird = buildStylizedSeabird(birdMat, disposables);
      bird.position.set(-8 + b * 4.2, 12.5 + (b % 2) * 1.4, -17 - b * 1.2);
      bird.rotation.y = 0.25;
      boardGroup.add(bird);
    }
  } else if (theme === 'ocean') {
    const waterPainted = createPbrSurfacePair('water', '#0284c7', '#bae6fd', maxAniso, 10);
    const lagoonMat = new THREE.MeshToonMaterial({
      map: waterPainted.map,
      gradientMap: toonGradMap,
      transparent: true,
      opacity: 0.82,
    });
    animatedRefs.waterTextures.push(waterPainted.map);
    const rockPainted = createPbrSurfacePair('sandstone', '#64748b', '#334155', maxAniso, 4);
    const reefRockMat = new THREE.MeshToonMaterial({ map: rockPainted.map, gradientMap: toonGradMap });
    const kelpMat = new THREE.MeshToonMaterial({
      color: 0x10b981,
      gradientMap: toonGradMap,
      side: THREE.DoubleSide,
    });
    disposables.push(
      waterPainted.map,
      waterPainted.normalMap,
      waterPainted.roughnessMap,
      lagoonMat,
      rockPainted.map,
      rockPainted.normalMap,
      rockPainted.roughnessMap,
      reefRockMat,
      kelpMat,
    );

    // Translucent bright turquoise lagoon surface plane above seabed
    const lagoonGeo = new THREE.PlaneGeometry(126, 126, 12, 12);
    lagoonGeo.rotateX(-Math.PI / 2);
    const lagoonMesh = new THREE.Mesh(lagoonGeo, lagoonMat);
    lagoonMesh.position.y = -0.32;
    boardGroup.add(lagoonMesh);
    disposables.push(lagoonGeo);

    // Sunbeams piercing bright shallow coral reef waters
    const beamTex = createSunbeamTexture('#bae6fd');
    const beamMat = new THREE.MeshBasicMaterial({
      map: beamTex,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const beamGeo = new THREE.PlaneGeometry(5.5, 19);
    for (let b = 0; b < 3; b++) {
      const beam = new THREE.Mesh(beamGeo, beamMat);
      beam.position.set(-7 + b * 7, 7.2, -11.5);
      beam.rotation.z = -0.22;
      boardGroup.add(beam);
    }
    disposables.push(beamTex, beamMat, beamGeo);

    // Vibrant cel-shaded coral clusters, boulders & kelp ribbons encircling the track
    const coralPalette = [0xf97316, 0xec4899, 0xa855f7, 0xfacc15, 0x14b8a6];
    const reefCount = Math.round(22 * densityMult);
    for (let i = 0; i < reefCount; i++) {
      const ang = (i / reefCount) * Math.PI * 2 + 0.15;
      const dist = 12.8 + (i % 4) * 2.9;
      const cx = Math.cos(ang) * dist;
      const cz = Math.sin(ang) * dist;
      const cy = terrainHeightAt(cx, cz, theme, terrainSettings.relief, trackCoords);

      if (i % 3 === 0) {
        const bGeo = createWeatheredBoulderGeometry(1.1 + (i % 3) * 0.4, i * 1.9, 0.72);
        const boulder = new THREE.Mesh(bGeo, reefRockMat);
        boulder.position.set(cx, cy - 0.12, cz);
        attachInkOutline(boulder, 0.04, outlineMat);
        boardGroup.add(boulder);
        disposables.push(bGeo);
      } else {
        const cMat = new THREE.MeshToonMaterial({
          color: coralPalette[i % coralPalette.length],
          gradientMap: toonGradMap,
        });
        const coralGroup = new THREE.Group();
        const stemGeo = new THREE.CylinderGeometry(0.14, 0.28, 1.35, 7);
        for (let b = 0; b < 3; b++) {
          const branch = new THREE.Mesh(stemGeo, cMat);
          branch.position.set((b - 1) * 0.34, 0.65, (b % 2) * 0.22);
          branch.rotation.z = (b - 1) * 0.34;
          attachInkOutline(branch, 0.06, outlineMat);
          coralGroup.add(branch);
        }
        coralGroup.position.set(cx, cy - 0.08, cz);
        coralGroup.scale.setScalar(0.85 + (i % 3) * 0.24);
        boardGroup.add(coralGroup);
        disposables.push(cMat, stemGeo);
      }

      if (i % 2 === 0) {
        const kelp = buildTropicalLeafFan(kelpMat, 0.8 + (i % 2) * 0.25, disposables);
        kelp.position.set(cx + 0.8, cy - 0.1, cz - 0.6);
        boardGroup.add(kelp);
      }
    }
  } else if (theme === 'forest') {
    const stone = createPbrSurfacePair('sandstone', '#9a6b48', '#603b22', maxAniso, 4);
    const rockMat = new THREE.MeshToonMaterial({ map: stone.map, gradientMap: toonGradMap });
    const leafTex = createTropicalFrondClusterTexture('#5ca832', '#bef264', '#166534', maxAniso);
    const fernMat = new THREE.MeshToonMaterial({
      map: leafTex,
      alphaTest: 0.32,
      side: THREE.DoubleSide,
      color: 0xffffff,
      gradientMap: toonGradMap,
    });
    const vineMat = new THREE.MeshToonMaterial({ color: 0x166534, gradientMap: toonGradMap });
    disposables.push(
      stone.map,
      stone.normalMap,
      stone.roughnessMap,
      rockMat,
      leafTex,
      fernMat,
      vineMat,
    );

    const mossTopMat = new THREE.MeshToonMaterial({ color: 0x4ca634, gradientMap: toonGradMap });
    const cliffL1 = new THREE.Mesh(createStratifiedCliffGeometry(5.6, 6.8, 2.3), rockMat);
    cliffL1.position.set(-15.8, -0.4, -12.5);
    attachInkOutline(cliffL1, 0.025, outlineMat);
    const cliffL2 = new THREE.Mesh(createStratifiedCliffGeometry(4.2, 4.4, 6.1), rockMat);
    cliffL2.position.set(-11.4, -0.4, -13.6);
    attachInkOutline(cliffL2, 0.028, outlineMat);
    const cliffLMoss = new THREE.Mesh(createStratifiedCliffGeometry(4.6, 0.55, 2.3), mossTopMat);
    cliffLMoss.position.set(-15.5, 6.2, -12.5);

    const cliffR1 = new THREE.Mesh(createStratifiedCliffGeometry(5.4, 6.2, 4.9), rockMat);
    cliffR1.position.set(16.0, -0.4, -11.5);
    attachInkOutline(cliffR1, 0.025, outlineMat);
    const cliffRMoss = new THREE.Mesh(createStratifiedCliffGeometry(4.3, 0.55, 4.9), mossTopMat);
    cliffRMoss.position.set(15.8, 5.6, -11.5);
    boardGroup.add(cliffL1, cliffL2, cliffLMoss, cliffR1, cliffRMoss);
    disposables.push(
      mossTopMat,
      cliffL1.geometry,
      cliffL2.geometry,
      cliffLMoss.geometry,
      cliffR1.geometry,
      cliffRMoss.geometry,
    );

    // Broad monstera / banana leaf fans overhanging upper cliff ledges + hanging vines (matching jungle art)
    const canopyFanL = buildTropicalLeafFan(fernMat, 1.45, disposables);
    canopyFanL.position.set(-14.2, 6.3, -11.2);
    const canopyFanR = buildTropicalLeafFan(fernMat, 1.5, disposables);
    canopyFanR.position.set(14.5, 5.8, -10.5);
    const vine1 = buildHangingVineCluster(vineMat, fernMat, 4.2, disposables);
    vine1.position.set(-12.2, 6.5, -11.2);
    const vine2 = buildHangingVineCluster(vineMat, fernMat, 3.8, disposables);
    vine2.position.set(13.2, 6.0, -10.4);
    boardGroup.add(canopyFanL, canopyFanR, vine1, vine2);

    // Golden sunbeams filtering into jungle clearing
    const beamTex = createSunbeamTexture('#fef08a');
    const beamMat = new THREE.MeshBasicMaterial({
      map: beamTex,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const beamGeo = new THREE.PlaneGeometry(5.5, 19);
    for (let b = 0; b < 3; b++) {
      const beam = new THREE.Mesh(beamGeo, beamMat);
      beam.position.set(-6.5 + b * 6.5, 7.5, -10.5 - b * 1.4);
      beam.rotation.z = -0.28;
      beam.rotation.y = 0.25;
      boardGroup.add(beam);
    }
    disposables.push(beamTex, beamMat, beamGeo);

    const fernCount = Math.round(16 * densityMult);
    for (let f = 0; f < fernCount; f++) {
      const ang = (f / fernCount) * Math.PI * 2 + 0.18;
      const dist = 13.0 + (f % 4) * 2.6;
      const fx = Math.cos(ang) * dist;
      const fz = Math.sin(ang) * dist;
      const fy = terrainHeightAt(fx, fz, theme, terrainSettings.relief, trackCoords);
      const fern = buildTropicalLeafFan(fernMat, 0.9 + (f % 3) * 0.22, disposables);
      fern.position.set(fx, fy - 0.08, fz);
      boardGroup.add(fern);
    }

    addBotanicalGroveAndProps(
      boardGroup,
      theme,
      terrainSettings.relief,
      trackCoords,
      terrainHeightAt,
      barkMat,
      rockMat,
      Math.round(24 * densityMult),
      {
        mid: '#459632',
        highlight: '#a3e635',
        shadow: '#1a421a',
        flower: '#facc15',
      },
      maxAniso,
      isSoftwareGl,
      disposables,
      {
        minRadius: 12.8,
        maxRadius: 27.5,
        grassCount: Math.round(48 * densityMult),
        toonGradMap,
        outlineMat,
      },
    );
  } else if (theme === 'space') {
    const starCount = isSoftwareGl ? 240 : 650;
    const positions = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const theta = ((i * 137.5) % 360) * (Math.PI / 180);
      const phi = Math.acos(1 - 2 * ((i + 0.5) / starCount));
      const r = 48 + (i % 15) * 1.8;
      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = Math.abs(r * Math.cos(phi)) + 4;
      positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const glowTex = createSoftGlowTexture();
    const starMat = new THREE.PointsMaterial({
      size: 1.15,
      map: glowTex,
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0.94,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const stars = new THREE.Points(starGeo, starMat);
    boardGroup.add(stars);
    disposables.push(starGeo, glowTex, starMat);

    const planetSpecs: Array<[number, number, number, number, number, number]> = [
      [-22, 11, -20, 3.8, 0xf59e0b, 0x38bdf8],
      [23, 13, -17, 2.8, 0x818cf8, 0xfbbf24],
      [-20, 8, 19, 2.1, 0x10b981, 0xa7f3d0],
    ];
    for (const [px, py, pz, rad, pCol, rCol] of planetSpecs) {
      const pGeo = new THREE.SphereGeometry(rad, 20, 16);
      const pMat = new THREE.MeshToonMaterial({ color: pCol, gradientMap: toonGradMap });
      const planet = new THREE.Mesh(pGeo, pMat);
      planet.position.set(px, py, pz);
      attachInkOutline(planet, 0.035, outlineMat);
      const ringGeo = new THREE.RingGeometry(rad * 1.35, rad * 1.95, 32);
      ringGeo.rotateX(Math.PI / 2.6);
      const ringMat = new THREE.MeshToonMaterial({
        color: rCol,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.78,
        gradientMap: toonGradMap,
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.copy(planet.position);
      boardGroup.add(planet, ring);
      animatedRefs.planetRings.push(ring);
      disposables.push(pGeo, pMat, ringGeo, ringMat);
    }
  } else if (theme === 'city') {
    const brick = createPbrSurfacePair('brick', '#e2e8f0', '#94a3b8', maxAniso, 4);
    const roofBlue = createPbrSurfacePair('shingle', '#2563eb', '#1d4ed8', maxAniso, 3);
    const brickMat = new THREE.MeshToonMaterial({ map: brick.map, gradientMap: toonGradMap });
    const roofMat = new THREE.MeshToonMaterial({ map: roofBlue.map, gradientMap: toonGradMap });
    const glassMat = new THREE.MeshToonMaterial({
      color: 0xbae6fd,
      emissive: 0x38bdf8,
      emissiveIntensity: 0.35,
      gradientMap: toonGradMap,
    });
    const trimMat = new THREE.MeshToonMaterial({ color: 0xf59e0b, gradientMap: toonGradMap });
    const lampMat = new THREE.MeshToonMaterial({
      color: 0xfef08a,
      emissive: 0xfbbf24,
      emissiveIntensity: 0.9,
      gradientMap: toonGradMap,
    });
    disposables.push(
      brick.map,
      brick.normalMap,
      brick.roughnessMap,
      roofBlue.map,
      roofBlue.normalMap,
      roofBlue.roughnessMap,
      brickMat,
      roofMat,
      glassMat,
      trimMat,
      lampMat,
    );

    // Paved town plaza + modern school/library pavilion + street lamps & benches
    const plazaGeo = new THREE.PlaneGeometry(46, 5.2);
    plazaGeo.rotateX(-Math.PI / 2);
    const plazaMesh = new THREE.Mesh(plazaGeo, brickMat);
    plazaMesh.position.set(0, -0.05, -13.6);
    boardGroup.add(plazaMesh);
    disposables.push(plazaGeo);

    const hallGroup = new THREE.Group();
    const hBaseGeo = new THREE.BoxGeometry(8.8, 3.2, 4.4);
    const hBase = new THREE.Mesh(hBaseGeo, brickMat);
    hBase.position.y = 1.6;
    attachInkOutline(hBase, 0.024, outlineMat);
    const hRoofGeo = new THREE.ConeGeometry(6.1, 2.2, 4);
    const hRoof = new THREE.Mesh(hRoofGeo, roofMat);
    hRoof.position.y = 4.3;
    hRoof.rotation.y = Math.PI / 4;
    attachInkOutline(hRoof, 0.028, outlineMat);
    const clockGeo = new THREE.CylinderGeometry(0.62, 0.62, 0.25, 16);
    clockGeo.rotateX(Math.PI / 2);
    const clock = new THREE.Mesh(clockGeo, trimMat);
    clock.position.set(0, 3.4, 2.25);
    attachInkOutline(clock, 0.05, outlineMat);
    const winGeo = new THREE.BoxGeometry(1.15, 1.35, 0.16);
    for (const wx of [-2.8, 0, 2.8]) {
      const w = new THREE.Mesh(winGeo, glassMat);
      w.position.set(wx, 1.75, 2.22);
      hallGroup.add(w);
    }
    hallGroup.add(hBase, hRoof, clock);
    const hy = terrainHeightAt(-14.2, -13.0, theme, terrainSettings.relief, trackCoords);
    hallGroup.position.set(-14.2, hy - 0.1, -13.0);
    hallGroup.rotation.y = 0.35;
    boardGroup.add(hallGroup);
    disposables.push(hBaseGeo, hRoofGeo, clockGeo, winGeo);

    // Park streetlamps along promenade
    const poleGeo = new THREE.CylinderGeometry(0.09, 0.13, 3.4, 8);
    const bulbGeo = new THREE.SphereGeometry(0.28, 10, 8);
    const benchGeo = new THREE.BoxGeometry(1.6, 0.42, 0.56);
    for (const lx of [-6, 0, 6, 12.5]) {
      const ly = terrainHeightAt(lx, -12.4, theme, terrainSettings.relief, trackCoords);
      const pole = new THREE.Mesh(poleGeo, trimMat);
      pole.position.set(lx, ly + 1.65, -12.4);
      const bulb = new THREE.Mesh(bulbGeo, lampMat);
      bulb.position.set(lx, ly + 3.45, -12.4);
      attachInkOutline(bulb, 0.06, outlineMat);
      const bench = new THREE.Mesh(benchGeo, barkMat);
      bench.position.set(lx + 1.3, ly + 0.22, -12.6);
      attachInkOutline(bench, 0.04, outlineMat);
      boardGroup.add(pole, bulb, bench);
    }
    disposables.push(poleGeo, bulbGeo, benchGeo);

    addBotanicalGroveAndProps(
      boardGroup,
      theme,
      terrainSettings.relief,
      trackCoords,
      terrainHeightAt,
      barkMat,
      brickMat,
      Math.round(18 * densityMult),
      { mid: '#34a853', highlight: '#a3e635', shadow: '#166534', flower: '#fb7185' },
      maxAniso,
      isSoftwareGl,
      disposables,
      {
        minRadius: 13.5,
        maxRadius: 27.5,
        grassCount: Math.round(32 * densityMult),
        toonGradMap,
        outlineMat,
      },
    );
  } else if (theme === 'science') {
    const waterPainted = createPbrSurfacePair('water', '#06b6d4', '#cffafe', maxAniso, 8);
    const streamMat = new THREE.MeshToonMaterial({
      map: waterPainted.map,
      gradientMap: toonGradMap,
      transparent: true,
      opacity: 0.9,
    });
    animatedRefs.waterTextures.push(waterPainted.map);
    const rockPainted = createPbrSurfacePair('sandstone', '#a87e58', '#6e4e32', maxAniso, 4);
    const rockMat = new THREE.MeshToonMaterial({ map: rockPainted.map, gradientMap: toonGradMap });
    const leafTex = createTropicalFrondClusterTexture('#52a832', '#d9f99d', '#166534', maxAniso);
    const frondMat = new THREE.MeshToonMaterial({
      map: leafTex,
      alphaTest: 0.32,
      side: THREE.DoubleSide,
      color: 0xffffff,
      gradientMap: toonGradMap,
    });
    const domeGlassMat = new THREE.MeshToonMaterial({
      color: 0x67e8f9,
      transparent: true,
      opacity: 0.86,
      gradientMap: toonGradMap,
    });
    const baseLabMat = new THREE.MeshToonMaterial({ color: 0xf1f5f9, gradientMap: toonGradMap });
    const solarMat = new THREE.MeshToonMaterial({ color: 0x1d4ed8, gradientMap: toonGradMap });
    disposables.push(
      waterPainted.map,
      waterPainted.normalMap,
      waterPainted.roughnessMap,
      streamMat,
      rockPainted.map,
      rockPainted.normalMap,
      rockPainted.roughnessMap,
      rockMat,
      leafTex,
      frondMat,
      domeGlassMat,
      baseLabMat,
      solarMat,
    );

    // Clear creek winding through botanical science oasis
    const creekGeo = new THREE.PlaneGeometry(5.8, 62, 6, 20);
    creekGeo.rotateX(-Math.PI / 2);
    const creekMesh = new THREE.Mesh(creekGeo, streamMat);
    creekMesh.position.set(1.5, -0.32, -8);
    creekMesh.rotation.y = 0.34;
    boardGroup.add(creekMesh);
    disposables.push(creekGeo);

    // Geodesic glass botanical observatory + solar array
    const labGroup = new THREE.Group();
    const labBaseGeo = new THREE.CylinderGeometry(3.4, 3.8, 1.4, 12);
    const labBase = new THREE.Mesh(labBaseGeo, baseLabMat);
    labBase.position.y = 0.7;
    attachInkOutline(labBase, 0.025, outlineMat);
    const domeGeo = new THREE.SphereGeometry(2.9, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2);
    const dome = new THREE.Mesh(domeGeo, domeGlassMat);
    dome.position.y = 1.4;
    attachInkOutline(dome, 0.03, outlineMat);
    const solarGeo = new THREE.BoxGeometry(2.4, 0.14, 1.35);
    const solar = new THREE.Mesh(solarGeo, solarMat);
    solar.position.set(4.5, 1.25, 0.5);
    solar.rotation.x = 0.45;
    attachInkOutline(solar, 0.04, outlineMat);
    labGroup.add(labBase, dome, solar);
    const ly = terrainHeightAt(13.8, -12.6, theme, terrainSettings.relief, trackCoords);
    labGroup.position.set(13.8, ly - 0.1, -12.6);
    labGroup.rotation.y = -0.4;
    boardGroup.add(labGroup);
    disposables.push(labBaseGeo, domeGeo, solarGeo);

    // Oasis palms + tropical flora matching the sunlit palm creek reference
    for (const [px, pz, h, lean] of [
      [-14.5, -11.5, 6.2, 1.2],
      [-11.0, 9.5, 5.4, 0.85],
      [14.2, 6.5, 5.8, -1.05],
    ] as Array<[number, number, number, number]>) {
      const py = terrainHeightAt(px, pz, theme, terrainSettings.relief, trackCoords);
      const { group, crown } = buildCurvedCoconutPalm(
        barkMat,
        frondMat,
        toonGradMap,
        outlineMat,
        h,
        lean,
        isSoftwareGl,
        disposables,
      );
      group.position.set(px, py - 0.12, pz);
      boardGroup.add(group);
      animatedRefs.palmCrowns.push(crown);
    }

    addBotanicalGroveAndProps(
      boardGroup,
      theme,
      terrainSettings.relief,
      trackCoords,
      terrainHeightAt,
      barkMat,
      rockMat,
      Math.round(18 * densityMult),
      { mid: '#48a436', highlight: '#bef264', shadow: '#166534', flower: '#f97316' },
      maxAniso,
      isSoftwareGl,
      disposables,
      {
        minRadius: 13.0,
        maxRadius: 27.5,
        grassCount: Math.round(46 * densityMult),
        toonGradMap,
        outlineMat,
      },
    );
  } else if (theme === 'math') {
    const marble = createPbrSurfacePair('cobble', '#e2e8f0', '#94a3b8', maxAniso, 4);
    const marbleMat = new THREE.MeshToonMaterial({ map: marble.map, gradientMap: toonGradMap });
    const cobaltMat = new THREE.MeshToonMaterial({ color: 0x1d4ed8, gradientMap: toonGradMap });
    const goldMat = new THREE.MeshToonMaterial({ color: 0xf59e0b, gradientMap: toonGradMap });
    disposables.push(
      marble.map,
      marble.normalMap,
      marble.roughnessMap,
      marbleMat,
      cobaltMat,
      goldMat,
    );

    // Geometric clocktower & golden polyhedron plaza monument
    const monument = new THREE.Group();
    const baseGeo = new THREE.BoxGeometry(5.6, 1.1, 5.6);
    const base = new THREE.Mesh(baseGeo, marbleMat);
    base.position.y = 0.55;
    attachInkOutline(base, 0.025, outlineMat);
    const shaftGeo = new THREE.BoxGeometry(2.6, 6.2, 2.6);
    const shaft = new THREE.Mesh(shaftGeo, marbleMat);
    shaft.position.y = 4.1;
    attachInkOutline(shaft, 0.028, outlineMat);
    const capGeo = new THREE.ConeGeometry(2.35, 2.4, 4);
    const cap = new THREE.Mesh(capGeo, cobaltMat);
    cap.position.y = 8.4;
    cap.rotation.y = Math.PI / 4;
    attachInkOutline(cap, 0.032, outlineMat);
    const dialGeo = new THREE.CylinderGeometry(0.85, 0.85, 0.2, 18);
    dialGeo.rotateX(Math.PI / 2);
    const dial = new THREE.Mesh(dialGeo, goldMat);
    dial.position.set(0, 5.6, 1.35);
    attachInkOutline(dial, 0.04, outlineMat);
    const gemGeo = new THREE.OctahedronGeometry(1.15, 0);
    const gem = new THREE.Mesh(gemGeo, goldMat);
    gem.position.set(5.4, 2.6, 0.8);
    attachInkOutline(gem, 0.045, outlineMat);
    monument.add(base, shaft, cap, dial, gem);
    const my = terrainHeightAt(-14.5, -13.5, theme, terrainSettings.relief, trackCoords);
    monument.position.set(-14.5, my - 0.15, -13.5);
    monument.rotation.y = 0.42;
    boardGroup.add(monument);
    disposables.push(baseGeo, shaftGeo, capGeo, dialGeo, gemGeo);

    addBotanicalGroveAndProps(
      boardGroup,
      theme,
      terrainSettings.relief,
      trackCoords,
      terrainHeightAt,
      barkMat,
      marbleMat,
      Math.round(20 * densityMult),
      { mid: '#22c55e', highlight: '#bbf7d0', shadow: '#15803d', flower: '#3b82f6' },
      maxAniso,
      isSoftwareGl,
      disposables,
      {
        minRadius: 12.8,
        maxRadius: 27.5,
        grassCount: Math.round(40 * densityMult),
        toonGradMap,
        outlineMat,
      },
    );
  } else {
    const stone = createPbrSurfacePair('cobble', '#cbd5e1', '#94a3b8', maxAniso, 4);
    const stoneMat = new THREE.MeshToonMaterial({ map: stone.map, gradientMap: toonGradMap });
    const spireMat = new THREE.MeshToonMaterial({
      color: new THREE.Color(accentHex),
      gradientMap: toonGradMap,
    });
    const goldMat = new THREE.MeshToonMaterial({ color: 0xfbbf24, gradientMap: toonGradMap });
    const winMat = new THREE.MeshToonMaterial({
      color: 0x1e293b,
      emissive: 0xfbbf24,
      emissiveIntensity: 0.65,
      gradientMap: toonGradMap,
    });
    disposables.push(
      stone.map,
      stone.normalMap,
      stone.roughnessMap,
      stoneMat,
      spireMat,
      goldMat,
      winMat,
    );

    const ky = terrainHeightAt(-15.5, -14.5, theme, terrainSettings.relief, trackCoords);
    const keep = buildFantasyKeep(
      stoneMat,
      spireMat,
      goldMat,
      winMat,
      isSoftwareGl,
      disposables,
      outlineMat,
    );
    keep.position.set(-15.5, ky - 0.2, -14.5);
    keep.rotation.y = 0.48;
    boardGroup.add(keep);

    addBotanicalGroveAndProps(
      boardGroup,
      theme,
      terrainSettings.relief,
      trackCoords,
      terrainHeightAt,
      barkMat,
      stoneMat,
      Math.round(22 * densityMult),
      {
        mid: '#4a9836',
        highlight: '#a3e635',
        shadow: '#1e5420',
        flower: '#60a5fa',
      },
      maxAniso,
      isSoftwareGl,
      disposables,
      {
        minRadius: 12.5,
        maxRadius: 27.5,
        grassCount: Math.round(44 * densityMult),
        toonGradMap,
        outlineMat,
      },
    );
  }

  // 6) Ambient Floating Firefly / Dust Particles on GPU devices
  if (!isSoftwareGl && decorDensity !== 'minimal') {
    const pCount = theme === 'enchanted_glade' ? 75 : 40;
    const pPositions = new Float32Array(pCount * 3);
    for (let i = 0; i < pCount; i++) {
      const ang = (i * 2.39996) % (Math.PI * 2);
      const rad = 5 + (i % 12) * 1.9;
      pPositions[i * 3] = Math.cos(ang) * rad;
      pPositions[i * 3 + 1] = 1.1 + (i % 6) * 0.75;
      pPositions[i * 3 + 2] = Math.sin(ang) * rad;
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(pPositions, 3));
    const glowTex = createSoftGlowTexture();
    const pMat = new THREE.PointsMaterial({
      size: theme === 'enchanted_glade' ? 0.55 : 0.34,
      map: glowTex,
      color:
        theme === 'enchanted_glade'
          ? 0xfde047
          : theme === 'ocean'
            ? 0xe0f2fe
            : 0xfef3c7,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const pts = new THREE.Points(pGeo, pMat);
    boardGroup.add(pts);
    animatedRefs.ambientParticles = pts;
    disposables.push(pGeo, glowTex, pMat);
  }
}
