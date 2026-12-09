import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { getAvatarById, MAP_THEME_INFO, resolveMapSettings } from '../shared/avatars';
import { generateTrackCoordinates, type TileCoord } from '../shared/gameRules';
import type { GameMap, RoomPlayer, SpecialTileType } from '../shared/types';
import {
  buildRealisticEnvironment,
  terrainHeightAt,
  type AnimatedEnvironmentRefs,
} from './board3d/environments';
import { attachInkOutline } from './board3d/props';
import {
  createContactShadowTexture,
  createPbrSurfacePair,
  createTileFaceTexture,
  createToonGradientMap,
  type PbrSurfaceKind,
} from './board3d/textures';

export type CameraPreset = 'isometric' | 'follow' | 'overview' | 'free';

interface Board3DCanvasProps {
  map: GameMap;
  players: RoomPlayer[];
  focusPlayerId?: string | null;
  cameraPreset?: CameraPreset;
  zoomScale?: number;
  resetSignal?: number;
  heightClass?: string;
  autoOrbit?: boolean;
  onWebGLUnavailable?: () => void;
}

const SPECIAL_COLORS: Record<SpecialTileType, string> = {
  normal: '#ffffff',
  bonus: '#f59e0b',
  gift: '#ec4899',
  challenge: '#8b5cf6',
  back: '#ef4444',
  forward: '#10b981',
  rest: '#64748b',
  extra_question: '#0ea5e9',
  second_chance: '#3b82f6',
};

const SPECIAL_SHORT_LABELS: Record<SpecialTileType, string> = {
  normal: '',
  bonus: 'Bonus',
  gift: 'Hadiah',
  challenge: 'Tantang',
  back: 'Mundur',
  forward: 'Maju',
  rest: 'Rehat',
  extra_question: 'Ekstra',
  second_chance: 'Perisai',
};

const _targetCamPos = new THREE.Vector3();
const _targetLookAt = new THREE.Vector3();
const _scratchVec = new THREE.Vector3();

function detectSoftwareGl(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function createRoundedTileGeometry(size: number, thickness: number): THREE.ExtrudeGeometry {
  const half = size * 0.5;
  const r = size * 0.16;
  const shape = new THREE.Shape();
  shape.moveTo(-half + r, -half);
  shape.lineTo(half - r, -half);
  shape.quadraticCurveTo(half, -half, half, -half + r);
  shape.lineTo(half, half - r);
  shape.quadraticCurveTo(half, half, half - r, half);
  shape.lineTo(-half + r, half);
  shape.quadraticCurveTo(-half, half, -half, half - r);
  shape.lineTo(-half, -half + r);
  shape.quadraticCurveTo(-half, -half, -half + r, -half);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: 0.055,
    bevelSize: 0.055,
    bevelSegments: 2,
  });
  geo.rotateX(-Math.PI / 2);
  return geo;
}

interface PawnExpressionParts {
  headGroup: THREE.Group;
  eyeL: THREE.Mesh;
  eyeR: THREE.Mesh;
  eyeMat: THREE.MeshToonMaterial;
  browL: THREE.Mesh;
  browR: THREE.Mesh;
  mouthNeutral: THREE.Mesh;
  mouthHappy: THREE.Mesh;
  mouthSad: THREE.Mesh;
  cheekL: THREE.Mesh;
  cheekR: THREE.Mesh;
  tearDrop: THREE.Mesh;
  happyHalo: THREE.Mesh;
  sadBadge: THREE.Mesh;
  isRobot: boolean;
}

function buildAvatarPawnGroup(
  player: RoomPlayer,
  toonGradMap: THREE.DataTexture,
  outlineMat: THREE.MeshBasicMaterial,
  pawnDisposables: Array<{ dispose: () => void }>,
): { group: THREE.Group; expr: PawnExpressionParts } {
  const def = getAvatarById(player.avatarId);
  const isRobot = def.archetype === 'robot';
  const group = new THREE.Group();
  const primaryMat = new THREE.MeshToonMaterial({
    color: new THREE.Color(player.color || def.primaryColor),
    gradientMap: toonGradMap,
  });
  const secondaryMat = new THREE.MeshToonMaterial({
    color: new THREE.Color(def.secondaryColor),
    gradientMap: toonGradMap,
  });
  const accentMat = new THREE.MeshToonMaterial({
    color: new THREE.Color(def.accentColor),
    gradientMap: toonGradMap,
  });

  const shadowMat = new THREE.MeshBasicMaterial({
    color: 0x0f172a,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  });
  const shadowGeo = new THREE.CircleGeometry(0.56, 18);
  const shadowDisc = new THREE.Mesh(shadowGeo, shadowMat);
  shadowDisc.rotation.x = -Math.PI / 2;
  shadowDisc.position.y = 0.015;
  group.add(shadowDisc);

  const baseGeo = new THREE.CylinderGeometry(0.42, 0.5, 0.18, 16);
  const base = new THREE.Mesh(baseGeo, accentMat);
  base.position.y = 0.09;
  base.castShadow = true;
  attachInkOutline(base, 0.055, outlineMat);
  group.add(base);

  const torsoGeo = new THREE.CylinderGeometry(0.24, 0.34, 0.62, 16);
  const torso = new THREE.Mesh(torsoGeo, primaryMat);
  torso.position.y = 0.48;
  torso.castShadow = true;
  attachInkOutline(torso, 0.06, outlineMat);
  group.add(torso);

  const headGroup = new THREE.Group();
  headGroup.position.y = 0.98;
  group.add(headGroup);

  const headGeo = isRobot
    ? new THREE.BoxGeometry(0.48, 0.44, 0.44)
    : new THREE.SphereGeometry(0.3, 16, 14);
  const head = new THREE.Mesh(headGeo, secondaryMat);
  head.castShadow = true;
  attachInkOutline(head, 0.06, outlineMat);
  headGroup.add(head);

  const eyeMat = new THREE.MeshToonMaterial({
    color: isRobot ? 0x38bdf8 : 0x0f172a,
    emissive: isRobot ? 0x0284c7 : 0x000000,
    emissiveIntensity: isRobot ? 0.65 : 0,
    gradientMap: toonGradMap,
  });
  const eyeGeo = new THREE.SphereGeometry(0.052, 8, 8);
  const eyeL = new THREE.Mesh(eyeGeo, eyeMat);
  eyeL.position.set(-0.1, 0.04, 0.25);
  const eyeR = new THREE.Mesh(eyeGeo, eyeMat);
  eyeR.position.set(0.1, 0.04, 0.25);
  headGroup.add(eyeL, eyeR);

  const darkFaceMat = new THREE.MeshBasicMaterial({ color: 0x0f172a });
  const browGeo = new THREE.BoxGeometry(0.13, 0.032, 0.04);
  const browL = new THREE.Mesh(browGeo, darkFaceMat);
  browL.position.set(-0.1, 0.13, 0.26);
  const browR = new THREE.Mesh(browGeo, darkFaceMat);
  browR.position.set(0.1, 0.13, 0.26);
  headGroup.add(browL, browR);

  // Neutral small smile
  const mouthNeutralGeo = new THREE.TorusGeometry(0.065, 0.016, 6, 12, Math.PI);
  const mouthNeutral = new THREE.Mesh(mouthNeutralGeo, darkFaceMat);
  mouthNeutral.rotation.z = Math.PI;
  mouthNeutral.position.set(0, -0.065, 0.265);
  headGroup.add(mouthNeutral);

  // Happy big smile
  const happyMouthMat = new THREE.MeshBasicMaterial({ color: 0x059669 });
  const mouthHappyGeo = new THREE.TorusGeometry(0.098, 0.028, 8, 14, Math.PI);
  const mouthHappy = new THREE.Mesh(mouthHappyGeo, happyMouthMat);
  mouthHappy.rotation.z = Math.PI;
  mouthHappy.position.set(0, -0.055, 0.275);
  mouthHappy.visible = false;
  headGroup.add(mouthHappy);

  // Sad downturn frown
  const sadMouthMat = new THREE.MeshBasicMaterial({ color: 0xdc2626 });
  const mouthSadGeo = new THREE.TorusGeometry(0.095, 0.032, 8, 14, Math.PI);
  const mouthSad = new THREE.Mesh(mouthSadGeo, sadMouthMat);
  mouthSad.position.set(0, -0.118, 0.275);
  mouthSad.visible = false;
  headGroup.add(mouthSad);

  // Rosy cheeks for happy mood
  const cheekMat = new THREE.MeshBasicMaterial({ color: 0xfb7185 });
  const cheekGeo = new THREE.SphereGeometry(0.05, 8, 8);
  const cheekL = new THREE.Mesh(cheekGeo, cheekMat);
  cheekL.scale.set(1.2, 0.8, 0.45);
  cheekL.position.set(-0.17, -0.03, 0.235);
  cheekL.visible = false;
  const cheekR = new THREE.Mesh(cheekGeo, cheekMat);
  cheekR.scale.set(1.2, 0.8, 0.45);
  cheekR.position.set(0.17, -0.03, 0.235);
  cheekR.visible = false;
  headGroup.add(cheekL, cheekR);

  // Sweat/teardrop prominently beneath right eye for sad mood
  const tearMat = new THREE.MeshToonMaterial({
    color: 0x38bdf8,
    emissive: 0x0284c7,
    emissiveIntensity: 0.45,
    gradientMap: toonGradMap,
  });
  const tearGeo = new THREE.ConeGeometry(0.056, 0.145, 8);
  const tearDrop = new THREE.Mesh(tearGeo, tearMat);
  tearDrop.position.set(0.135, -0.025, 0.282);
  tearDrop.rotation.z = -0.16;
  tearDrop.visible = false;
  headGroup.add(tearDrop);

  // Floating golden star halo for happy mood
  const haloMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });
  const haloGeo = new THREE.TorusGeometry(0.32, 0.038, 8, 18);
  const happyHalo = new THREE.Mesh(haloGeo, haloMat);
  happyHalo.rotation.x = Math.PI / 2;
  happyHalo.position.set(0, 0.56, 0);
  happyHalo.visible = false;
  headGroup.add(happyHalo);

  // Floating blue sweat/raindrop crest above head for sad mood
  const sadBadgeGeo = new THREE.OctahedronGeometry(0.13, 0);
  const sadBadge = new THREE.Mesh(sadBadgeGeo, tearMat);
  sadBadge.position.set(0.27, 0.44, 0.06);
  sadBadge.scale.set(0.85, 1.3, 0.85);
  sadBadge.visible = false;
  headGroup.add(sadBadge);

  pawnDisposables.push(
    primaryMat,
    secondaryMat,
    accentMat,
    shadowMat,
    eyeMat,
    darkFaceMat,
    happyMouthMat,
    sadMouthMat,
    cheekMat,
    tearMat,
    haloMat,
    shadowGeo,
    baseGeo,
    torsoGeo,
    headGeo,
    eyeGeo,
    browGeo,
    mouthNeutralGeo,
    mouthHappyGeo,
    mouthSadGeo,
    cheekGeo,
    tearGeo,
    haloGeo,
    sadBadgeGeo,
  );

  if (def.accessory === 'ears') {
    const earGeo = new THREE.SphereGeometry(0.1, 10, 10);
    const earL = new THREE.Mesh(earGeo, primaryMat);
    earL.position.set(-0.22, 0.22, 0);
    attachInkOutline(earL, 0.08, outlineMat);
    const earR = new THREE.Mesh(earGeo, primaryMat);
    earR.position.set(0.22, 0.22, 0);
    attachInkOutline(earR, 0.08, outlineMat);
    headGroup.add(earL, earR);
    pawnDisposables.push(earGeo);
  } else if (def.accessory === 'antenna') {
    const stemGeo = new THREE.CylinderGeometry(0.025, 0.025, 0.24, 8);
    const stem = new THREE.Mesh(stemGeo, accentMat);
    stem.position.y = 0.32;
    const bulbGeo = new THREE.SphereGeometry(0.07, 10, 10);
    const bulb = new THREE.Mesh(bulbGeo, accentMat);
    bulb.position.y = 0.46;
    attachInkOutline(bulb, 0.08, outlineMat);
    headGroup.add(stem, bulb);
    pawnDisposables.push(stemGeo, bulbGeo);
  } else if (def.accessory === 'crown') {
    const crownGeo = new THREE.ConeGeometry(0.18, 0.26, 6);
    const crown = new THREE.Mesh(crownGeo, accentMat);
    crown.position.y = 0.34;
    attachInkOutline(crown, 0.08, outlineMat);
    headGroup.add(crown);
    pawnDisposables.push(crownGeo);
  } else if (def.accessory === 'hat' || def.accessory === 'cap') {
    const brimGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.05, 14);
    const brim = new THREE.Mesh(brimGeo, accentMat);
    brim.position.y = 0.24;
    const topGeo = new THREE.CylinderGeometry(0.18, 0.22, 0.18, 12);
    const top = new THREE.Mesh(topGeo, accentMat);
    top.position.y = 0.34;
    attachInkOutline(top, 0.07, outlineMat);
    headGroup.add(brim, top);
    pawnDisposables.push(brimGeo, topGeo);
  } else if (def.accessory === 'goggles') {
    const bandGeo = new THREE.TorusGeometry(0.24, 0.035, 8, 16);
    const band = new THREE.Mesh(bandGeo, accentMat);
    band.rotation.x = Math.PI / 2;
    band.position.y = 0.06;
    headGroup.add(band);
    pawnDisposables.push(bandGeo);
  }

  return {
    group,
    expr: {
      headGroup,
      eyeL,
      eyeR,
      eyeMat,
      browL,
      browR,
      mouthNeutral,
      mouthHappy,
      mouthSad,
      cheekL,
      cheekR,
      tearDrop,
      happyHalo,
      sadBadge,
      isRobot,
    },
  };
}

function applyPawnMood(
  expr: PawnExpressionParts,
  mood: 'neutral' | 'happy' | 'sad',
): void {
  if (mood === 'happy') {
    expr.eyeL.scale.set(1.25, 0.55, 1.1);
    expr.eyeR.scale.set(1.25, 0.55, 1.1);
    expr.browL.position.y = 0.17;
    expr.browR.position.y = 0.17;
    expr.browL.rotation.z = 0.15;
    expr.browR.rotation.z = -0.15;
    expr.mouthNeutral.visible = false;
    expr.mouthHappy.visible = true;
    expr.mouthSad.visible = false;
    expr.cheekL.visible = true;
    expr.cheekR.visible = true;
    expr.tearDrop.visible = false;
    expr.happyHalo.visible = true;
    expr.sadBadge.visible = false;
    if (expr.isRobot) {
      expr.eyeMat.color.setHex(0x34d399);
      expr.eyeMat.emissive.setHex(0x10b981);
    }
  } else if (mood === 'sad') {
    expr.eyeL.scale.set(0.92, 0.66, 0.95);
    expr.eyeR.scale.set(0.92, 0.66, 0.95);
    expr.browL.position.y = 0.11;
    expr.browR.position.y = 0.11;
    expr.browL.rotation.z = 0.42;
    expr.browR.rotation.z = -0.42;
    expr.mouthNeutral.visible = false;
    expr.mouthHappy.visible = false;
    expr.mouthSad.visible = true;
    expr.cheekL.visible = false;
    expr.cheekR.visible = false;
    expr.tearDrop.visible = true;
    expr.happyHalo.visible = false;
    expr.sadBadge.visible = true;
    if (expr.isRobot) {
      expr.eyeMat.color.setHex(0xf87171);
      expr.eyeMat.emissive.setHex(0xef4444);
    }
  } else {
    expr.eyeL.scale.set(1, 1, 1);
    expr.eyeR.scale.set(1, 1, 1);
    expr.browL.position.y = 0.13;
    expr.browR.position.y = 0.13;
    expr.browL.rotation.z = 0;
    expr.browR.rotation.z = 0;
    expr.mouthNeutral.visible = true;
    expr.mouthHappy.visible = false;
    expr.mouthSad.visible = false;
    expr.cheekL.visible = false;
    expr.cheekR.visible = false;
    expr.tearDrop.visible = false;
    expr.happyHalo.visible = false;
    expr.sadBadge.visible = false;
    if (expr.isRobot) {
      expr.eyeMat.color.setHex(0x38bdf8);
      expr.eyeMat.emissive.setHex(0x0284c7);
    }
  }
}

function buildGateArch(
  label: string,
  pillarColor: number,
  bannerColor: number,
  maxAniso: number,
  toonGradMap: THREE.DataTexture,
  outlineMat: THREE.MeshBasicMaterial,
  disposables: Array<{ dispose: () => void }>,
): THREE.Group {
  const g = new THREE.Group();
  const pillarMat = new THREE.MeshToonMaterial({
    color: pillarColor,
    gradientMap: toonGradMap,
  });
  const capMat = new THREE.MeshToonMaterial({
    color: bannerColor,
    gradientMap: toonGradMap,
  });
  const bannerTex = createTileFaceTexture(
    label,
    '',
    `#${bannerColor.toString(16).padStart(6, '0')}`,
    '#ffffff',
    'rgba(255,255,255,0.75)',
    label === 'START' ? 'start' : 'finish',
    maxAniso,
  );
  const bannerMat = new THREE.MeshToonMaterial({
    map: bannerTex,
    color: 0xffffff,
    gradientMap: toonGradMap,
  });

  const plinthGeo = new THREE.BoxGeometry(0.46, 0.38, 0.46);
  const pillarGeo = new THREE.CylinderGeometry(0.14, 0.18, 2.38, 10);
  const plinthL = new THREE.Mesh(plinthGeo, pillarMat);
  plinthL.position.set(-1.26, 0.18, 0);
  attachInkOutline(plinthL, 0.05, outlineMat);
  const plinthR = new THREE.Mesh(plinthGeo, pillarMat);
  plinthR.position.set(1.26, 0.18, 0);
  attachInkOutline(plinthR, 0.05, outlineMat);
  const pL = new THREE.Mesh(pillarGeo, pillarMat);
  pL.position.set(-1.26, 1.32, 0);
  pL.castShadow = true;
  attachInkOutline(pL, 0.05, outlineMat);
  const pR = new THREE.Mesh(pillarGeo, pillarMat);
  pR.position.set(1.26, 1.32, 0);
  pR.castShadow = true;
  attachInkOutline(pR, 0.05, outlineMat);

  const capGeo = new THREE.ConeGeometry(0.24, 0.34, 8);
  const fL = new THREE.Mesh(capGeo, capMat);
  fL.position.set(-1.26, 2.68, 0);
  attachInkOutline(fL, 0.06, outlineMat);
  const fR = new THREE.Mesh(capGeo, capMat);
  fR.position.set(1.26, 2.68, 0);
  attachInkOutline(fR, 0.06, outlineMat);

  const crossBeamGeo = new THREE.BoxGeometry(3.0, 0.16, 0.24);
  const crossBeam = new THREE.Mesh(crossBeamGeo, pillarMat);
  crossBeam.position.set(0, 2.68, 0);
  attachInkOutline(crossBeam, 0.04, outlineMat);

  const lintelGeo = new THREE.BoxGeometry(2.68, 0.68, 0.28);
  const lintel = new THREE.Mesh(lintelGeo, bannerMat);
  lintel.position.set(0, 2.28, 0);
  lintel.castShadow = true;
  attachInkOutline(lintel, 0.035, outlineMat);

  g.add(plinthL, plinthR, pL, pR, fL, fR, crossBeam, lintel);
  disposables.push(
    pillarMat,
    capMat,
    bannerTex,
    bannerMat,
    plinthGeo,
    pillarGeo,
    capGeo,
    crossBeamGeo,
    lintelGeo,
  );
  return g;
}

export const Board3DCanvas: React.FC<Board3DCanvasProps> = React.memo(
  ({
    map,
    players,
    focusPlayerId = null,
    cameraPreset,
    zoomScale,
    resetSignal = 0,
    heightClass = 'h-[480px]',
    autoOrbit = false,
    onWebGLUnavailable,
  }) => {
    const mountRef = useRef<HTMLDivElement | null>(null);
    const [webglFailed, setWebglFailed] = useState(false);

    const mapRef = useRef(map);
    const playersRef = useRef(players);
    const focusPlayerIdRef = useRef(focusPlayerId);
    const presetPropRef = useRef(cameraPreset);
    const zoomPropRef = useRef(zoomScale);
    const autoOrbitRef = useRef(autoOrbit);
    const onWebGLUnavailableRef = useRef(onWebGLUnavailable);
    const requestRenderRef = useRef<(() => void) | null>(null);
    const rebuildBoardRef = useRef<(() => void) | null>(null);
    const syncPawnsRef = useRef<(() => void) | null>(null);
    const resetCameraRef = useRef<(() => void) | null>(null);
    const lastMapSigRef = useRef<string>('');

    mapRef.current = map;
    playersRef.current = players;
    focusPlayerIdRef.current = focusPlayerId;
    presetPropRef.current = cameraPreset;
    zoomPropRef.current = zoomScale;
    autoOrbitRef.current = autoOrbit;
    onWebGLUnavailableRef.current = onWebGLUnavailable;

    useEffect(() => {
      const container = mountRef.current;
      if (!container) return;

      const isSoftwareGl = detectSoftwareGl();
      let renderer: THREE.WebGLRenderer;
      try {
        renderer = new THREE.WebGLRenderer({
          antialias: !isSoftwareGl,
          powerPreference: 'high-performance',
        });
      } catch {
        setWebglFailed(true);
        onWebGLUnavailableRef.current?.();
        return;
      }

      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.NoToneMapping;
      renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
      renderer.shadowMap.enabled = !isSoftwareGl;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;

      const width = Math.max(300, container.clientWidth);
      const height = Math.max(240, container.clientHeight);
      renderer.setSize(width, height);
      container.innerHTML = '';
      container.appendChild(renderer.domElement);

      const onContextLost = (e: Event) => {
        e.preventDefault();
        setWebglFailed(true);
        onWebGLUnavailableRef.current?.();
      };
      renderer.domElement.addEventListener('webglcontextlost', onContextLost);

      const scene = new THREE.Scene();
      const pmremGenerator = new THREE.PMREMGenerator(renderer);
      const envRt = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
      scene.environment = envRt.texture;
      pmremGenerator.dispose();

      const camera = new THREE.PerspectiveCamera(44, width / height, 0.5, 240);
      camera.position.set(19, 18.5, 25);

      const controls = new OrbitControls(camera, renderer.domElement);
      controls.enableDamping = !isSoftwareGl;
      controls.dampingFactor = 0.08;
      controls.maxPolarAngle = Math.PI / 2.08;
      controls.minPolarAngle = 0.2;
      controls.minDistance = 8;
      controls.maxDistance = 68;

      let userInteracting = false;
      let cameraDirty = true;
      let suppressControlsChange = false;
      controls.addEventListener('start', () => {
        userInteracting = true;
        cameraDirty = false;
      });
      controls.addEventListener('change', () => {
        if (!suppressControlsChange) {
          requestRender();
        }
      });

      const hemiLight = new THREE.HemisphereLight(0xe0f2fe, 0x334155, 0.72);
      scene.add(hemiLight);

      const keyLight = new THREE.DirectionalLight(0xfffbeb, 1.35);
      keyLight.position.set(20, 30, 18);
      keyLight.castShadow = !isSoftwareGl;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.left = -26;
      keyLight.shadow.camera.right = 26;
      keyLight.shadow.camera.top = 26;
      keyLight.shadow.camera.bottom = -26;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
      scene.add(keyLight);

      const rimLight = new THREE.DirectionalLight(0x93c5fd, 0.35);
      rimLight.position.set(-18, 14, -20);
      scene.add(rimLight);

      const boardGroup = new THREE.Group();
      const pawnsGroup = new THREE.Group();
      scene.add(boardGroup);
      scene.add(pawnsGroup);

      // Shared cel-shading gradient map & ink outline material for pawns
      const pawnToonGradMap = createToonGradientMap();
      const pawnOutlineMat = new THREE.MeshBasicMaterial({
        color: 0x1e1b18,
        side: THREE.BackSide,
      });

      let trackCoords: TileCoord[] = [];
      let tileTopOffset = 0.34;
      const pawnStates = new Map<
        string,
        {
          group: THREE.Group;
          expr: PawnExpressionParts;
          tileIndex: number;
          mood: 'neutral' | 'happy' | 'sad';
          isSteppingBack: boolean;
          currentPos: THREE.Vector3;
          targetPos: THREE.Vector3;
          waypointQueue: THREE.Vector3[];
          reactionTimer: number;
          disposables: Array<{ dispose: () => void }>;
        }
      >();

      const disposables: Array<{ dispose: () => void }> = [];
      const animatedRefs: AnimatedEnvironmentRefs = {
        clouds: [],
        waterTextures: [],
        lanternMats: [],
        palmCrowns: [],
        planetRings: [],
      };

      function clearBoardGroup() {
        while (boardGroup.children.length > 0) {
          boardGroup.remove(boardGroup.children[0]);
        }
        for (const d of disposables) {
          d.dispose();
        }
        disposables.length = 0;
        animatedRefs.clouds = [];
        animatedRefs.waterTextures = [];
        animatedRefs.waterfallTex = undefined;
        animatedRefs.lanternMats = [];
        animatedRefs.ambientParticles = undefined;
        animatedRefs.palmCrowns = [];
        animatedRefs.planetRings = [];
      }

      function rebuildBoard() {
        clearBoardGroup();
        const curMap = mapRef.current;
        const themeCfg = MAP_THEME_INFO[curMap.theme] ?? MAP_THEME_INFO.fantasy;
        const resolved = resolveMapSettings(curMap);
        const {
          environmentImageUrl,
          environmentSettings,
          terrainSettings,
          lightingSettings,
          cameraSettings,
          pathSettings,
          tileSettings,
        } = resolved;

        if (Math.abs(camera.fov - cameraSettings.fov) > 0.2) {
          camera.fov = cameraSettings.fov;
          camera.updateProjectionMatrix();
        }

        const skyHex =
          lightingSettings.preset === 'cosmic'
            ? '#070b19'
            : lightingSettings.preset === 'twilight'
              ? '#0f172a'
              : lightingSettings.preset === 'golden_hour'
                ? '#7dd3fc'
                : themeCfg.skyColor;
        const fogHex =
          lightingSettings.preset === 'cosmic'
            ? '#1e1b4b'
            : lightingSettings.preset === 'twilight'
              ? '#1e293b'
              : lightingSettings.preset === 'golden_hour'
                ? '#fed7aa'
                : themeCfg.fogColor;

        scene.background = new THREE.Color(skyHex);
        scene.fog = new THREE.FogExp2(fogHex, 0.0058);

        const sunRad = (lightingSettings.sunAzimuthDeg * Math.PI) / 180;
        keyLight.position.set(Math.cos(sunRad) * 28, 28, Math.sin(sunRad) * 28);
        const intMult = Math.max(0.55, Math.min(1.85, lightingSettings.intensity));

        if (lightingSettings.preset === 'cosmic' || curMap.theme === 'space') {
          scene.environmentIntensity = 0.14;
          hemiLight.color.setHex(0x818cf8);
          hemiLight.groundColor.setHex(0x134e4a);
          hemiLight.intensity = 0.62 * intMult;
          keyLight.color.setHex(0xfde68a);
          keyLight.intensity = 1.15 * intMult;
        } else if (lightingSettings.preset === 'twilight' || curMap.theme === 'lantern_village' || curMap.theme === 'city') {
          scene.environmentIntensity = 0.16;
          hemiLight.color.setHex(0x5eead4);
          hemiLight.groundColor.setHex(0x1c1917);
          hemiLight.intensity = 0.65 * intMult;
          keyLight.color.setHex(0xfdba74);
          keyLight.intensity = 1.25 * intMult;
        } else if (lightingSettings.preset === 'golden_hour') {
          scene.environmentIntensity = 0.2;
          hemiLight.color.setHex(0xfef3c7);
          hemiLight.groundColor.setHex(0x65a30d);
          hemiLight.intensity = 0.78 * intMult;
          keyLight.color.setHex(0xffedd5);
          keyLight.intensity = 1.42 * intMult;
        } else {
          scene.environmentIntensity = 0.2;
          hemiLight.color.setHex(0xe0f2fe);
          hemiLight.groundColor.setHex(0x3f6212);
          hemiLight.intensity = 0.78 * intMult;
          keyLight.color.setHex(0xfffbeb);
          keyLight.intensity = 1.38 * intMult;
        }

        const toonGradMap = createToonGradientMap();
        const outlineMat = new THREE.MeshBasicMaterial({
          color: 0x1e1b18,
          side: THREE.BackSide,
          transparent: true,
          opacity: 0.16,
        });
        disposables.push(toonGradMap, outlineMat);

        const maxAniso = renderer.capabilities.getMaxAnisotropy();
        trackCoords = generateTrackCoordinates(curMap.tileCount, curMap.trackShape, {
          tileSpacing: pathSettings.tileSpacing,
          elevation: pathSettings.elevation,
        });

        buildRealisticEnvironment(
          scene,
          boardGroup,
          curMap.theme,
          curMap.accentColor || themeCfg.accentColor,
          curMap.decorDensity,
          environmentImageUrl,
          environmentSettings,
          terrainSettings,
          lightingSettings,
          trackCoords,
          maxAniso,
          isSoftwareGl,
          disposables,
          animatedRefs,
          toonGradMap,
          outlineMat,
          () => requestRender(),
        );

        // Grounded Stylized Cartoon Path Ribbon
        const roadKind: PbrSurfaceKind =
          pathSettings.materialFinish === 'wood'
            ? 'wood'
            : pathSettings.materialFinish === 'sandstone'
              ? 'sandstone'
              : pathSettings.materialFinish === 'moss'
                ? 'grass'
                : pathSettings.materialFinish === 'cyber'
                  ? 'cyber'
                  : 'cobble';

        const roadPainted = createPbrSurfacePair(
          roadKind,
          curMap.primaryColor || '#94a3b8',
          '#f1f5f9',
          maxAniso,
          16,
        );
        const curvePts = trackCoords.map((c) => new THREE.Vector3(c.x, c.y + 0.04, c.z));
        const curve = new THREE.CatmullRomCurve3(curvePts);
        const tubeRadius = 0.45 * Math.max(0.6, Math.min(1.8, pathSettings.width));
        const tubeGeo = new THREE.TubeGeometry(
          curve,
          Math.max(48, curMap.tileCount * 3),
          tubeRadius,
          8,
          false,
        );
        const pos = tubeGeo.attributes.position;
        for (let i = 0; i < pos.count; i++) {
          const sampleT = Math.min(1, Math.floor(i / 9) / Math.max(48, curMap.tileCount * 3));
          const cy = curve.getPointAt(sampleT).y;
          pos.setY(i, cy + (pos.getY(i) - cy) * 0.24);
        }
        tubeGeo.computeVertexNormals();

        const tubeMat = new THREE.MeshToonMaterial({
          map: roadPainted.map,
          gradientMap: toonGradMap,
        });
        const tubeMesh = new THREE.Mesh(tubeGeo, tubeMat);
        tubeMesh.receiveShadow = true;
        boardGroup.add(tubeMesh);
        disposables.push(
          roadPainted.map,
          roadPainted.normalMap,
          roadPainted.roughnessMap,
          tubeGeo,
          tubeMat,
        );

        // Cel-Shaded Rounded Cartoon Tiles + Ink Outlines + Numbered Comic Faces
        const tScale = Math.max(0.75, Math.min(1.35, tileSettings.tileSize));
        const tileWidth = 1.62 * tScale;
        const tileBodyHeight = 0.22;
        tileTopOffset = tileBodyHeight + 0.122;

        const tileGeo = createRoundedTileGeometry(tileWidth, tileBodyHeight);
        const facePlaneGeo = new THREE.PlaneGeometry(tileWidth * 0.9, tileWidth * 0.9);
        facePlaneGeo.rotateX(-Math.PI / 2);
        const tileShadowTex = createContactShadowTexture();
        const tileShadowGeo = new THREE.PlaneGeometry(tileWidth * 1.45, tileWidth * 1.45);
        tileShadowGeo.rotateX(-Math.PI / 2);
        const tileShadowMat = new THREE.MeshBasicMaterial({
          map: tileShadowTex,
          transparent: true,
          opacity: 0.36,
          depthWrite: false,
        });
        const tileShadows = new THREE.InstancedMesh(tileShadowGeo, tileShadowMat, trackCoords.length);
        const _tMat4 = new THREE.Matrix4();
        for (let i = 0; i < trackCoords.length; i++) {
          const tc = trackCoords[i];
          _tMat4.makeTranslation(tc.x, tc.y + 0.012, tc.z);
          tileShadows.setMatrixAt(i, _tMat4);
        }
        tileShadows.computeBoundingSphere();
        boardGroup.add(tileShadows);

        const pillarGeo = new THREE.CylinderGeometry(0.11, 0.14, 1.0, 8);
        const crystalGeo = new THREE.OctahedronGeometry(0.24 * tScale, 0);
        const crystalPlinthGeo = new THREE.CylinderGeometry(0.2, 0.26, 0.25, 8);
        disposables.push(
          tileGeo,
          facePlaneGeo,
          tileShadowTex,
          tileShadowGeo,
          tileShadowMat,
          pillarGeo,
          crystalGeo,
          crystalPlinthGeo,
        );

        const timberPostMat = new THREE.MeshToonMaterial({
          color: 0x6b3e22,
          gradientMap: toonGradMap,
        });
        disposables.push(timberPostMat);

        for (let i = 0; i < trackCoords.length; i++) {
          const c = trackCoords[i];
          const special = curMap.specialTiles.find((s) => s.tileIndex === i);
          const isStart = i === 0;
          const isFinish = i === curMap.tileCount;

          const baseTileHex = isStart
            ? '#10b981'
            : isFinish
              ? '#f59e0b'
              : special && special.type !== 'normal'
                ? SPECIAL_COLORS[special.type]
                : tileSettings.tileStyle === 'wooden_plank'
                  ? '#deb887'
                  : tileSettings.tileStyle === 'emerald_pad'
                    ? '#d1fae5'
                    : tileSettings.tileStyle === 'neon_plate'
                      ? '#1e293b'
                      : themeCfg.tileColor;

          const textColor =
            isStart ||
            isFinish ||
            (special && special.type !== 'normal') ||
            tileSettings.tileStyle === 'neon_plate'
              ? '#ffffff'
              : '#0f172a';
          const borderHex =
            tileSettings.tileStyle === 'neon_plate'
              ? '#38bdf8'
              : isStart || isFinish
                ? 'rgba(255,255,255,0.68)'
                : 'rgba(15,23,42,0.34)';

          const mainLabel = isStart ? 'MULAI' : isFinish ? 'FINIS' : String(i);
          const subLabel =
            !isStart && !isFinish && special && special.type !== 'normal'
              ? special.label || SPECIAL_SHORT_LABELS[special.type]
              : '';

          const faceTex = createTileFaceTexture(
            mainLabel,
            subLabel,
            baseTileHex,
            textColor,
            borderHex,
            isStart ? 'start' : isFinish ? 'finish' : special?.type ?? 'normal',
            maxAniso,
          );
          const rimMat = new THREE.MeshToonMaterial({
            color: new THREE.Color(baseTileHex),
            gradientMap: toonGradMap,
          });
          const faceMat = new THREE.MeshToonMaterial({
            map: faceTex,
            color: 0xffffff,
            gradientMap: toonGradMap,
          });

          const tileMesh = new THREE.Mesh(tileGeo, rimMat);
          tileMesh.position.set(c.x, c.y + 0.055, c.z);
          tileMesh.rotation.y = c.angle;
          tileMesh.receiveShadow = true;
          tileMesh.castShadow = !isSoftwareGl;
          attachInkOutline(tileMesh, 0.032, outlineMat);

          const faceMesh = new THREE.Mesh(facePlaneGeo, faceMat);
          faceMesh.position.set(c.x, c.y + tileTopOffset + 0.002, c.z);
          faceMesh.rotation.y = c.angle;
          faceMesh.receiveShadow = true;

          boardGroup.add(tileMesh, faceMesh);
          disposables.push(faceTex, rimMat, faceMat);

          if (curMap.theme !== 'space') {
            const groundY = terrainHeightAt(
              c.x,
              c.z,
              curMap.theme,
              terrainSettings.relief,
              trackCoords,
            );
            const gap = c.y - groundY;
            if (gap > 0.28) {
              const post = new THREE.Mesh(pillarGeo, timberPostMat);
              post.scale.set(1, gap, 1);
              post.position.set(c.x, groundY + gap * 0.5, c.z);
              boardGroup.add(post);
            }
          }

          if (
            tileSettings.showDecorations &&
            special &&
            special.type !== 'normal' &&
            !isStart &&
            !isFinish
          ) {
            const sideAng = c.angle + Math.PI / 2;
            const offsetDist = tileWidth * 0.66;
            const bx = c.x + Math.sin(sideAng) * offsetDist;
            const bz = c.z + Math.cos(sideAng) * offsetDist;
            const beaconCol = new THREE.Color(SPECIAL_COLORS[special.type]);
            const crystalMat = new THREE.MeshToonMaterial({
              color: beaconCol,
              emissive: beaconCol,
              emissiveIntensity: 0.45,
              gradientMap: toonGradMap,
            });
            const plinth = new THREE.Mesh(crystalPlinthGeo, rimMat);
            plinth.position.set(bx, c.y + 0.12, bz);
            attachInkOutline(plinth, 0.05, outlineMat);
            const crystal = new THREE.Mesh(crystalGeo, crystalMat);
            crystal.position.set(bx, c.y + 0.45 * tScale, bz);
            attachInkOutline(crystal, 0.07, outlineMat);
            boardGroup.add(plinth, crystal);
            disposables.push(crystalMat);
          }
        }

        if (trackCoords.length >= 2) {
          const startC = trackCoords[0];
          const startArch = buildGateArch(
            'START',
            0x047857,
            0x10b981,
            maxAniso,
            toonGradMap,
            outlineMat,
            disposables,
          );
          startArch.position.set(startC.x, startC.y + 0.05, startC.z);
          startArch.rotation.y = startC.angle;
          boardGroup.add(startArch);

          const finC = trackCoords[trackCoords.length - 1];
          const finArch = buildGateArch(
            'FINIS',
            0xb45309,
            0xf59e0b,
            maxAniso,
            toonGradMap,
            outlineMat,
            disposables,
          );
          finArch.position.set(finC.x, finC.y + 0.05, finC.z);
          finArch.rotation.y = finC.angle;
          boardGroup.add(finArch);
        }

        cameraDirty = true;
        syncPawns();
      }

      function getTileWorldPos(
        tileIndex: number,
        slotOffsetIndex: number,
        totalOnTile: number,
      ): THREE.Vector3 {
        const clamped = Math.max(0, Math.min(trackCoords.length - 1, tileIndex));
        const c = trackCoords[clamped] ?? { x: 0, y: 0, z: 0 };
        let ox = 0;
        let oz = 0;
        if (totalOnTile > 1) {
          const ang = (slotOffsetIndex / totalOnTile) * Math.PI * 2;
          ox = Math.cos(ang) * 0.46;
          oz = Math.sin(ang) * 0.46;
        }
        return new THREE.Vector3(c.x + ox, c.y + tileTopOffset + 0.01, c.z + oz);
      }

      function syncPawns() {
        const list = playersRef.current;
        const activeIds = new Set(list.map((p) => p.id));

        for (const [id, st] of pawnStates.entries()) {
          if (!activeIds.has(id)) {
            pawnsGroup.remove(st.group);
            for (const d of st.disposables) d.dispose();
            pawnStates.delete(id);
          }
        }

        const byTile = new Map<number, RoomPlayer[]>();
        for (const p of list) {
          const arr = byTile.get(p.position) ?? [];
          arr.push(p);
          byTile.set(p.position, arr);
        }

        const moodSummary: Record<string, string> = {};
        const posSummary: Record<string, number> = {};

        for (const p of list) {
          const peers = byTile.get(p.position) ?? [p];
          const slotIdx = peers.findIndex((x) => x.id === p.id);
          const target = getTileWorldPos(p.position, slotIdx, peers.length);
          const nextMood: 'neutral' | 'happy' | 'sad' =
            p.lastOutcome === 'correct'
              ? 'happy'
              : p.lastOutcome === 'wrong'
                ? 'sad'
                : 'neutral';
          moodSummary[p.id] = nextMood;
          posSummary[p.id] = p.position;

          const existing = pawnStates.get(p.id);
          if (!existing) {
            const pDisposables: Array<{ dispose: () => void }> = [];
            const { group, expr } = buildAvatarPawnGroup(
              p,
              pawnToonGradMap,
              pawnOutlineMat,
              pDisposables,
            );
            applyPawnMood(expr, nextMood);
            group.position.copy(target);
            pawnsGroup.add(group);
            pawnStates.set(p.id, {
              group,
              expr,
              tileIndex: p.position,
              mood: nextMood,
              isSteppingBack: false,
              currentPos: target.clone(),
              targetPos: target.clone(),
              waypointQueue: [],
              reactionTimer: 0,
              disposables: pDisposables,
            });
          } else {
            const prevTile = existing.tileIndex;
            const prevMood = existing.mood;
            existing.mood = nextMood;
            applyPawnMood(existing.expr, nextMood);

            if (p.position !== prevTile) {
              // Step tile-by-tile along the track so forward and backward hops follow the board path
              const queue: THREE.Vector3[] = [];
              const dir = p.position > prevTile ? 1 : -1;
              const maxSteps = Math.min(8, Math.abs(p.position - prevTile));
              if (maxSteps > 1 && trackCoords.length > 0) {
                for (let step = 1; step < maxSteps; step++) {
                  const midIdx = prevTile + dir * step;
                  queue.push(getTileWorldPos(midIdx, slotIdx, peers.length));
                }
              }
              queue.push(target.clone());
              existing.isSteppingBack = p.position < prevTile;
              existing.waypointQueue = queue;
              existing.targetPos.copy(queue.shift()!);
              existing.tileIndex = p.position;
              existing.reactionTimer = 1.05;
            } else {
              existing.isSteppingBack = false;
              existing.targetPos.copy(target);
              if (nextMood !== prevMood && nextMood !== 'neutral') {
                // Even if clamped at Petak #0 on a wrong answer, trigger visible stumble/celebration
                existing.reactionTimer = 1.05;
              }
            }
          }
        }

        if (mountRef.current) {
          mountRef.current.dataset.pawnPositions = JSON.stringify(posSummary);
          mountRef.current.dataset.pawnMoods = JSON.stringify(moodSummary);
        }
        requestRender();
      }

      let frameId = 0;
      let renderBusy = false;
      let renderDirty = false;
      let lastTime = performance.now();
      let orbitAngle = 0.65;

      function afterDraw(fastNext: boolean, cb: () => void) {
        const gl = renderer.getContext() as WebGL2RenderingContext;
        const idleDelay = fastNext ? 4 : 60;
        if (gl && typeof gl.fenceSync === 'function') {
          const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
          gl.flush();
          let polls = 0;
          const poll = () => {
            polls += 1;
            const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
            if (state === gl.UNSIGNALED && polls < 20) {
              frameId = window.setTimeout(poll, 5);
            } else {
              if (sync) gl.deleteSync(sync);
              frameId = window.setTimeout(cb, renderDirty ? 0 : idleDelay);
            }
          };
          frameId = window.setTimeout(poll, 5);
        } else {
          frameId = window.setTimeout(cb, renderDirty ? 0 : idleDelay);
        }
      }

      function stepAndDraw() {
        const now = performance.now();
        const rawDt = Math.max(0.001, (now - lastTime) / 1000);
        const dt = Math.min(0.05, rawDt);
        const moveDt = Math.min(0.16, Math.max(0.016, rawDt));
        lastTime = now;
        const elapsedSec = now * 0.001;

        let needsMoreFrames = false;

        if (!isSoftwareGl) {
          for (let i = 0; i < animatedRefs.clouds.length; i++) {
            animatedRefs.clouds[i].position.x += Math.sin(elapsedSec * 0.15 + i) * dt * 0.18;
          }
          for (let i = 0; i < animatedRefs.waterTextures.length; i++) {
            animatedRefs.waterTextures[i].offset.x = (elapsedSec * 0.045) % 1;
            animatedRefs.waterTextures[i].offset.y = (elapsedSec * 0.022) % 1;
          }
          if (animatedRefs.waterfallTex) {
            animatedRefs.waterfallTex.offset.y = -(elapsedSec * 0.65) % 1;
          }
          for (let i = 0; i < animatedRefs.palmCrowns.length; i++) {
            animatedRefs.palmCrowns[i].rotation.z =
              Math.sin(elapsedSec * 1.1 + i * 0.9) * 0.045;
          }
          for (let i = 0; i < animatedRefs.planetRings.length; i++) {
            animatedRefs.planetRings[i].rotation.z += dt * 0.14;
          }
          if (animatedRefs.ambientParticles) {
            animatedRefs.ambientParticles.rotation.y += dt * 0.035;
          }
        }

        const stationaryPawns: Array<{
          group: THREE.Group;
          x: number;
          z: number;
        }> = [];

        for (const st of pawnStates.values()) {
          const dist = st.currentPos.distanceTo(st.targetPos);
          if (dist > 0.07) {
            needsMoreFrames = true;
            const alpha = 1 - Math.exp(-18 * moveDt);
            st.currentPos.lerp(st.targetPos, alpha);
            const hopY = Math.sin(Math.min(1, dist / 1.8) * Math.PI) * 0.85;
            st.group.position.set(st.currentPos.x, st.currentPos.y + hopY, st.currentPos.z);
            if (st.isSteppingBack) {
              stationaryPawns.push({
                group: st.group,
                x: st.currentPos.x,
                z: st.currentPos.z,
              });
            } else {
              _scratchVec.subVectors(st.targetPos, st.currentPos);
              if (_scratchVec.lengthSq() > 0.001) {
                st.group.rotation.y = Math.atan2(_scratchVec.x, _scratchVec.z);
              }
            }
          } else if (st.waypointQueue.length > 0) {
            needsMoreFrames = true;
            st.currentPos.copy(st.targetPos);
            st.group.position.copy(st.currentPos);
            st.targetPos.copy(st.waypointQueue.shift()!);
          } else {
            st.isSteppingBack = false;
            st.currentPos.copy(st.targetPos);
            let extraY = 0;
            let recoilZ = 0;
            if (st.reactionTimer > 0) {
              st.reactionTimer = Math.max(0, st.reactionTimer - moveDt);
              if (st.reactionTimer > 0.01) {
                needsMoreFrames = true;
              }
              const phase = (1.05 - st.reactionTimer) * Math.PI * 3.8;
              if (st.mood === 'happy') {
                extraY = Math.abs(Math.sin(phase)) * 0.36;
                st.expr.headGroup.rotation.x = -0.1;
                st.expr.headGroup.rotation.z = Math.sin(phase * 1.4) * 0.12;
                st.expr.happyHalo.rotation.z = elapsedSec * 2.5;
              } else if (st.mood === 'sad') {
                recoilZ = -Math.sin(Math.min(1, st.reactionTimer) * Math.PI) * 0.32;
                st.expr.headGroup.rotation.x = 0.24;
                st.expr.headGroup.rotation.z = Math.sin(phase * 1.8) * 0.16;
                st.expr.sadBadge.position.y = 0.44 + Math.sin(phase * 1.6) * 0.06;
              } else {
                st.expr.headGroup.rotation.set(0, 0, 0);
              }
            } else {
              st.expr.headGroup.rotation.x = st.mood === 'sad' ? 0.16 : 0;
              st.expr.headGroup.rotation.z = 0;
              if (st.mood === 'happy') {
                st.expr.happyHalo.rotation.z = elapsedSec * 2.2;
              } else if (st.mood === 'sad') {
                st.expr.sadBadge.position.y = 0.44;
              }
            }
            st.group.position.set(
              st.targetPos.x,
              st.targetPos.y + extraY,
              st.targetPos.z + recoilZ,
            );
            stationaryPawns.push({
              group: st.group,
              x: st.targetPos.x,
              z: st.targetPos.z,
            });
          }
        }

        const camSettings = resolveMapSettings(mapRef.current).cameraSettings;
        const effectivePreset: CameraPreset = presetPropRef.current ?? camSettings.anglePreset;
        const effectiveZoom = Math.max(
          0.55,
          Math.min(1.9, zoomPropRef.current ?? camSettings.zoom ?? 1),
        );

        if (autoOrbitRef.current && !userInteracting && !isSoftwareGl) {
          orbitAngle += dt * 0.13;
          const dist = camSettings.distance * effectiveZoom;
          camera.position.set(
            Math.cos(orbitAngle) * dist * 0.85,
            dist * 0.56,
            Math.sin(orbitAngle) * dist * 0.85,
          );
          controls.target.set(0, 1.1, 0);
          needsMoreFrames = true;
        } else if ((!userInteracting && effectivePreset !== 'free') || cameraDirty) {
          const focusId = focusPlayerIdRef.current;
          const focusPawn = focusId ? pawnStates.get(focusId) : undefined;

          if (effectivePreset === 'follow' && focusPawn) {
            _targetLookAt.set(
              focusPawn.group.position.x,
              focusPawn.group.position.y + 0.85,
              focusPawn.group.position.z,
            );
            _targetCamPos.set(
              focusPawn.group.position.x + 5.6 * effectiveZoom,
              focusPawn.group.position.y + 5.2 * effectiveZoom,
              focusPawn.group.position.z + 8.2 * effectiveZoom,
            );
          } else if (effectivePreset === 'overview') {
            _targetLookAt.set(0, 0.5, 0);
            _targetCamPos.set(0, 34 * effectiveZoom, 21 * effectiveZoom);
          } else {
            const az = (camSettings.azimuthDeg * Math.PI) / 180;
            const pol = (Math.max(18, Math.min(78, camSettings.polarDeg)) * Math.PI) / 180;
            const rad = camSettings.distance * effectiveZoom;
            _targetLookAt.set(0, 1.45, -2.0);
            _targetCamPos.set(
              Math.sin(pol) * Math.sin(az) * rad,
              Math.cos(pol) * rad,
              Math.sin(pol) * Math.cos(az) * rad,
            );
          }

          const camDist = camera.position.distanceTo(_targetCamPos);
          const lookDist = controls.target.distanceTo(_targetLookAt);
          if (isSoftwareGl && cameraDirty) {
            camera.position.copy(_targetCamPos);
            controls.target.copy(_targetLookAt);
            cameraDirty = false;
          } else if (camDist > 0.08 || lookDist > 0.08) {
            needsMoreFrames = true;
            const k = 1 - Math.exp(-10 * moveDt);
            camera.position.lerp(_targetCamPos, k);
            controls.target.lerp(_targetLookAt, k);
          } else {
            cameraDirty = false;
          }
        }

        // Orient stationary and backward-stepping pawns toward the updated camera so 3D expressions stay legible
        for (const item of stationaryPawns) {
          item.group.rotation.y = Math.atan2(
            camera.position.x - item.x,
            camera.position.z - item.z,
          );
        }

        suppressControlsChange = true;
        controls.update();
        suppressControlsChange = false;
        renderer.render(scene, camera);
        if (mountRef.current) {
          mountRef.current.dataset.renderedTheme = mapRef.current.theme;
          mountRef.current.dataset.renderedShape = mapRef.current.trackShape;
        }

        const done = () => {
          renderBusy = false;
          if (renderDirty || needsMoreFrames) {
            requestRender();
          }
        };
        if (isSoftwareGl) afterDraw(needsMoreFrames, done);
        else done();
      }

      function requestRender() {
        if (renderBusy) {
          renderDirty = true;
          return;
        }
        renderBusy = true;
        renderDirty = false;
        frameId = requestAnimationFrame(stepAndDraw);
      }

      requestRenderRef.current = requestRender;
      rebuildBoardRef.current = rebuildBoard;
      syncPawnsRef.current = syncPawns;
      resetCameraRef.current = () => {
        userInteracting = false;
        cameraDirty = true;
        requestRender();
      };

      lastMapSigRef.current = JSON.stringify(mapRef.current);
      rebuildBoard();
      if (!isSoftwareGl) {
        renderer.compile(scene, camera);
      }
      requestRender();

      const resizeObserver = new ResizeObserver(() => {
        if (!container) return;
        const w = Math.max(300, container.clientWidth);
        const h = Math.max(240, container.clientHeight);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
        requestRender();
      });
      resizeObserver.observe(container);

      return () => {
        resizeObserver.disconnect();
        cancelAnimationFrame(frameId);
        clearTimeout(frameId);
        renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
        clearBoardGroup();
        for (const st of pawnStates.values()) {
          for (const d of st.disposables) d.dispose();
        }
        pawnStates.clear();
        pawnToonGradMap.dispose();
        pawnOutlineMat.dispose();
        envRt.dispose();
        controls.dispose();
        renderer.dispose();
      };
    }, []);

    useEffect(() => {
      const nextSig = JSON.stringify(map);
      if (lastMapSigRef.current === nextSig) return;
      lastMapSigRef.current = nextSig;
      rebuildBoardRef.current?.();
      requestRenderRef.current?.();
    }, [map]);

    useEffect(() => {
      syncPawnsRef.current?.();
      requestRenderRef.current?.();
    }, [players]);

    useEffect(() => {
      requestRenderRef.current?.();
    }, [cameraPreset, zoomScale, focusPlayerId, autoOrbit]);

    useEffect(() => {
      if (resetSignal > 0) {
        resetCameraRef.current?.();
      }
    }, [resetSignal]);

    if (webglFailed) {
      return (
        <div
          className={`${heightClass} flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-900 p-6 text-center`}
        >
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Mode 3D WebGL tidak didukung perangkat ini. Silakan gunakan Mode Papan 2D.
          </p>
        </div>
      );
    }

    return (
      <div
        ref={mountRef}
        data-testid="board-3d-canvas"
        className={`w-full ${heightClass} rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-sky-100 relative`}
      />
    );
  },
);
