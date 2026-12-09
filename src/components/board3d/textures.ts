import * as THREE from 'three';
import type { GameMapTheme, SpecialTileType } from '../../shared/types';

export type PbrSurfaceKind =
  | 'grass'
  | 'sandstone'
  | 'cobble'
  | 'brick'
  | 'water'
  | 'shingle'
  | 'wood'
  | 'sand'
  | 'cyber';

export interface PbrTextureSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

const envTextureCache = new Map<string, THREE.Texture>();
const textureLoader = new THREE.TextureLoader();

function hash2d(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function maxAnisoClamp(val: number): number {
  return Math.max(1, val || 1);
}

/**
 * 4-step cel-shaded DataTexture gradientMap for MeshToonMaterial so 3D geometry renders with
 * vibrant 2D stylized cartoon art shading bands instead of muddy plastic gradients.
 */
export function createToonGradientMap(): THREE.DataTexture {
  const bands = new Uint8Array([118, 162, 204, 234, 255]);
  const tex = new THREE.DataTexture(bands, 5, 1, THREE.RedFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Loads and caches environment backdrop images with SRGBColorSpace and seamless horizontal mirror
 * support so uploaded 2D stylized cartoon art wraps cleanly around the 3D arena horizon.
 */
export function loadEnvironmentImageTexture(
  url: string,
  maxAnisotropy: number,
  onReady: (tex: THREE.Texture) => void,
  horizonCropBottomRatio = 1.0,
  cropMargins?: { left?: number; right?: number; top?: number },
): void {
  if (!url) return;
  const leftR = cropMargins?.left ?? 0;
  const rightR = cropMargins?.right ?? 1;
  const topR = cropMargins?.top ?? 0;
  const cacheKey = `${url}::crop=${topR.toFixed(2)}-${horizonCropBottomRatio.toFixed(2)}-${leftR.toFixed(2)}-${rightR.toFixed(2)}`;
  const cached = envTextureCache.get(cacheKey);
  if (cached) {
    cached.anisotropy = maxAnisoClamp(maxAnisotropy);
    onReady(cached);
    return;
  }

  textureLoader.load(
    url,
    (rawTex) => {
      let finalTex: THREE.Texture = rawTex;
      const img = rawTex.image as HTMLImageElement | undefined;
      const needsCrop =
        img &&
        img.width > 0 &&
        img.height > 0 &&
        (horizonCropBottomRatio < 0.99 || leftR > 0.01 || rightR < 0.99 || topR > 0.01);
      if (needsCrop && img) {
        const sx = Math.round(img.width * leftR);
        const sy = Math.round(img.height * topR);
        const sw = Math.max(64, Math.round(img.width * (rightR - leftR)));
        const sh = Math.max(64, Math.round(img.height * (horizonCropBottomRatio - topR)));
        const canvas = document.createElement('canvas');
        canvas.width = Math.min(1024, sw);
        canvas.height = Math.max(256, Math.round((sh / sw) * canvas.width));
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
          const croppedTex = new THREE.CanvasTexture(canvas);
          rawTex.dispose();
          finalTex = croppedTex;
        }
      }

      finalTex.colorSpace = THREE.SRGBColorSpace;
      finalTex.wrapS = THREE.MirroredRepeatWrapping;
      finalTex.wrapT = THREE.ClampToEdgeWrapping;
      finalTex.anisotropy = maxAnisoClamp(maxAnisotropy);
      finalTex.needsUpdate = true;
      envTextureCache.set(cacheKey, finalTex);
      onReady(finalTex);
    },
    undefined,
    () => {
      // Graceful fallback handled by sky dome + terrain
    },
  );
}

/**
 * Converts a height canvas into a clean tangent-space normal map (used selectively where relief helps).
 */
function buildNormalMapFromHeightCanvas(
  heightCanvas: HTMLCanvasElement,
  strength: number,
  repeat: number,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const size = heightCanvas.width;
  const hCtx = heightCanvas.getContext('2d')!;
  const src = hCtx.getImageData(0, 0, size, size).data;

  const normalCanvas = document.createElement('canvas');
  normalCanvas.width = size;
  normalCanvas.height = size;
  const nCtx = normalCanvas.getContext('2d')!;
  const out = nCtx.createImageData(size, size);
  const dst = out.data;

  const sample = (x: number, y: number) => {
    const wx = ((x % size) + size) % size;
    const wy = ((y % size) + size) % size;
    return src[(wy * size + wx) * 4] / 255;
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const dz = 1.0;
      const invLen = 1 / Math.hypot(dx, dy, dz);

      const idx = (y * size + x) * 4;
      dst[idx] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      dst[idx + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
      dst[idx + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      dst[idx + 3] = 255;
    }
  }
  nCtx.putImageData(out, 0, 0);

  const tex = new THREE.CanvasTexture(normalCanvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  tex.anisotropy = maxAnisoClamp(maxAnisotropy);
  return tex;
}

/**
 * Generates hand-painted 2D stylized cartoon art surface textures (crisp brushstrokes, ink joints,
 * painterly grass blades, cel-shaded wood planks, and cartoon rock strata) plus paired maps.
 */
export function createPbrSurfacePair(
  kind: PbrSurfaceKind,
  baseHex: string,
  accentHex: string,
  maxAnisotropy: number,
  repeat = 8,
): PbrTextureSet {
  const size = 512;
  const colorCanvas = document.createElement('canvas');
  const heightCanvas = document.createElement('canvas');
  const roughCanvas = document.createElement('canvas');
  colorCanvas.width = heightCanvas.width = roughCanvas.width = size;
  colorCanvas.height = heightCanvas.height = roughCanvas.height = size;

  const cCtx = colorCanvas.getContext('2d')!;
  const hCtx = heightCanvas.getContext('2d')!;
  const rCtx = roughCanvas.getContext('2d')!;

  cCtx.fillStyle = baseHex;
  cCtx.fillRect(0, 0, size, size);
  hCtx.fillStyle = '#808080';
  hCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = kind === 'water' ? '#242424' : '#dedede';
  rCtx.fillRect(0, 0, size, size);

  let normalStrength = 1.8;

  if (kind === 'grass') {
    normalStrength = 1.3;
    // Soft broad painterly meadow patches (clean cartoon brush blocks, no muddy noise)
    for (let p = 0; p < 55; p++) {
      const px = hash2d(p, 19.3) * size;
      const py = hash2d(p, 23.7) * size;
      const rx = 24 + hash2d(p, 2.1) * 44;
      const ry = 14 + hash2d(p, 6.7) * 26;
      cCtx.fillStyle =
        p % 3 === 0
          ? 'rgba(217, 249, 157, 0.24)'
          : p % 3 === 1
            ? 'rgba(22, 101, 52, 0.16)'
            : 'rgba(132, 204, 22, 0.18)';
      cCtx.beginPath();
      cCtx.ellipse(px, py, rx, ry, hash2d(p, 3.1) * Math.PI, 0, Math.PI * 2);
      cCtx.fill();
    }
    // Crisp hand-inked stylized grass blade tufts
    for (let i = 0; i < 420; i++) {
      const x = hash2d(i, 1.3) * size;
      const y = hash2d(i, 7.9) * size;
      const h = 10 + hash2d(i, 3.7) * 14;
      cCtx.strokeStyle = i % 3 === 0 ? 'rgba(236, 252, 203, 0.45)' : accentHex;
      cCtx.lineWidth = 2.6;
      cCtx.lineCap = 'round';
      cCtx.beginPath();
      cCtx.moveTo(x, y);
      cCtx.quadraticCurveTo(x - 3, y - h * 0.6, x - 6, y - h);
      cCtx.moveTo(x, y);
      cCtx.quadraticCurveTo(x + 3, y - h * 0.6, x + 5, y - h * 0.9);
      cCtx.stroke();

      hCtx.strokeStyle = '#b4b4b4';
      hCtx.lineWidth = 2.4;
      hCtx.beginPath();
      hCtx.moveTo(x, y);
      hCtx.lineTo(x + 2, y - h);
      hCtx.stroke();
    }
  } else if (kind === 'sand') {
    normalStrength = 1.25;
    // Bold stylized cartoon beach sand ribbons & smooth warm pebbles
    for (let y = 0; y < size; y += 28) {
      cCtx.strokeStyle = y % 56 === 0 ? 'rgba(255,252,235,0.42)' : 'rgba(180,126,68,0.22)';
      cCtx.lineWidth = 9;
      cCtx.lineCap = 'round';
      cCtx.beginPath();
      for (let x = 0; x <= size; x += 32) {
        const wy = y + Math.sin((x / size) * Math.PI * 4 + y * 0.04) * 6;
        if (x === 0) cCtx.moveTo(x, wy);
        else cCtx.lineTo(x, wy);
      }
      cCtx.stroke();
    }
    for (let p = 0; p < 48; p++) {
      const px = hash2d(p, 11.1) * size;
      const py = hash2d(p, 13.7) * size;
      const r = 3 + hash2d(p, 4.4) * 6;
      cCtx.fillStyle = p % 2 === 0 ? accentHex : '#a16207';
      cCtx.strokeStyle = 'rgba(69, 26, 3, 0.55)';
      cCtx.lineWidth = 1.5;
      cCtx.beginPath();
      cCtx.ellipse(px, py, r * 1.35, r * 0.85, hash2d(p, 8.2), 0, Math.PI * 2);
      cCtx.fill();
      cCtx.stroke();
    }
  } else if (kind === 'sandstone') {
    normalStrength = 2.1;
    // Cel-shaded stepped rock strata bands + dark ink fracture lines like canyon_citadel & jungle cliffs
    for (let y = 0; y < size; y += 44) {
      const h = 24 + Math.floor(hash2d(y, 2.1) * 14);
      cCtx.fillStyle = y % 88 === 0 ? accentHex : 'rgba(255, 224, 178, 0.24)';
      cCtx.fillRect(0, y, size, h);

      // Dark cartoon ink rock stratum seam
      cCtx.strokeStyle = 'rgba(42, 18, 8, 0.65)';
      cCtx.lineWidth = 3.5;
      cCtx.beginPath();
      cCtx.moveTo(0, y + h);
      for (let x = 0; x <= size; x += 32) {
        cCtx.lineTo(x, y + h + Math.sin(x * 0.05 + y) * 3.5);
      }
      cCtx.stroke();

      // Sunlit rim highlight just beneath stratum
      cCtx.strokeStyle = 'rgba(255, 240, 210, 0.36)';
      cCtx.lineWidth = 2.5;
      cCtx.beginPath();
      cCtx.moveTo(0, y + 3);
      cCtx.lineTo(size, y + 3);
      cCtx.stroke();

      hCtx.fillStyle = y % 88 === 0 ? '#686868' : '#b8b8b8';
      hCtx.fillRect(0, y, size, h);
    }
    // Crisp angled cartoon rock cracks
    cCtx.strokeStyle = 'rgba(35, 14, 6, 0.55)';
    cCtx.lineWidth = 2.5;
    for (let k = 0; k < 28; k++) {
      const kx = hash2d(k, 5.1) * size;
      const ky = hash2d(k, 8.3) * size;
      cCtx.beginPath();
      cCtx.moveTo(kx, ky);
      cCtx.lineTo(kx + (hash2d(k, 2.2) - 0.5) * 26, ky + 18 + hash2d(k, 9.1) * 28);
      cCtx.stroke();
    }
  } else if (kind === 'cobble' || kind === 'brick') {
    normalStrength = 2.2;
    const bw = kind === 'brick' ? 76 : 64;
    const bh = kind === 'brick' ? 40 : 52;
    cCtx.fillStyle = '#292524';
    cCtx.fillRect(0, 0, size, size);
    hCtx.fillStyle = '#303030';
    hCtx.fillRect(0, 0, size, size);

    for (let row = 0; row < size / bh + 1; row++) {
      const offset = (row % 2) * (bw / 2);
      for (let col = -1; col < size / bw + 1; col++) {
        const x = col * bw + offset;
        const y = row * bh;
        const jitter = hash2d(row * 19 + col, 4.9);
        const rad = kind === 'cobble' ? 14 : 6;
        cCtx.fillStyle = jitter > 0.62 ? accentHex : baseHex;
        cCtx.beginPath();
        cCtx.roundRect(x + 4, y + 4, bw - 8, bh - 8, rad);
        cCtx.fill();

        // Crisp dark cartoon ink outline around each stone
        cCtx.strokeStyle = 'rgba(24, 24, 27, 0.72)';
        cCtx.lineWidth = 3;
        cCtx.stroke();

        // Bold top highlight arc
        cCtx.fillStyle = 'rgba(255,255,255,0.28)';
        cCtx.beginPath();
        cCtx.roundRect(x + 8, y + 6, bw - 18, 6, 3);
        cCtx.fill();

        const bv = Math.floor(170 + jitter * 65);
        hCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
        hCtx.beginPath();
        hCtx.roundRect(x + 5, y + 5, bw - 10, bh - 10, rad);
        hCtx.fill();
      }
    }
  } else if (kind === 'wood') {
    normalStrength = 1.9;
    for (let y = 0; y < size; y += 64) {
      cCtx.fillStyle = y % 128 === 0 ? baseHex : accentHex;
      cCtx.fillRect(0, y, size, 60);

      // Dark cartoon ink plank gap
      cCtx.fillStyle = '#1f1209';
      cCtx.fillRect(0, y + 59, size, 5);
      // Warm rim highlight on top edge of plank
      cCtx.fillStyle = 'rgba(255,243,214,0.24)';
      cCtx.fillRect(0, y + 2, size, 4);

      // Stylized curved wood-grain ink lines
      cCtx.strokeStyle = 'rgba(42, 20, 8, 0.42)';
      cCtx.lineWidth = 2.2;
      for (let g = 0; g < 6; g++) {
        const gy = y + 12 + g * 8;
        cCtx.beginPath();
        cCtx.moveTo(0, gy);
        cCtx.bezierCurveTo(size * 0.33, gy - 4, size * 0.66, gy + 4, size, gy);
        cCtx.stroke();
      }

      hCtx.fillStyle = '#c8c8c8';
      hCtx.fillRect(0, y, size, 59);
      hCtx.fillStyle = '#242424';
      hCtx.fillRect(0, y + 59, size, 5);
    }
  } else if (kind === 'shingle') {
    normalStrength = 2.1;
    for (let y = 0; y < size; y += 44) {
      const off = ((y / 44) % 2) * 24;
      for (let x = -24; x < size + 24; x += 48) {
        const jitter = hash2d(x, y);
        cCtx.fillStyle = jitter > 0.5 ? accentHex : baseHex;
        cCtx.beginPath();
        cCtx.roundRect(x + off + 2, y + 2, 44, 40, [4, 4, 14, 14]);
        cCtx.fill();
        cCtx.strokeStyle = 'rgba(15, 23, 42, 0.72)';
        cCtx.lineWidth = 3;
        cCtx.stroke();

        cCtx.fillStyle = 'rgba(255,255,255,0.2)';
        cCtx.fillRect(x + off + 7, y + 5, 34, 4);

        const bv = Math.floor(160 + jitter * 70);
        hCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
        hCtx.fillRect(x + off + 4, y + 4, 40, 36);
      }
    }
  } else if (kind === 'water') {
    normalStrength = 1.2;
    // Crisp cel-shaded cartoon water ripples and bright sea-foam highlights
    for (let i = 0; i < 65; i++) {
      const x = hash2d(i, 3.1) * size;
      const y = hash2d(i, 9.7) * size;
      const w = 36 + hash2d(i, 6.2) * 56;
      const h = 7 + hash2d(i, 1.7) * 8;
      cCtx.fillStyle = i % 3 === 0 ? 'rgba(255,255,255,0.48)' : accentHex;
      cCtx.globalAlpha = i % 3 === 0 ? 0.5 : 0.28;
      cCtx.beginPath();
      cCtx.ellipse(x, y, w, h, 0, 0, Math.PI * 2);
      cCtx.fill();

      const gv = Math.floor(125 + hash2d(i, 8.8) * 95);
      hCtx.fillStyle = `rgb(${gv},${gv},${gv})`;
      hCtx.beginPath();
      hCtx.ellipse(x, y, w, h, 0, 0, Math.PI * 2);
      hCtx.fill();
    }
    cCtx.globalAlpha = 1;
  } else if (kind === 'cyber') {
    normalStrength = 1.8;
    cCtx.fillStyle = baseHex;
    cCtx.fillRect(0, 0, size, size);
    cCtx.strokeStyle = accentHex;
    cCtx.globalAlpha = 0.45;
    cCtx.lineWidth = 4;
    for (let p = 0; p < size; p += 64) {
      cCtx.beginPath();
      cCtx.moveTo(p, 0);
      cCtx.lineTo(p, size);
      cCtx.stroke();
      cCtx.beginPath();
      cCtx.moveTo(0, p);
      cCtx.lineTo(size, p);
      cCtx.stroke();

      hCtx.fillStyle = '#404040';
      hCtx.fillRect(p, 0, 4, size);
      hCtx.fillRect(0, p, size, 4);
    }
    cCtx.globalAlpha = 1;
  }

  const configure = (canvas: HTMLCanvasElement, isColor: boolean) => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeat, repeat);
    tex.anisotropy = maxAnisoClamp(maxAnisotropy);
    return tex;
  };

  return {
    map: configure(colorCanvas, true),
    normalMap: buildNormalMapFromHeightCanvas(heightCanvas, normalStrength, repeat, maxAnisotropy),
    roughnessMap: configure(roughCanvas, false),
  };
}

/**
 * Hand-drawn stylized cartoon botanical leaf cluster card with bold dark ink contours and crisp
 * sunlit highlights so storybook trees feel illustrated and dimensional.
 */
export function createFoliageClusterTexture(
  leafMidHex: string,
  leafHighlightHex: string,
  leafShadowHex: string,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  const cx = size * 0.5;
  const cy = size * 0.52;

  for (let i = 0; i < 64; i++) {
    const ring = i < 22 ? 0 : i < 44 ? 1 : 2;
    const ang = hash2d(i, 4.1) * Math.PI * 2;
    const dist = (ring === 0 ? 58 : ring === 1 ? 35 : 14) * (0.58 + hash2d(i, 7.2) * 0.5);
    const lx = cx + Math.cos(ang) * dist;
    const ly = cy + Math.sin(ang) * dist;
    const rx = 28 + hash2d(i, 2.3) * 14;
    const ry = 18 + hash2d(i, 9.4) * 8;

    ctx.save();
    ctx.translate(lx, ly);
    ctx.rotate(ang + (hash2d(i, 3.8) - 0.5) * 0.5);

    ctx.fillStyle = ring === 0 ? leafShadowHex : ring === 1 ? leafMidHex : leafHighlightHex;
    ctx.beginPath();
    ctx.moveTo(-rx, 0);
    ctx.quadraticCurveTo(0, -ry * 1.15, rx, 0);
    ctx.quadraticCurveTo(0, ry * 1.15, -rx, 0);
    ctx.fill();

    // Crisp cartoon ink outline around leaves
    ctx.strokeStyle = '#142814';
    ctx.lineWidth = 2.0;
    ctx.stroke();

    // Bold painted midrib vein
    ctx.strokeStyle = ring === 2 ? 'rgba(255,255,215,0.45)' : 'rgba(15,35,15,0.3)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-rx * 0.68, 0);
    ctx.lineTo(rx * 0.72, 0);
    ctx.stroke();
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisoClamp(maxAnisotropy);
  return tex;
}

/**
 * Broad arching stylized tropical banana/monstera leaf texture matching the attached
 * tropical beach & jungle cartoon art references.
 */
export function createTropicalFrondClusterTexture(
  midHex: string,
  highlightHex: string,
  shadowHex: string,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  // Broad feathered tropical leaf blade with bold ink edge & split ribs
  const grad = ctx.createLinearGradient(0, 0, size, size);
  grad.addColorStop(0, highlightHex);
  grad.addColorStop(0.55, midHex);
  grad.addColorStop(1, shadowHex);

  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(size * 0.5, size * 0.96);
  ctx.quadraticCurveTo(size * 0.08, size * 0.6, size * 0.16, size * 0.18);
  ctx.quadraticCurveTo(size * 0.5, size * 0.02, size * 0.84, size * 0.18);
  ctx.quadraticCurveTo(size * 0.92, size * 0.6, size * 0.5, size * 0.96);
  ctx.fill();

  ctx.strokeStyle = '#142914';
  ctx.lineWidth = 5;
  ctx.stroke();

  // Central stem & lateral veins
  ctx.strokeStyle = highlightHex;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(size * 0.5, size * 0.96);
  ctx.lineTo(size * 0.5, size * 0.1);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(20, 41, 20, 0.52)';
  ctx.lineWidth = 2.6;
  for (let r = 0; r < 6; r++) {
    const y = size * (0.24 + r * 0.11);
    ctx.beginPath();
    ctx.moveTo(size * 0.5, y);
    ctx.quadraticCurveTo(size * 0.3, y - 10, size * 0.18, y - 16);
    ctx.moveTo(size * 0.5, y);
    ctx.quadraticCurveTo(size * 0.7, y - 10, size * 0.82, y - 16);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisoClamp(maxAnisotropy);
  return tex;
}

/**
 * Alpha-cutout ground grass & wildflower tuft sprite card with cartoon ink contours.
 */
export function createGrassTuftTexture(
  bladeBaseHex: string,
  bladeTipHex: string,
  flowerHex: string | null,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  for (let i = 0; i < 11; i++) {
    const bx = 22 + (i / 10) * 84 + (hash2d(i, 1.1) - 0.5) * 6;
    const tipX = bx + (bx - 64) * 0.48 + (hash2d(i, 2.7) - 0.5) * 10;
    const tipY = 18 + hash2d(i, 5.2) * 30;

    const grad = ctx.createLinearGradient(bx, 126, tipX, tipY);
    grad.addColorStop(0, bladeBaseHex);
    grad.addColorStop(1, bladeTipHex);
    ctx.fillStyle = grad;

    ctx.beginPath();
    ctx.moveTo(bx - 6, 128);
    ctx.quadraticCurveTo((bx + tipX) * 0.5 - 3, (128 + tipY) * 0.5, tipX, tipY);
    ctx.quadraticCurveTo((bx + tipX) * 0.5 + 3, (128 + tipY) * 0.5, bx + 6, 128);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = '#142914';
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }

  if (flowerHex) {
    for (let f = 0; f < 3; f++) {
      const fx = 34 + f * 28 + (hash2d(f, 8.1) - 0.5) * 8;
      const fy = 26 + (f % 2) * 14;
      ctx.fillStyle = flowerHex;
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(fx, fy, 5.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.arc(fx, fy, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisoClamp(maxAnisotropy);
  return tex;
}

/**
 * Cascading cartoon waterfall streak texture with bold cyan/white foam bands.
 */
export function createWaterfallFoamTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  const bg = ctx.createLinearGradient(0, 0, 0, 256);
  bg.addColorStop(0, 'rgba(186,230,253,0.95)');
  bg.addColorStop(0.4, 'rgba(56,189,248,0.88)');
  bg.addColorStop(0.85, 'rgba(224,242,254,0.96)');
  bg.addColorStop(1, 'rgba(255,255,255,0.98)');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 65; i++) {
    const x = hash2d(i, 3.3) * 256;
    const y = hash2d(i, 7.1) * 256;
    const w = 4 + hash2d(i, 1.9) * 9;
    const h = 32 + hash2d(i, 4.4) * 88;
    ctx.fillStyle = i % 3 === 0 ? 'rgba(255,255,255,0.85)' : 'rgba(224,242,254,0.58)';
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 4);
    ctx.fill();
    ctx.beginPath();
    ctx.roundRect(x, y - 256, w, h, 4);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisoClamp(maxAnisotropy);
  return tex;
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 62);
  grad.addColorStop(0, 'rgba(15,23,42,0.52)');
  grad.addColorStop(0.58, 'rgba(15,23,42,0.24)');
  grad.addColorStop(1, 'rgba(15,23,42,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createSunbeamTexture(tintHex = '#fef08a'): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const vGrad = ctx.createLinearGradient(0, 0, 0, 256);
  vGrad.addColorStop(0, 'rgba(255,255,255,0)');
  vGrad.addColorStop(0.22, tintHex);
  vGrad.addColorStop(0.82, 'rgba(255,250,220,0.42)');
  vGrad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = vGrad;
  ctx.fillRect(0, 0, 128, 256);

  ctx.globalCompositeOperation = 'destination-in';
  const hGrad = ctx.createLinearGradient(0, 0, 128, 0);
  hGrad.addColorStop(0, 'rgba(0,0,0,0)');
  hGrad.addColorStop(0.5, 'rgba(0,0,0,0.62)');
  hGrad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = hGrad;
  ctx.fillRect(0, 0, 128, 256);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createSkyGradientTexture(
  theme: GameMapTheme,
  lightingPreset: 'daylight' | 'golden_hour' | 'twilight' | 'cosmic',
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 16;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 256);

  if (theme === 'ocean') {
    grad.addColorStop(0, '#0c4a6e');
    grad.addColorStop(0.35, '#0284c7');
    grad.addColorStop(0.7, '#06b6d4');
    grad.addColorStop(1, '#a5f3fc');
  } else if (lightingPreset === 'cosmic' || theme === 'space') {
    grad.addColorStop(0, '#020617');
    grad.addColorStop(0.45, '#0f172a');
    grad.addColorStop(0.8, '#134e4a');
    grad.addColorStop(1, '#ea580c');
  } else if (lightingPreset === 'twilight' || theme === 'lantern_village' || theme === 'city') {
    grad.addColorStop(0, '#041418');
    grad.addColorStop(0.45, '#0f2933');
    grad.addColorStop(0.78, '#134e4a');
    grad.addColorStop(1, '#c2410c');
  } else if (lightingPreset === 'golden_hour') {
    grad.addColorStop(0, '#0ea5e9');
    grad.addColorStop(0.42, '#7dd3fc');
    grad.addColorStop(0.75, '#fef3c7');
    grad.addColorStop(1, '#fdba74');
  } else {
    grad.addColorStop(0, '#1d4ed8');
    grad.addColorStop(0.42, '#38bdf8');
    grad.addColorStop(0.78, '#bae6fd');
    grad.addColorStop(1, '#f0f9ff');
  }

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 16, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createPanoramaFadeAlphaTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 16;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#303030');
  grad.addColorStop(0.1, '#d8d8d8');
  grad.addColorStop(0.22, '#ffffff');
  grad.addColorStop(0.88, '#ffffff');
  grad.addColorStop(0.97, '#8a8a8a');
  grad.addColorStop(1, '#080808');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 16, 256);
  return new THREE.CanvasTexture(canvas);
}

export function createSoftGlowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.4, 'rgba(255,250,220,0.68)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Comic-storybook hand-illustrated tile face with crisp dark ink border, top cel highlight,
 * and bold legible typography.
 */
export function createTileFaceTexture(
  label: string,
  subLabel: string,
  bgColor: string,
  textColor: string,
  borderColor: string,
  specialType: SpecialTileType | 'start' | 'finish',
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, 256, 256);

  // Subtle cartoon cel highlight band across top half
  ctx.fillStyle = 'rgba(255,255,255,0.2)';
  ctx.beginPath();
  ctx.roundRect(14, 14, 228, 92, 24);
  ctx.fill();

  // Crisp dark cartoon ink perimeter + inner accent frame
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 10;
  ctx.strokeRect(5, 5, 246, 246);

  ctx.strokeStyle = borderColor;
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.roundRect(18, 18, 220, 220, 26);
  ctx.stroke();

  if (specialType !== 'normal') {
    ctx.fillStyle = 'rgba(255,255,255,0.88)';
    for (const [cx, cy] of [
      [38, 38],
      [218, 38],
      [38, 218],
      [218, 218],
    ]) {
      ctx.beginPath();
      ctx.arc(cx, cy, 6, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.fillStyle = textColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = label.length > 3 ? '900 58px sans-serif' : '900 104px sans-serif';
  ctx.fillText(label, 128, subLabel ? 106 : 128);

  if (subLabel) {
    ctx.font = '900 28px sans-serif';
    ctx.fillStyle = textColor;
    ctx.globalAlpha = 0.96;
    ctx.fillText(subLabel.slice(0, 10).toUpperCase(), 128, 194);
    ctx.globalAlpha = 1;
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisoClamp(maxAnisotropy);
  return tex;
}
