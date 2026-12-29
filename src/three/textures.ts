import * as THREE from 'three';
import type { FloorMaterialType } from '../types';

export interface ProceduralTexturePack {
  floors: Record<FloorMaterialType, { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture }>;
  wallBump: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  dispose: () => void;
}

function makeCanvas(size = 256): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function configureTexture(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  repeatX: number,
  repeatY: number,
  anisotropy: number
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

function buildTravertineTextures(anisotropy: number) {
  const [c, ctx] = makeCanvas(256);
  ctx.fillStyle = '#E5DED1';
  ctx.fillRect(0, 0, 256, 256);

  // Subtle horizontal stone veins
  for (let i = 0; i < 90; i++) {
    const y = (i * 17) % 256;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(182, 169, 148, 0.14)' : 'rgba(255, 252, 245, 0.22)';
    ctx.fillRect(0, y, 256, 2 + (i % 4));
  }
  // Architectural large-format tile grout lines
  ctx.strokeStyle = 'rgba(130, 120, 106, 0.28)';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, 126, 126);
  ctx.strokeRect(129, 1, 126, 126);
  ctx.strokeRect(1, 129, 126, 126);
  ctx.strokeRect(129, 129, 126, 126);

  const [b, bctx] = makeCanvas(256);
  bctx.fillStyle = '#B8B8B8';
  bctx.fillRect(0, 0, 256, 256);
  bctx.strokeStyle = '#555555';
  bctx.lineWidth = 3;
  bctx.strokeRect(1, 1, 126, 126);
  bctx.strokeRect(129, 1, 126, 126);
  bctx.strokeRect(1, 129, 126, 126);
  bctx.strokeRect(129, 129, 126, 126);

  return {
    map: configureTexture(c, true, 3, 3, anisotropy),
    bumpMap: configureTexture(b, false, 3, 3, anisotropy),
  };
}

function buildTeakTextures(anisotropy: number) {
  const [c, ctx] = makeCanvas(256);
  ctx.fillStyle = '#B88F65';
  ctx.fillRect(0, 0, 256, 256);

  const planks = 6;
  const plankH = 256 / planks;
  for (let p = 0; p < planks; p++) {
    const shade = p % 2 === 0 ? '#BC9268' : '#AD835B';
    ctx.fillStyle = shade;
    ctx.fillRect(0, p * plankH, 256, plankH - 1.5);
    for (let g = 0; g < 12; g++) {
      ctx.fillStyle = g % 2 === 0 ? 'rgba(92, 58, 30, 0.12)' : 'rgba(235, 205, 170, 0.1)';
      ctx.fillRect(0, p * plankH + g * 3.5, 256, 1.5);
    }
    ctx.fillStyle = 'rgba(65, 42, 22, 0.35)';
    ctx.fillRect(0, (p + 1) * plankH - 1.5, 256, 1.5);
  }

  const [b, bctx] = makeCanvas(256);
  bctx.fillStyle = '#C0C0C0';
  bctx.fillRect(0, 0, 256, 256);
  for (let p = 0; p < planks; p++) {
    bctx.fillStyle = '#505050';
    bctx.fillRect(0, (p + 1) * plankH - 2, 256, 2);
  }

  return {
    map: configureTexture(c, true, 3, 3, anisotropy),
    bumpMap: configureTexture(b, false, 3, 3, anisotropy),
  };
}

function buildMarbleTextures(anisotropy: number) {
  const [c, ctx] = makeCanvas(256);
  ctx.fillStyle = '#EFECE6';
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = 'rgba(145, 140, 132, 0.22)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 8; i++) {
    ctx.beginPath();
    ctx.moveTo(0, i * 34);
    ctx.bezierCurveTo(85, i * 34 + 18, 170, i * 34 - 16, 256, i * 34 + 8);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(170, 165, 155, 0.25)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(0, 0, 256, 256);

  const [b, bctx] = makeCanvas(256);
  bctx.fillStyle = '#CCCCCC';
  bctx.fillRect(0, 0, 256, 256);

  return {
    map: configureTexture(c, true, 3, 3, anisotropy),
    bumpMap: configureTexture(b, false, 3, 3, anisotropy),
  };
}

function buildTerrazzoTextures(anisotropy: number) {
  const [c, ctx] = makeCanvas(256);
  ctx.fillStyle = '#DDD8CE';
  ctx.fillRect(0, 0, 256, 256);
  const chips = ['#B5ACA0', '#8E8579', '#F4F1EA', '#C2A88B', '#6A6E6B'];
  for (let i = 0; i < 140; i++) {
    const x = (i * 53) % 250;
    const y = (i * 89) % 250;
    const r = 2 + (i % 4);
    ctx.fillStyle = chips[i % chips.length];
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const [b, bctx] = makeCanvas(256);
  bctx.fillStyle = '#B0B0B0';
  bctx.fillRect(0, 0, 256, 256);

  return {
    map: configureTexture(c, true, 4, 4, anisotropy),
    bumpMap: configureTexture(b, false, 4, 4, anisotropy),
  };
}

function buildConcreteTextures(anisotropy: number) {
  const [c, ctx] = makeCanvas(256);
  ctx.fillStyle = '#CFCAC0';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 180; i++) {
    const x = (i * 37) % 256;
    const y = (i * 71) % 256;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(90,88,84,0.08)' : 'rgba(255,255,255,0.08)';
    ctx.fillRect(x, y, 16, 12);
  }

  const [b, bctx] = makeCanvas(256);
  bctx.fillStyle = '#A8A8A8';
  bctx.fillRect(0, 0, 256, 256);

  return {
    map: configureTexture(c, true, 2, 2, anisotropy),
    bumpMap: configureTexture(b, false, 2, 2, anisotropy),
  };
}

function buildWallBump(anisotropy: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(128);
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 200; i++) {
    const x = (i * 29) % 128;
    const y = (i * 47) % 128;
    ctx.fillStyle = i % 2 === 0 ? '#8B8B8B' : '#767676';
    ctx.fillRect(x, y, 8, 8);
  }
  return configureTexture(c, false, 4, 2, anisotropy);
}

function buildContactShadow(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(128);
  const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
  grad.addColorStop(0, 'rgba(18, 20, 24, 0.36)');
  grad.addColorStop(0.65, 'rgba(18, 20, 24, 0.14)');
  grad.addColorStop(1, 'rgba(18, 20, 24, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createProceduralTexturePack(anisotropy: number): ProceduralTexturePack {
  const floors: Record<FloorMaterialType, { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture }> = {
    travertine: buildTravertineTextures(anisotropy),
    teak: buildTeakTextures(anisotropy),
    marble: buildMarbleTextures(anisotropy),
    terrazzo: buildTerrazzoTextures(anisotropy),
    concrete: buildConcreteTextures(anisotropy),
  };
  const wallBump = buildWallBump(anisotropy);
  const contactShadow = buildContactShadow();

  return {
    floors,
    wallBump,
    contactShadow,
    dispose: () => {
      Object.values(floors).forEach((f) => {
        f.map.dispose();
        f.bumpMap.dispose();
      });
      wallBump.dispose();
      contactShadow.dispose();
    },
  };
}
