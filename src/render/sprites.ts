import type { GridObjectType, GridRotation } from '@/sim/types';
import { HALF_TILE_H, HALF_TILE_W, TILE_H, TILE_W } from './isoMath';
import { PALETTE, SHADES, hexToRgba, mixHex } from './palette';

export interface CachedSprite {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  /** Pixel position inside sprite corresponding to tileTopToScreen(gridX, gridY) */
  anchorX: number;
  anchorY: number;
}

export type FloorTileKey =
  | 'garage_a'
  | 'garage_b'
  | 'garage_crack'
  | 'ind_a'
  | 'ind_b'
  | 'ind_vent'
  | 'corp_a'
  | 'corp_b'
  | 'corp_vent'
  | 'colo_a'
  | 'colo_b'
  | 'colo_vent'
  | 'hyper_a'
  | 'hyper_b'
  | 'hyper_vent';

export type PropSpriteKey =
  | 'shelf_boxes'
  | 'sofa_rug'
  | 'wall_whiteboard'
  | 'wall_poster'
  | 'cardboard_boxes';

export interface SpriteDimensions {
  width: number;
  height: number;
  anchorX: number;
  anchorY: number;
}

/**
 * Normalizes any rotation to one of the 4 isometric cardinal directions.
 */
function normalizeRotation(rotation: GridRotation = 0): GridRotation {
  if (rotation === 90 || rotation === 180 || rotation === 270) return rotation;
  return 0;
}

/**
 * Maps a sub-box defined in canonical rotation-0 coordinates (baseW × baseH,
 * front face at +Y / SW) into rotated local coordinates (rigid 90° steps, det = +1).
 */
function rotBox(
  x0: number,
  y0: number,
  bw: number,
  bh: number,
  baseW: number,
  baseH: number,
  rotation: GridRotation,
): { x: number; y: number; w: number; h: number } {
  switch (rotation) {
    case 90:
      return { x: y0, y: baseW - x0 - bw, w: bh, h: bw };
    case 180:
      return { x: baseW - x0 - bw, y: baseH - y0 - bh, w: bw, h: bh };
    case 270:
      return { x: baseH - y0 - bh, y: x0, w: bh, h: bw };
    default:
      return { x: x0, y: y0, w: bw, h: bh };
  }
}

function rotPt(
  lx: number,
  ly: number,
  baseW: number,
  baseH: number,
  rotation: GridRotation,
): { x: number; y: number } {
  switch (rotation) {
    case 90:
      return { x: ly, y: baseW - lx };
    case 180:
      return { x: baseW - lx, y: baseH - ly };
    case 270:
      return { x: baseH - ly, y: lx };
    default:
      return { x: lx, y: ly };
  }
}

/**
 * Draws a planar polygon on either the camera-facing +Y (SW) face or +X (SE) face.
 */
function drawFacePoly(
  ctx: CanvasRenderingContext2D,
  ox: number,
  oy: number,
  face: 'sw' | 'se',
  planeCoord: number,
  u0: number,
  u1: number,
  z0: number,
  z1: number,
  fill: string,
  stroke?: string,
  lineWidth = 1,
): void {
  const pts =
    face === 'sw'
      ? [
          isoPt(ox, oy, u0, planeCoord, z1),
          isoPt(ox, oy, u1, planeCoord, z1),
          isoPt(ox, oy, u1, planeCoord, z0),
          isoPt(ox, oy, u0, planeCoord, z0),
        ]
      : [
          isoPt(ox, oy, planeCoord, u0, z1),
          isoPt(ox, oy, planeCoord, u1, z1),
          isoPt(ox, oy, planeCoord, u1, z0),
          isoPt(ox, oy, planeCoord, u0, z0),
        ];
  fillPoly(ctx, pts, fill, stroke, lineWidth);
}

function drawFaceLine(
  ctx: CanvasRenderingContext2D,
  ox: number,
  oy: number,
  face: 'sw' | 'se',
  planeCoord: number,
  u0: number,
  z0: number,
  u1: number,
  z1: number,
  stroke: string,
  lineWidth = 1,
): void {
  const a =
    face === 'sw'
      ? isoPt(ox, oy, u0, planeCoord, z0)
      : isoPt(ox, oy, planeCoord, u0, z0);
  const b =
    face === 'sw'
      ? isoPt(ox, oy, u1, planeCoord, z1)
      : isoPt(ox, oy, planeCoord, u1, z1);
  ctx.strokeStyle = stroke;
  ctx.lineWidth = lineWidth;
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
}

function facePt(
  ox: number,
  oy: number,
  face: 'sw' | 'se',
  planeCoord: number,
  u: number,
  z: number,
): { x: number; y: number } {
  return face === 'sw'
    ? isoPt(ox, oy, u, planeCoord, z)
    : isoPt(ox, oy, planeCoord, u, z);
}

/**
 * Pure canvas-free geometry lookup for placeable object sprites so tests and layout
 * helpers can verify dimensions without needing a browser DOM canvas.
 */
export function getPlaceableSpriteDimensions(
  objectType: GridObjectType,
  rotation: GridRotation = 0,
): SpriteDimensions {
  const rotated = rotation === 90 || rotation === 270;
  const wTiles = rotated ? 1 : 2;
  const hTiles = rotated ? 2 : 1;

  switch (objectType) {
    case 'floor_stand': {
      const width = TILE_W + 20;
      const height = TILE_H + 30 + 28;
      return { width, height, anchorX: Math.round(width / 2), anchorY: height - TILE_H - 10 };
    }
    case 'workbench_rack': {
      const width = (wTiles + hTiles) * HALF_TILE_W + 24;
      const height = (wTiles + hTiles) * HALF_TILE_H + 80;
      return {
        width,
        height,
        anchorX: hTiles * HALF_TILE_W + 12,
        anchorY: height - (wTiles + hTiles) * HALF_TILE_H - 12,
      };
    }
    case 'rack_12u': {
      const width = TILE_W + 24;
      const height = TILE_H + 44 + 36;
      return { width, height, anchorX: Math.round(width / 2), anchorY: height - TILE_H - 10 };
    }
    case 'rack_24u': {
      const width = TILE_W + 24;
      const height = TILE_H + 68 + 36;
      return { width, height, anchorX: Math.round(width / 2), anchorY: height - TILE_H - 10 };
    }
    case 'rack_42u': {
      const width = TILE_W + 28;
      const height = TILE_H + 88 + 42;
      return { width, height, anchorX: Math.round(width / 2), anchorY: height - TILE_H - 10 };
    }
    case 'rack_48u_hd': {
      const width = TILE_W + 30;
      const height = TILE_H + 96 + 44;
      return { width, height, anchorX: Math.round(width / 2), anchorY: height - TILE_H - 10 };
    }
    case 'ups_basic': {
      const width = TILE_W + 20;
      const height = TILE_H + 38 + 32;
      return { width, height, anchorX: Math.round(width / 2), anchorY: height - TILE_H - 10 };
    }
    case 'ups_industrial': {
      const width = (wTiles + hTiles) * HALF_TILE_W + 30;
      const height = (wTiles + hTiles) * HALF_TILE_H + 98;
      return {
        width,
        height,
        anchorX: hTiles * HALF_TILE_W + 15,
        anchorY: height - (wTiles + hTiles) * HALF_TILE_H - 12,
      };
    }
    case 'liquid_cooling_unit': {
      const width = (wTiles + hTiles) * HALF_TILE_W + 32;
      const height = (wTiles + hTiles) * HALF_TILE_H + 106;
      return {
        width,
        height,
        anchorX: hTiles * HALF_TILE_W + 16,
        anchorY: height - (wTiles + hTiles) * HALF_TILE_H - 12,
      };
    }
    case 'cdu_cooling_unit': {
      const sq = 2;
      const width = (sq + sq) * HALF_TILE_W + 36;
      const height = (sq + sq) * HALF_TILE_H + 118;
      return {
        width,
        height,
        anchorX: sq * HALF_TILE_W + 18,
        anchorY: height - (sq + sq) * HALF_TILE_H - 12,
      };
    }
    case 'ups_megawatt_bank': {
      const sq = 2;
      const width = (sq + sq) * HALF_TILE_W + 34;
      const height = (sq + sq) * HALF_TILE_H + 112;
      return {
        width,
        height,
        anchorX: sq * HALF_TILE_W + 17,
        anchorY: height - (sq + sq) * HALF_TILE_H - 12,
      };
    }
    case 'chiller_compact': {
      const width = (wTiles + hTiles) * HALF_TILE_W + 30;
      const height = (wTiles + hTiles) * HALF_TILE_H + 92;
      return {
        width,
        height,
        anchorX: hTiles * HALF_TILE_W + 15,
        anchorY: height - (wTiles + hTiles) * HALF_TILE_H - 12,
      };
    }
    case 'wall_extractor': {
      const width = TILE_W + 20;
      const height = 104;
      return { width, height, anchorX: Math.round(width / 2), anchorY: height - TILE_H - 6 };
    }
    case 'split_ac': {
      const width = TILE_W + 24;
      const height = 112;
      return { width, height, anchorX: Math.round(width / 2), anchorY: height - TILE_H - 6 };
    }
    case 'founder_desk': {
      const width = (wTiles + hTiles) * HALF_TILE_W + 28;
      const height = (wTiles + hTiles) * HALF_TILE_H + 84;
      return {
        width,
        height,
        anchorX: hTiles * HALF_TILE_W + 14,
        anchorY: height - (wTiles + hTiles) * HALF_TILE_H - 12,
      };
    }
    case 'sofa_rug': {
      const width = (wTiles + hTiles) * HALF_TILE_W + 24;
      const height = (wTiles + hTiles) * HALF_TILE_H + 62;
      return {
        width,
        height,
        anchorX: hTiles * HALF_TILE_W + 12,
        anchorY: height - (wTiles + hTiles) * HALF_TILE_H - 10,
      };
    }
    case 'cardboard_boxes': {
      const width = TILE_W + 18;
      const height = TILE_H + 34 + 26;
      return { width, height, anchorX: Math.round(width / 2), anchorY: height - TILE_H - 10 };
    }
    case 'electrical_panel': {
      const width = TILE_W + 24;
      const height = 120;
      return { width, height, anchorX: Math.round(width / 2), anchorY: height - TILE_H - 8 };
    }
    case 'garage_door': {
      const width = (2 + 1) * HALF_TILE_W + 34;
      const height = (2 + 1) * HALF_TILE_H + 92;
      return {
        width,
        height,
        anchorX: 1 * HALF_TILE_W + 17,
        anchorY: height - (2 + 1) * HALF_TILE_H - 12,
      };
    }
    case 'office_glass': {
      const ow = rotated ? 2 : 3;
      const oh = rotated ? 3 : 2;
      const width = (ow + oh) * HALF_TILE_W + 40;
      const height = (ow + oh) * HALF_TILE_H + 120;
      return {
        width,
        height,
        anchorX: oh * HALF_TILE_W + 20,
        anchorY: height - (ow + oh) * HALF_TILE_H - 12,
      };
    }
    default: {
      const width = TILE_W + 24;
      const height = TILE_H + 44 + 36;
      return { width, height, anchorX: Math.round(width / 2), anchorY: height - TILE_H - 10 };
    }
  }
}

function createOffscreen(width: number, height: number): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
} {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  return { canvas, ctx };
}

function isoPt(ox: number, oy: number, lx: number, ly: number, lz = 0): { x: number; y: number } {
  return {
    x: Math.round(ox + (lx - ly) * HALF_TILE_W),
    y: Math.round(oy + (lx + ly) * HALF_TILE_H - lz),
  };
}

function fillPoly(
  ctx: CanvasRenderingContext2D,
  pts: Array<{ x: number; y: number }>,
  fill: string,
  stroke?: string,
  lineWidth = 1,
): void {
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(pts[i].x, pts[i].y);
  }
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
}

function drawIsoBox(
  ctx: CanvasRenderingContext2D,
  ox: number,
  oy: number,
  x0: number,
  y0: number,
  w: number,
  h: number,
  z0: number,
  z1: number,
  topColor: string,
  leftColor: string,
  rightColor: string,
  outline: string = SHADES.outline,
): void {
  const t0 = isoPt(ox, oy, x0, y0, z1);
  const t1 = isoPt(ox, oy, x0 + w, y0, z1);
  const t2 = isoPt(ox, oy, x0 + w, y0 + h, z1);
  const t3 = isoPt(ox, oy, x0, y0 + h, z1);

  const b1 = isoPt(ox, oy, x0 + w, y0, z0);
  const b2 = isoPt(ox, oy, x0 + w, y0 + h, z0);
  const b3 = isoPt(ox, oy, x0, y0 + h, z0);

  // Left-front face (y = y0 + h)
  fillPoly(ctx, [t3, t2, b2, b3], leftColor, outline, 1);
  // Right-front face (x = x0 + w)
  fillPoly(ctx, [t2, t1, b1, b2], rightColor, outline, 1);
  // Top face
  fillPoly(ctx, [t0, t1, t2, t3], topColor, outline, 1);

  // Crisp subtle top-edge highlight
  ctx.beginPath();
  ctx.moveTo(t3.x + 1, t3.y);
  ctx.lineTo(t2.x, t2.y - 1);
  ctx.lineTo(t1.x - 1, t1.y);
  ctx.strokeStyle = hexToRgba('#FFFFFF', 0.16);
  ctx.lineWidth = 1;
  ctx.stroke();
}

function drawFloorTile(key: FloorTileKey): CachedSprite {
  const w = TILE_W + 2;
  const h = TILE_H + 10;
  const ox = Math.round(w / 2);
  const oy = 1;
  const { canvas, ctx } = createOffscreen(w, h);

  const isGarage = key.startsWith('garage');
  const isCorp = key.startsWith('corp');
  const isColo = key.startsWith('colo');
  const isHyper = key.startsWith('hyper');
  const slabDepth = 6;

  let top: string = PALETTE.garageFloor;
  let seam: string = SHADES.garageFloorSeam;
  if (key === 'garage_b') top = SHADES.garageFloorAlt;
  if (key === 'garage_crack') top = mixHex(PALETTE.garageFloor, SHADES.garageFloorAlt, 0.5);
  if (key === 'ind_a') {
    top = PALETTE.industrialFloor;
    seam = SHADES.indFloorSeam;
  }
  if (key === 'ind_b') {
    top = SHADES.indFloorAlt;
    seam = SHADES.indFloorSeam;
  }
  if (key === 'ind_vent') {
    top = SHADES.indFloorVent;
    seam = SHADES.indFloorSeam;
  }
  if (key === 'corp_a') {
    top = SHADES.corpFloorA;
    seam = SHADES.corpFloorSeam;
  }
  if (key === 'corp_b') {
    top = SHADES.corpFloorB;
    seam = SHADES.corpFloorSeam;
  }
  if (key === 'corp_vent') {
    top = SHADES.corpFloorVent;
    seam = SHADES.corpFloorSeam;
  }
  if (key === 'colo_a') {
    top = SHADES.coloFloorA;
    seam = SHADES.coloFloorSeam;
  }
  if (key === 'colo_b') {
    top = SHADES.coloFloorB;
    seam = SHADES.coloFloorSeam;
  }
  if (key === 'colo_vent') {
    top = SHADES.coloFloorVent;
    seam = SHADES.coloFloorSeam;
  }
  if (key === 'hyper_a') {
    top = SHADES.hyperFloorA;
    seam = SHADES.hyperFloorSeam;
  }
  if (key === 'hyper_b') {
    top = SHADES.hyperFloorB;
    seam = SHADES.hyperFloorSeam;
  }
  if (key === 'hyper_vent') {
    top = SHADES.hyperFloorVent;
    seam = SHADES.hyperFloorSeam;
  }

  // Thin concrete/raised-floor edge skirt
  const left = isoPt(ox, oy, 0, 1, 0);
  const bottom = isoPt(ox, oy, 1, 1, 0);
  const right = isoPt(ox, oy, 1, 0, 0);
  const topPt = isoPt(ox, oy, 0, 0, 0);

  fillPoly(
    ctx,
    [left, bottom, { x: bottom.x, y: bottom.y + slabDepth }, { x: left.x, y: left.y + slabDepth }],
    isGarage ? '#46434D' : isHyper ? '#9BB0C4' : isColo ? '#121C2E' : isCorp ? '#111827' : '#141B29',
  );
  fillPoly(
    ctx,
    [bottom, right, { x: right.x, y: right.y + slabDepth }, { x: bottom.x, y: bottom.y + slabDepth }],
    isGarage ? '#3A3740' : isHyper ? '#8AA0B4' : isColo ? '#0C1422' : isCorp ? '#0B101B' : '#0F1521',
  );

  // Main diamond face
  fillPoly(ctx, [topPt, right, bottom, left], top, seam, 1);

  if (isGarage) {
    // Pixel grain speckles for warm concrete texture
    const seeds = [
      [0.25, 0.35],
      [0.62, 0.28],
      [0.45, 0.65],
      [0.78, 0.58],
      [0.32, 0.78],
      [0.55, 0.42],
    ];
    for (let i = 0; i < seeds.length; i++) {
      const p = isoPt(ox, oy, seeds[i][0], seeds[i][1], 0);
      ctx.fillStyle = i % 2 === 0 ? hexToRgba('#FFFFFF', 0.08) : hexToRgba('#000000', 0.12);
      ctx.fillRect(p.x, p.y, 2, 1);
    }
    if (key === 'garage_crack') {
      const c1 = isoPt(ox, oy, 0.28, 0.22, 0);
      const c2 = isoPt(ox, oy, 0.48, 0.46, 0);
      const c3 = isoPt(ox, oy, 0.44, 0.64, 0);
      const c4 = isoPt(ox, oy, 0.66, 0.74, 0);
      ctx.strokeStyle = hexToRgba('#231F26', 0.55);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(c1.x, c1.y);
      ctx.lineTo(c2.x, c2.y);
      ctx.lineTo(c3.x, c3.y);
      ctx.lineTo(c4.x, c4.y);
      ctx.stroke();
    }
  } else {
    // Technical raised floor corner pedestals
    const isVent = key === 'ind_vent' || key === 'corp_vent' || key === 'colo_vent' || key === 'hyper_vent';
    const accent = isHyper
      ? SHADES.hyperAccent
      : isColo
        ? SHADES.coloAccent
        : isCorp
          ? SHADES.corpAccent
          : PALETTE.compute;
    const innerColor = hexToRgba(accent, isVent ? 0.16 : isHyper ? 0.06 : isColo || isCorp ? 0.045 : 0.05);
    const iPts = [
      isoPt(ox, oy, 0.14, 0.14, 0),
      isoPt(ox, oy, 0.86, 0.14, 0),
      isoPt(ox, oy, 0.86, 0.86, 0),
      isoPt(ox, oy, 0.14, 0.86, 0),
    ];
    const spec = isHyper
      ? SHADES.hyperFloorSpec
      : isColo
        ? SHADES.coloFloorSpec
        : isCorp
          ? SHADES.corpFloorSpec
          : SHADES.indFloorSpec;
    fillPoly(ctx, iPts, innerColor, hexToRgba(spec, 0.45), 1);

    if (isVent) {
      // Cold-aisle perforated vent slots
      ctx.strokeStyle = hexToRgba('#020617', 0.72);
      ctx.lineWidth = 1;
      for (let t = 0.22; t <= 0.78; t += 0.14) {
        const a = isoPt(ox, oy, t, 0.22, 0);
        const b = isoPt(ox, oy, t, 0.78, 0);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      // Subtle cold airflow tint
      ctx.fillStyle = hexToRgba(PALETTE.pipeCold, isHyper ? 0.16 : isColo || isCorp ? 0.12 : 0.08);
      ctx.beginPath();
      ctx.moveTo(iPts[0].x, iPts[0].y);
      ctx.lineTo(iPts[1].x, iPts[1].y);
      ctx.lineTo(iPts[2].x, iPts[2].y);
      ctx.lineTo(iPts[3].x, iPts[3].y);
      ctx.closePath();
      ctx.fill();
    }

    // Subtle specular corner dot
    const corner = isoPt(ox, oy, 0.5, 0.5, 0);
    ctx.fillStyle = hexToRgba(isHyper ? '#FFFFFF' : isCorp || isColo ? '#CBD5E1' : '#94A3B8', isHyper ? 0.28 : isCorp || isColo ? 0.18 : 0.15);
    ctx.fillRect(corner.x, corner.y, 1, 1);
    if (isColo) {
      // Cold-aisle LED pip along the raised-floor seam
      const led = isoPt(ox, oy, 0.5, 0.08, 0);
      ctx.fillStyle = hexToRgba(SHADES.coloLed, 0.55);
      ctx.fillRect(led.x, led.y, 2, 1);
    }
    if (isHyper) {
      // Chilled-water floor accent ticks
      const chill = isoPt(ox, oy, 0.5, 0.5, 0);
      ctx.fillStyle = hexToRgba(SHADES.hyperChill, 0.22);
      ctx.fillRect(chill.x - 1, chill.y, 3, 1);
    }
    if (isCorp || isColo || isHyper) {
      // Tiny brushed steel leveling bolt dots on corners
      for (const [bx, by] of [
        [0.12, 0.12],
        [0.88, 0.12],
        [0.88, 0.88],
        [0.12, 0.88],
      ]) {
        const bp = isoPt(ox, oy, bx, by, 0);
        ctx.fillStyle = hexToRgba('#94A3B8', 0.25);
        ctx.fillRect(bp.x, bp.y, 1, 1);
      }
    }
  }

  return { canvas, width: w, height: h, anchorX: ox, anchorY: oy };
}

function drawFloorStand(rotation: GridRotation): CachedSprite {
  const rot = normalizeRotation(rotation);
  const cw = TILE_W + 20;
  const ch = TILE_H + 30 + 28;
  const ox = Math.round(cw / 2);
  const oy = ch - TILE_H - 10;
  const { canvas, ctx } = createOffscreen(cw, ch);

  // Subtle anti-static rubber floor mat covering the 1x1 zone
  fillPoly(
    ctx,
    [
      isoPt(ox, oy, 0.04, 0.04, 0.5),
      isoPt(ox, oy, 0.96, 0.04, 0.5),
      isoPt(ox, oy, 0.96, 0.96, 0.5),
      isoPt(ox, oy, 0.04, 0.96, 0.5),
    ],
    '#161E2E',
    '#334155',
    1,
  );
  // Subtle diagonal ESD grounding stripe border
  fillPoly(
    ctx,
    [
      isoPt(ox, oy, 0.1, 0.1, 0.8),
      isoPt(ox, oy, 0.9, 0.1, 0.8),
      isoPt(ox, oy, 0.9, 0.9, 0.8),
      isoPt(ox, oy, 0.1, 0.9, 0.8),
    ],
    '#1E293B',
    hexToRgba(PALETTE.compute, 0.42),
    1,
  );

  // Four rubber leveling feet under low steel pedestal
  for (const [fx, fy] of [
    [0.12, 0.16],
    [0.78, 0.16],
    [0.12, 0.76],
    [0.78, 0.76],
  ]) {
    const f = rotBox(fx, fy, 0.1, 0.1, 1, 1, rot);
    drawIsoBox(ctx, ox, oy, f.x, f.y, f.w, f.h, 0.5, 2, '#0F172A', '#090D16', '#05070B');
  }

  // Low brushed-steel pedestal deck (distinctly short: z=2..4)
  drawIsoBox(ctx, ox, oy, 0.08, 0.12, 0.84, 0.78, 2, 4.5, '#334155', '#1F2937', '#0F172A');

  // Dual recessed anti-slip runner pads where PC towers sit
  for (const rx of [0.12, 0.53]) {
    const pad = rotBox(rx, 0.24, 0.35, 0.58, 1, 1, rot);
    drawIsoBox(ctx, ox, oy, pad.x, pad.y, pad.w, pad.h, 4.5, 5.2, '#0F172A', '#1E293B', '#090D16');
  }

  // Front edge bevel accent stripe indicating the "front" direction
  const fEdge = rotBox(0.14, 0.85, 0.72, 0.04, 1, 1, rot);
  drawIsoBox(
    ctx,
    ox,
    oy,
    fEdge.x,
    fEdge.y,
    fEdge.w,
    fEdge.h,
    4.5,
    5.4,
    PALETTE.compute,
    '#0E7490',
    '#155E75',
    SHADES.outlineSoft,
  );

  // Rear raised cable tray & surge power strip bar (rotates clearly across all 4 sides!)
  const tray = rotBox(0.1, 0.12, 0.8, 0.11, 1, 1, rot);
  const strip = rotBox(0.18, 0.14, 0.44, 0.07, 1, 1, rot);
  const grommet = rotBox(0.68, 0.14, 0.14, 0.07, 1, 1, rot);
  drawIsoBox(ctx, ox, oy, tray.x, tray.y, tray.w, tray.h, 4.5, 8.5, '#475569', '#334155', '#1E293B');
  drawIsoBox(ctx, ox, oy, strip.x, strip.y, strip.w, strip.h, 8.5, 10.5, '#F59E0B', '#B45309', '#78350F');
  drawIsoBox(ctx, ox, oy, grommet.x, grommet.y, grommet.w, grommet.h, 8.5, 10, '#111827', '#090D16', '#05070B');

  // Tiny green power indicator dot on the surge strip
  const led = rotPt(0.24, 0.17, 1, 1, rot);
  const ledPx = isoPt(ox, oy, led.x, led.y, 11);
  ctx.fillStyle = PALETTE.money;
  ctx.fillRect(ledPx.x - 1, ledPx.y - 1, 2, 2);

  // Subtle corner floor alignment tick
  const tick = rotPt(0.84, 0.84, 1, 1, rot);
  const tickPx = isoPt(ox, oy, tick.x, tick.y, 1);
  ctx.fillStyle = PALETTE.energy;
  ctx.fillRect(tickPx.x - 1, tickPx.y - 1, 3, 2);

  return { canvas, width: cw, height: ch, anchorX: ox, anchorY: oy };
}

function drawWorkbenchRack(rotation: GridRotation): CachedSprite {
  const rot = normalizeRotation(rotation);
  const rotated = rot === 90 || rot === 270;
  const w = rotated ? 1 : 2;
  const h = rotated ? 2 : 1;
  const cw = (w + h) * HALF_TILE_W + 24;
  const ch = (w + h) * HALF_TILE_H + 80;
  const ox = h * HALF_TILE_W + 12;
  const oy = ch - (w + h) * HALF_TILE_H - 12;
  const { canvas, ctx } = createOffscreen(cw, ch);

  // Dark steel legs
  for (const [lx, ly] of [
    [0.08, 0.08],
    [1.8, 0.08],
    [0.08, 0.8],
    [1.8, 0.8],
  ]) {
    const leg = rotBox(lx, ly, 0.12, 0.12, 2, 1, rot);
    drawIsoBox(ctx, ox, oy, leg.x, leg.y, leg.w, leg.h, 0, 26, '#334155', '#1E293B', '#0F172A');
  }

  // Lower metal shelf
  drawIsoBox(ctx, ox, oy, 0.08, 0.08, w - 0.16, h - 0.16, 8, 11, '#334155', '#1F2937', '#111827');

  // Small yellow power strip on lower shelf (rotates with orientation)
  const strip = rotBox(0.25, 0.25, 0.35, 0.2, 2, 1, rot);
  drawIsoBox(ctx, ox, oy, strip.x, strip.y, strip.w, strip.h, 11, 14, '#F59E0B', '#B45309', '#78350F');

  // Heavy wood tabletop
  drawIsoBox(
    ctx,
    ox,
    oy,
    0.02,
    0.02,
    w - 0.04,
    h - 0.04,
    26,
    31,
    SHADES.garageWoodLight,
    SHADES.garageWoodTop,
    SHADES.garageWoodDark,
  );

  // Front accent edge on tabletop
  const frontTrim = rotBox(0.12, 0.91, 1.76, 0.05, 2, 1, rot);
  drawIsoBox(ctx, ox, oy, frontTrim.x, frontTrim.y, frontTrim.w, frontTrim.h, 29, 31.2, '#0E7490', '#0891B2', '#155E75', SHADES.outlineSoft);

  // Dark anti-static mat on top
  drawIsoBox(ctx, ox, oy, 0.14, 0.14, w - 0.28, h - 0.28, 31, 32, '#243045', '#1B2436', '#131A29');

  // Top props sorted by isometric depth so rear rail never draws over tool tray
  const toolTray = rotBox(1.58, 0.2, 0.22, 0.22, 2, 1, rot);
  const rail = rotBox(0.08, 0.08, 1.84, 0.1, 2, 1, rot);
  const items = [
    {
      depth: rail.x + rail.w * 0.5 + rail.y + rail.h * 0.5,
      draw: () =>
        drawIsoBox(ctx, ox, oy, rail.x, rail.y, rail.w, rail.h, 32, 40, '#475569', '#334155', '#1E293B'),
    },
    {
      depth: toolTray.x + toolTray.w * 0.5 + toolTray.y + toolTray.h * 0.5,
      draw: () =>
        drawIsoBox(ctx, ox, oy, toolTray.x, toolTray.y, toolTray.w, toolTray.h, 32, 35, '#DC2626', '#991B1B', '#7F1D1D'),
    },
  ].sort((a, b) => a.depth - b.depth);
  for (const it of items) it.draw();

  return { canvas, width: cw, height: ch, anchorX: ox, anchorY: oy };
}

function drawServerRack(
  heightPx: number,
  labelColor: string,
  is24u: boolean,
  rotation: GridRotation,
): CachedSprite {
  const rot = normalizeRotation(rotation);
  const isSE = rot === 90 || rot === 270;
  const isRear = rot === 180 || rot === 270;
  const mainFace: 'sw' | 'se' = isSE ? 'se' : 'sw';
  const sideFace: 'sw' | 'se' = isSE ? 'sw' : 'se';

  const cw = TILE_W + 24;
  const ch = TILE_H + heightPx + 36;
  const ox = Math.round(cw / 2);
  const oy = ch - TILE_H - 10;
  const { canvas, ctx } = createOffscreen(cw, ch);

  // Floor casters / plinth shadow
  drawIsoBox(ctx, ox, oy, 0.1, 0.1, 0.8, 0.8, 0, 4, '#111827', '#090D16', '#05070B');

  // Main cabinet body
  drawIsoBox(
    ctx,
    ox,
    oy,
    0.1,
    0.1,
    0.8,
    0.8,
    4,
    heightPx,
    SHADES.rackTop,
    SHADES.rackBody,
    SHADES.rackSide,
  );

  // Top cable chimney / exhaust fan grille for 24U
  if (is24u) {
    drawIsoBox(ctx, ox, oy, 0.22, 0.22, 0.56, 0.56, heightPx, heightPx + 5, '#1F2937', '#111827', '#090D16');
    const fanA = isoPt(ox, oy, 0.5, 0.5, heightPx + 5);
    ctx.fillStyle = '#0B1120';
    ctx.beginPath();
    ctx.ellipse(fanA.x, fanA.y, 10, 5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = hexToRgba(PALETTE.compute, 0.45);
    ctx.lineWidth = 1;
    ctx.stroke();
  } else {
    const topL = isoPt(ox, oy, 0.25, 0.25, heightPx);
    const topR = isoPt(ox, oy, 0.75, 0.25, heightPx);
    const topB = isoPt(ox, oy, 0.75, 0.75, heightPx);
    const topF = isoPt(ox, oy, 0.25, 0.75, heightPx);
    fillPoly(ctx, [topL, topR, topB, topF], '#1F2937', '#111827');
  }

  // Directional top edge indicator bar pointing to the front edge of the rack
  const frontTopEdge = rotBox(0.18, 0.82, 0.64, 0.06, 1, 1, rot);
  drawIsoBox(
    ctx,
    ox,
    oy,
    frontTopEdge.x,
    frontTopEdge.y,
    frontTopEdge.w,
    frontTopEdge.h,
    heightPx,
    heightPx + 1.5,
    labelColor,
    labelColor,
    labelColor,
    SHADES.outlineSoft,
  );

  const bayTop = heightPx - 6;
  const bayBot = 9;

  if (!isRear) {
    // Front door: recessed server rail cavity
    drawFacePoly(ctx, ox, oy, mainFace, 0.901, 0.17, 0.83, bayBot, bayTop, SHADES.rackVent, SHADES.rackRail, 1);

    // Subtle horizontal empty slot rails
    const bayRows = is24u ? 8 : 5;
    for (let i = 1; i < bayRows; i++) {
      const z = bayBot + ((bayTop - bayBot) * i) / bayRows;
      drawFaceLine(ctx, ox, oy, mainFace, 0.902, 0.19, z, 0.81, z, hexToRgba('#475569', 0.45), 1);
    }

    // Top brand stripe & vertical cyan rail posts
    drawFaceLine(ctx, ox, oy, mainFace, 0.903, 0.14, heightPx - 2, 0.86, heightPx - 2, labelColor, 2);
    for (const rx of [0.21, 0.79]) {
      drawFaceLine(ctx, ox, oy, mainFace, 0.903, rx, bayBot, rx, bayTop, hexToRgba(PALETTE.compute, 0.35), 1);
    }
  } else {
    // Rear service face: perforated exhaust mesh, dual cable whips, PDU strip & lock latch
    drawFacePoly(ctx, ox, oy, mainFace, 0.901, 0.16, 0.84, bayBot, bayTop, '#0F1521', '#334155', 1);
    for (let z = bayBot + 3; z < bayTop; z += 4) {
      drawFaceLine(ctx, ox, oy, mainFace, 0.902, 0.2, z, 0.8, z, hexToRgba('#334155', 0.65), 1);
    }
    // Dual vertical braided power/fiber whips exiting into floor grommet
    drawFaceLine(ctx, ox, oy, mainFace, 0.904, 0.28, 6, 0.28, bayTop - 2, '#D97706', 2);
    drawFaceLine(ctx, ox, oy, mainFace, 0.904, 0.72, 6, 0.72, bayTop - 2, '#0284C7', 2);
    // Silver rear service handle latch
    drawFaceLine(ctx, ox, oy, mainFace, 0.905, 0.5, bayBot + 8, 0.5, bayBot + 16, '#94A3B8', 2);
    // Rear muted amber/slate bar (distinct from bright cyan/purple front header)
    drawFaceLine(ctx, ox, oy, mainFace, 0.903, 0.16, heightPx - 2, 0.84, heightPx - 2, '#64748B', 2);
  }

  // Side ventilation grille lines on the perpendicular side face
  for (let z = 12; z < heightPx - 8; z += 6) {
    drawFaceLine(ctx, ox, oy, sideFace, 0.901, 0.2, z, 0.8, z, hexToRgba('#000000', 0.55), 1);
  }

  return { canvas, width: cw, height: ch, anchorX: ox, anchorY: oy };
}

function drawRack42u(rotation: GridRotation): CachedSprite {
  const rot = normalizeRotation(rotation);
  const isSE = rot === 90 || rot === 270;
  const isRear = rot === 180 || rot === 270;
  const mainFace: 'sw' | 'se' = isSE ? 'se' : 'sw';
  const sideFace: 'sw' | 'se' = isSE ? 'sw' : 'se';

  const heightPx = 88;
  const cw = TILE_W + 28;
  const ch = TILE_H + heightPx + 42;
  const ox = Math.round(cw / 2);
  const oy = ch - TILE_H - 10;
  const { canvas, ctx } = createOffscreen(cw, ch);

  // Heavy bolted leveling plinth
  drawIsoBox(ctx, ox, oy, 0.08, 0.08, 0.84, 0.84, 0, 5, '#0F172A', '#070B12', '#030509');

  // Tall dense enterprise cabinet
  drawIsoBox(
    ctx,
    ox,
    oy,
    0.08,
    0.08,
    0.84,
    0.84,
    5,
    heightPx,
    SHADES.rack42uTop,
    SHADES.rack42uBody,
    SHADES.rack42uSide,
  );

  // Dual roof exhaust fan pods & rotated overhead fiber waterfall tray
  drawIsoBox(ctx, ox, oy, 0.16, 0.16, 0.68, 0.68, heightPx, heightPx + 6, '#1E293B', '#0F172A', '#090D16');
  for (const [fx, fy] of [
    [0.36, 0.45],
    [0.64, 0.45],
  ]) {
    const fp = rotPt(fx, fy, 1, 1, rot);
    const fan = isoPt(ox, oy, fp.x, fp.y, heightPx + 6);
    ctx.fillStyle = '#05080F';
    ctx.beginPath();
    ctx.ellipse(fan.x, fan.y, 7.5, 3.8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = hexToRgba(PALETTE.compute, 0.55);
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  const wfa = rotPt(0.22, 0.14, 1, 1, rot);
  const wfb = rotPt(0.78, 0.14, 1, 1, rot);
  const wf1 = isoPt(ox, oy, wfa.x, wfa.y, heightPx + 7);
  const wf2 = isoPt(ox, oy, wfb.x, wfb.y, heightPx + 7);
  ctx.strokeStyle = PALETTE.compute;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(wf1.x, wf1.y);
  ctx.lineTo(wf2.x, wf2.y);
  ctx.stroke();

  const bayTop = heightPx - 6;
  const bayBot = 9;

  if (!isRear) {
    // Deep front perforated bay cavity
    drawFacePoly(ctx, ox, oy, mainFace, 0.922, 0.15, 0.85, bayBot, bayTop, '#070B14', '#334155', 1);

    // 12 dense horizontal server slot guide rails
    const bayRows = 12;
    for (let i = 1; i < bayRows; i++) {
      const z = bayBot + ((bayTop - bayBot) * i) / bayRows;
      drawFaceLine(ctx, ox, oy, mainFace, 0.923, 0.17, z, 0.83, z, hexToRgba('#475569', 0.4), 1);
    }

    // Subtle perforated hex/mesh diagonal sheen across door frame
    for (let z = bayBot + 4; z < bayTop; z += 5) {
      drawFaceLine(ctx, ox, oy, mainFace, 0.924, 0.18, z, 0.82, z + 2, hexToRgba('#64748B', 0.18), 1);
    }

    // Dual vertical zero-U PDU power rails (cyan & purple accents)
    drawFaceLine(ctx, ox, oy, mainFace, 0.924, 0.17, bayBot, 0.17, bayTop, hexToRgba(PALETTE.compute, 0.55), 1.5);
    drawFaceLine(ctx, ox, oy, mainFace, 0.924, 0.83, bayBot, 0.83, bayTop, hexToRgba(PALETTE.ai, 0.55), 1.5);

    // Top luminous enterprise header bar
    drawFaceLine(ctx, ox, oy, mainFace, 0.925, 0.12, heightPx - 2, 0.88, heightPx - 2, PALETTE.compute, 2);
  } else {
    // Enterprise rear dual-door exhaust mesh + dual zero-U PDU bars + dense fiber trunks
    drawFacePoly(ctx, ox, oy, mainFace, 0.922, 0.14, 0.86, bayBot, bayTop, '#0C121D', '#475569', 1);
    // Vertical split seam
    drawFaceLine(ctx, ox, oy, mainFace, 0.923, 0.5, bayBot, 0.5, bayTop, '#020617', 1.5);
    // Exhaust mesh slats
    for (let z = bayBot + 4; z < bayTop; z += 4) {
      drawFaceLine(ctx, ox, oy, mainFace, 0.923, 0.18, z, 0.82, z, hexToRgba('#334155', 0.7), 1);
    }
    // Thick redundant orange/cyan rear cable whips
    drawFaceLine(ctx, ox, oy, mainFace, 0.925, 0.24, 7, 0.24, bayTop - 2, PALETTE.energy, 2.2);
    drawFaceLine(ctx, ox, oy, mainFace, 0.925, 0.76, 7, 0.76, bayTop - 2, PALETTE.pipeHot, 2.2);
    // Dual swing-handle latches
    drawFaceLine(ctx, ox, oy, mainFace, 0.926, 0.44, 34, 0.44, 46, '#CBD5E1', 1.5);
    drawFaceLine(ctx, ox, oy, mainFace, 0.926, 0.56, 34, 0.56, 46, '#CBD5E1', 1.5);
    // Muted amber rear header bar
    drawFaceLine(ctx, ox, oy, mainFace, 0.925, 0.12, heightPx - 2, 0.88, heightPx - 2, '#94A3B8', 2);
  }

  // Enterprise side perforated exhaust louver lines
  for (let z = 11; z < heightPx - 7; z += 5) {
    drawFaceLine(ctx, ox, oy, sideFace, 0.921, 0.16, z, 0.84, z, hexToRgba('#000000', 0.65), 1);
  }

  return { canvas, width: cw, height: ch, anchorX: ox, anchorY: oy };
}

function drawRack48uHd(rotation: GridRotation): CachedSprite {
  const rot = normalizeRotation(rotation);
  const isSE = rot === 90 || rot === 270;
  const isRear = rot === 180 || rot === 270;
  const mainFace: 'sw' | 'se' = isSE ? 'se' : 'sw';
  const sideFace: 'sw' | 'se' = isSE ? 'sw' : 'se';

  const heightPx = 96;
  const cw = TILE_W + 30;
  const ch = TILE_H + heightPx + 44;
  const ox = Math.round(cw / 2);
  const oy = ch - TILE_H - 10;
  const { canvas, ctx } = createOffscreen(cw, ch);

  drawIsoBox(ctx, ox, oy, 0.07, 0.07, 0.86, 0.86, 0, 5, '#0B1220', '#060910', '#020408');

  drawIsoBox(
    ctx,
    ox,
    oy,
    0.07,
    0.07,
    0.86,
    0.86,
    5,
    heightPx,
    SHADES.rack48uTop,
    SHADES.rack48uBody,
    SHADES.rack48uSide,
  );

  drawIsoBox(ctx, ox, oy, 0.14, 0.14, 0.72, 0.72, heightPx, heightPx + 7, '#1E293B', '#0F172A', '#090D16');
  for (const [fx, fy] of [
    [0.34, 0.42],
    [0.5, 0.5],
    [0.66, 0.42],
  ]) {
    const fp = rotPt(fx, fy, 1, 1, rot);
    const fan = isoPt(ox, oy, fp.x, fp.y, heightPx + 7);
    ctx.fillStyle = '#04070E';
    ctx.beginPath();
    ctx.ellipse(fan.x, fan.y, 6.2, 3.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = hexToRgba(PALETTE.compute, 0.6);
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  const bayTop = heightPx - 6;
  const bayBot = 9;

  if (!isRear) {
    drawFacePoly(ctx, ox, oy, mainFace, 0.932, 0.14, 0.86, bayBot, bayTop, '#050910', '#334155', 1);
    const bayRows = 14;
    for (let i = 1; i < bayRows; i++) {
      const z = bayBot + ((bayTop - bayBot) * i) / bayRows;
      drawFaceLine(ctx, ox, oy, mainFace, 0.933, 0.16, z, 0.84, z, hexToRgba('#475569', 0.42), 1);
    }
    drawFaceLine(ctx, ox, oy, mainFace, 0.934, 0.16, bayBot, 0.16, bayTop, hexToRgba(PALETTE.compute, 0.62), 1.5);
    drawFaceLine(ctx, ox, oy, mainFace, 0.934, 0.84, bayBot, 0.84, bayTop, hexToRgba(PALETTE.ai, 0.55), 1.5);
    drawFaceLine(ctx, ox, oy, mainFace, 0.935, 0.12, heightPx - 2, 0.88, heightPx - 2, PALETTE.compute, 2.2);
    const badge = facePt(ox, oy, mainFace, 0.936, 0.5, heightPx - 8);
    ctx.fillStyle = hexToRgba(PALETTE.compute, 0.85);
    ctx.fillRect(badge.x - 5, badge.y - 1, 10, 2);
  } else {
    drawFacePoly(ctx, ox, oy, mainFace, 0.932, 0.13, 0.87, bayBot, bayTop, '#0A101A', '#475569', 1);
    drawFaceLine(ctx, ox, oy, mainFace, 0.933, 0.5, bayBot, 0.5, bayTop, '#020617', 1.5);
    for (let z = bayBot + 3; z < bayTop; z += 3.5) {
      drawFaceLine(ctx, ox, oy, mainFace, 0.933, 0.17, z, 0.83, z, hexToRgba('#334155', 0.7), 1);
    }
    drawFaceLine(ctx, ox, oy, mainFace, 0.935, 0.22, 7, 0.22, bayTop - 2, PALETTE.energy, 2.2);
    drawFaceLine(ctx, ox, oy, mainFace, 0.935, 0.78, 7, 0.78, bayTop - 2, PALETTE.pipeCold, 2.2);
    drawFaceLine(ctx, ox, oy, mainFace, 0.935, 0.12, heightPx - 2, 0.88, heightPx - 2, '#94A3B8', 2);
  }

  for (let z = 11; z < heightPx - 7; z += 4.5) {
    drawFaceLine(ctx, ox, oy, sideFace, 0.931, 0.15, z, 0.85, z, hexToRgba('#000000', 0.62), 1);
  }

  return { canvas, width: cw, height: ch, anchorX: ox, anchorY: oy };
}

function drawUpsBasic(rotation: GridRotation): CachedSprite {
  const rot = normalizeRotation(rotation);
  const isSE = rot === 90 || rot === 270;
  const isRear = rot === 180 || rot === 270;
  const mainFace: 'sw' | 'se' = isSE ? 'se' : 'sw';
  const sideFace: 'sw' | 'se' = isSE ? 'sw' : 'se';

  const heightPx = 38;
  const cw = TILE_W + 20;
  const ch = TILE_H + heightPx + 32;
  const ox = Math.round(cw / 2);
  const oy = ch - TILE_H - 10;
  const { canvas, ctx } = createOffscreen(cw, ch);

  // Rubberized floor feet
  drawIsoBox(ctx, ox, oy, 0.22, 0.2, 0.56, 0.6, 0, 3, '#090D16', '#05070B', '#020408');

  // Compact matte charcoal battery tower body (square core for crisp 4-dir faces)
  drawIsoBox(
    ctx,
    ox,
    oy,
    0.18,
    0.18,
    0.64,
    0.64,
    3,
    heightPx,
    SHADES.upsTop,
    SHADES.upsBody,
    SHADES.upsSide,
  );

  if (!isRear) {
    // Lower battery intake grille
    drawFacePoly(ctx, ox, oy, mainFace, 0.823, 0.26, 0.74, 6, 18, '#0B1120', '#334155', 1);
    for (let z = 9; z <= 15; z += 3) {
      drawFaceLine(ctx, ox, oy, mainFace, 0.825, 0.28, z, 0.72, z, '#334155', 1);
    }

    // Front recessed OLED charge display panel (live LED bars drawn in effects.ts)
    drawFacePoly(ctx, ox, oy, mainFace, 0.823, 0.27, 0.73, 22, 33, '#090D16', '#475569', 1);

    // Amber accent stripe along upper bezel
    drawFaceLine(ctx, ox, oy, mainFace, 0.824, 0.24, heightPx - 2, 0.76, heightPx - 2, PALETTE.energy, 2);
  } else {
    // Rear service face: IEC output socket strip, red circuit breaker & exhaust fan
    drawFacePoly(ctx, ox, oy, mainFace, 0.823, 0.24, 0.76, 6, 33, '#111827', '#334155', 1);
    // 4 dark recessed IEC power sockets
    for (const u of [0.3, 0.42, 0.54, 0.66]) {
      drawFacePoly(ctx, ox, oy, mainFace, 0.826, u, u + 0.08, 12, 18, '#020617', '#475569', 0.8);
    }
    // Red reset breaker switch
    drawFacePoly(ctx, ox, oy, mainFace, 0.826, 0.3, 0.44, 24, 29, PALETTE.danger, '#7F1D1D', 0.8);
    // Rear exhaust fan circle
    const fanC = facePt(ox, oy, mainFace, 0.827, 0.62, 26);
    ctx.fillStyle = '#020617';
    ctx.beginPath();
    ctx.arc(fanC.x, fanC.y, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // Top orange lightning badge + rotated cable gland
  const bTop = isoPt(ox, oy, 0.5, 0.5, heightPx + 0.5);
  ctx.fillStyle = PALETTE.energy;
  ctx.fillRect(bTop.x - 2, bTop.y - 1, 4, 2);
  const gland = rotBox(0.62, 0.24, 0.12, 0.12, 1, 1, rot);
  drawIsoBox(ctx, ox, oy, gland.x, gland.y, gland.w, gland.h, heightPx, heightPx + 4, '#475569', '#334155', '#1E293B');

  // Side heat-sink louvers on perpendicular face
  for (let z = 10; z < heightPx - 6; z += 5) {
    drawFaceLine(ctx, ox, oy, sideFace, 0.822, 0.28, z, 0.72, z, hexToRgba('#000000', 0.5), 1);
  }

  return { canvas, width: cw, height: ch, anchorX: ox, anchorY: oy };
}

function drawUpsIndustrial(rotation: GridRotation): CachedSprite {
  const rot = normalizeRotation(rotation);
  const rotated = rot === 90 || rot === 270;
  const isRear = rot === 180 || rot === 270;
  const mainFace: 'sw' | 'se' = rotated ? 'se' : 'sw';
  const w = rotated ? 1 : 2;
  const h = rotated ? 2 : 1;
  const cw = (w + h) * HALF_TILE_W + 30;
  const ch = (w + h) * HALF_TILE_H + 98;
  const ox = h * HALF_TILE_W + 15;
  const oy = ch - (w + h) * HALF_TILE_H - 12;
  const { canvas, ctx } = createOffscreen(cw, ch);

  // Heavy industrial steel plinth with warning stripes
  drawIsoBox(ctx, ox, oy, 0.04, 0.04, w - 0.08, h - 0.08, 0, 7, '#27272A', '#18181B', '#09090B');
  ctx.setLineDash([5, 4]);
  drawFaceLine(ctx, ox, oy, mainFace, 0.962, 0.08, 4, 1.92, 4, SHADES.hazardYellow, 2.5);
  ctx.setLineDash([]);

  // Main dual-bay heavy battery cabinet
  const bodyH = 54;
  drawIsoBox(
    ctx,
    ox,
    oy,
    0.06,
    0.06,
    w - 0.12,
    h - 0.12,
    7,
    bodyH,
    SHADES.upsTop,
    SHADES.upsBody,
    SHADES.upsSide,
  );

  // Double door vertical seam on wide face
  drawFaceLine(ctx, ox, oy, mainFace, 0.944, 1.0, 10, 1.0, bodyH - 4, '#090D16', 1.5);

  if (!isRear) {
    // Front doors: handles + dual recessed status gauge panels + louvers + HV diamond
    for (const hu of [0.88, 1.12]) {
      drawFaceLine(ctx, ox, oy, mainFace, 0.946, hu, 24, hu, 34, '#94A3B8', 2);
    }

    for (const gu of [0.24, 1.24]) {
      drawFacePoly(ctx, ox, oy, mainFace, 0.945, gu, gu + 0.52, 31, 45, '#090D16', '#475569', 1);
      for (let z = 13; z <= 25; z += 4) {
        drawFaceLine(ctx, ox, oy, mainFace, 0.945, gu, z, gu + 0.52, z, '#334155', 1);
      }
    }

    // High-voltage warning diamond on cabinet face
    const dTop = facePt(ox, oy, mainFace, 0.947, 0.5, 26);
    const dBot = facePt(ox, oy, mainFace, 0.947, 0.5, 16);
    const dL = facePt(ox, oy, mainFace, 0.947, 0.4, 21);
    const dR = facePt(ox, oy, mainFace, 0.947, 0.6, 21);
    fillPoly(ctx, [dTop, dR, dBot, dL], SHADES.hazardYellow, SHADES.hazardBlack, 1);
  } else {
    // Rear service bays: triple exhaust grilles & heavy copper busbar lugs
    for (const gu of [0.18, 0.78, 1.38]) {
      drawFacePoly(ctx, ox, oy, mainFace, 0.945, gu, gu + 0.44, 12, 44, '#0B1120', '#334155', 1);
      for (let z = 16; z <= 40; z += 4) {
        drawFaceLine(ctx, ox, oy, mainFace, 0.946, gu + 0.04, z, gu + 0.4, z, '#334155', 1);
      }
    }
    // Armored feeder conduits running vertically down rear face
    drawFaceLine(ctx, ox, oy, mainFace, 0.947, 0.68, 7, 0.68, bodyH - 4, PALETTE.energy, 2.5);
    drawFaceLine(ctx, ox, oy, mainFace, 0.947, 1.3, 7, 1.3, bodyH - 4, '#64748B', 2.5);
  }

  // Top amber busbar & armored conduit risers rotated cleanly
  drawIsoBox(ctx, ox, oy, 0.14, 0.14, w - 0.28, h - 0.28, bodyH, bodyH + 5, '#334155', '#1E293B', '#0F172A');
  const busA = rotPt(0.18, 0.88, 2, 1, rot);
  const busB = rotPt(1.82, 0.88, 2, 1, rot);
  const bus1 = isoPt(ox, oy, busA.x, busA.y, bodyH + 1);
  const bus2 = isoPt(ox, oy, busB.x, busB.y, bodyH + 1);
  ctx.strokeStyle = isRear ? '#94A3B8' : PALETTE.energy;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(bus1.x, bus1.y);
  ctx.lineTo(bus2.x, bus2.y);
  ctx.stroke();

  // Heavy conduit risers along back corner
  for (const offset of [0.22, 0.42]) {
    const r = rotPt(offset, 0.18, 2, 1, rot);
    const c1 = isoPt(ox, oy, r.x, r.y, bodyH + 5);
    const c2 = isoPt(ox, oy, r.x, r.y, bodyH + 14);
    ctx.strokeStyle = '#64748B';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(c1.x, c1.y);
    ctx.lineTo(c2.x, c2.y);
    ctx.stroke();
  }

  return { canvas, width: cw, height: ch, anchorX: ox, anchorY: oy };
}

function drawUpsMegawattBank(rotation: GridRotation): CachedSprite {
  const rot = normalizeRotation(rotation);
  const isRear = rot === 180 || rot === 270;
  const rotated = rot === 90 || rot === 270;
  const mainFace: 'sw' | 'se' = rotated ? 'se' : 'sw';
  const w = 2;
  const h = 2;
  const cw = (w + h) * HALF_TILE_W + 34;
  const ch = (w + h) * HALF_TILE_H + 112;
  const ox = h * HALF_TILE_W + 17;
  const oy = ch - (w + h) * HALF_TILE_H - 12;
  const { canvas, ctx } = createOffscreen(cw, ch);

  drawIsoBox(ctx, ox, oy, 0.05, 0.05, w - 0.1, h - 0.1, 0, 8, '#1F2937', '#111827', '#070B12');
  ctx.setLineDash([6, 4]);
  drawFaceLine(ctx, ox, oy, mainFace, 1.955, 0.1, 4, 1.9, 4, SHADES.hazardYellow, 2.6);
  ctx.setLineDash([]);

  const bodyH = 62;
  drawIsoBox(
    ctx,
    ox,
    oy,
    0.08,
    0.08,
    w - 0.16,
    h - 0.16,
    8,
    bodyH,
    SHADES.upsMwTop,
    SHADES.upsMwBody,
    SHADES.upsMwSide,
  );

  drawFaceLine(ctx, ox, oy, mainFace, 1.925, 1.0, 12, 1.0, bodyH - 4, '#090D16', 1.6);

  if (!isRear) {
    for (const gu of [0.22, 1.18]) {
      drawFacePoly(ctx, ox, oy, mainFace, 1.926, gu, gu + 0.58, 18, 52, '#090D16', '#475569', 1);
      for (let z = 22; z <= 48; z += 5) {
        drawFaceLine(ctx, ox, oy, mainFace, 1.927, gu + 0.04, z, gu + 0.54, z, '#334155', 1);
      }
    }
    for (const hu of [0.86, 1.14]) {
      drawFaceLine(ctx, ox, oy, mainFace, 1.928, hu, 28, hu, 40, '#CBD5E1', 2);
    }
    const dTop = facePt(ox, oy, mainFace, 1.93, 1.0, 30);
    const dBot = facePt(ox, oy, mainFace, 1.93, 1.0, 18);
    const dL = facePt(ox, oy, mainFace, 1.93, 0.88, 24);
    const dR = facePt(ox, oy, mainFace, 1.93, 1.12, 24);
    fillPoly(ctx, [dTop, dR, dBot, dL], SHADES.hazardYellow, SHADES.hazardBlack, 1);
  } else {
    for (const gu of [0.18, 0.78, 1.38]) {
      drawFacePoly(ctx, ox, oy, mainFace, 1.926, gu, gu + 0.42, 14, 52, '#0B1120', '#334155', 1);
      for (let z = 18; z <= 48; z += 4) {
        drawFaceLine(ctx, ox, oy, mainFace, 1.927, gu + 0.04, z, gu + 0.38, z, '#334155', 1);
      }
    }
    drawFaceLine(ctx, ox, oy, mainFace, 1.929, 0.55, 8, 0.55, bodyH - 4, PALETTE.energy, 2.6);
    drawFaceLine(ctx, ox, oy, mainFace, 1.929, 1.45, 8, 1.45, bodyH - 4, SHADES.upsCyan, 2.4);
  }

  drawIsoBox(ctx, ox, oy, 0.16, 0.16, w - 0.32, h - 0.32, bodyH, bodyH + 6, '#334155', '#1E293B', '#0F172A');
  const busA = rotPt(0.22, 1.78, 2, 2, rot);
  const busB = rotPt(1.78, 1.78, 2, 2, rot);
  const bus1 = isoPt(ox, oy, busA.x, busA.y, bodyH + 2);
  const bus2 = isoPt(ox, oy, busB.x, busB.y, bodyH + 2);
  ctx.strokeStyle = isRear ? '#94A3B8' : PALETTE.energy;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(bus1.x, bus1.y);
  ctx.lineTo(bus2.x, bus2.y);
  ctx.stroke();

  for (const offset of [0.28, 0.5, 1.5]) {
    const r = rotPt(offset, 0.22, 2, 2, rot);
    const c1 = isoPt(ox, oy, r.x, r.y, bodyH + 6);
    const c2 = isoPt(ox, oy, r.x, r.y, bodyH + 16);
    ctx.strokeStyle = '#64748B';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(c1.x, c1.y);
    ctx.lineTo(c2.x, c2.y);
    ctx.stroke();
  }

  return { canvas, width: cw, height: ch, anchorX: ox, anchorY: oy };
}

function drawLiquidCoolingUnit(rotation: GridRotation): CachedSprite {
  const rot = normalizeRotation(rotation);
  const rotated = rot === 90 || rot === 270;
  const isRear = rot === 180 || rot === 270;
  const mainFace: 'sw' | 'se' = rotated ? 'se' : 'sw';
  const w = rotated ? 1 : 2;
  const h = rotated ? 2 : 1;
  const cw = (w + h) * HALF_TILE_W + 32;
  const ch = (w + h) * HALF_TILE_H + 106;
  const ox = h * HALF_TILE_W + 16;
  const oy = ch - (w + h) * HALF_TILE_H - 12;
  const { canvas, ctx } = createOffscreen(cw, ch);

  // Stainless steel drip pan / base skid
  drawIsoBox(ctx, ox, oy, 0.04, 0.04, w - 0.08, h - 0.08, 0, 7, '#475569', '#334155', '#1E293B');

  // Sleek anodized CDU enclosure
  const bodyH = 58;
  drawIsoBox(
    ctx,
    ox,
    oy,
    0.06,
    0.06,
    w - 0.12,
    h - 0.12,
    7,
    bodyH,
    SHADES.cduTop,
    SHADES.cduBody,
    SHADES.cduSide,
  );

  if (!isRear) {
    // Dark recessed coolant manifold window on front face (aligned with rotBox!)
    const winU0 = rotated ? 2 - 1.18 : 0.16;
    const winU1 = rotated ? 2 - 0.16 : 1.18;
    drawFacePoly(ctx, ox, oy, mainFace, 0.944, winU0, winU1, 14, 51, '#0B1526', '#334155', 1.2);

    // Glowing cyan supply & warm return vertical coolant tubes inside window
    for (let i = 0; i < 3; i++) {
      const uRaw = 0.3 + i * 0.28;
      const u = rotated ? 2 - uRaw : uRaw;
      drawFaceLine(ctx, ox, oy, mainFace, 0.948, u, 16, u, 48, i === 2 ? '#FB923C' : SHADES.upsCyan, 3.5);
      drawFaceLine(ctx, ox, oy, mainFace, 0.95, u, 16, u, 48, i === 2 ? '#FED7AA' : '#CFFAFE', 1);
    }

    // Telemetry panel + dual circular pressure gauges
    const panelBox = rotBox(1.3, 0.91, 0.56, 0.06, 2, 1, rot);
    drawIsoBox(ctx, ox, oy, panelBox.x, panelBox.y, panelBox.w, panelBox.h, 20, 48, '#1E293B', '#0F172A', '#020617');
    for (const guRaw of [1.44, 1.72]) {
      const gu = rotated ? 2 - guRaw : guRaw;
      const gCenter = facePt(ox, oy, mainFace, 0.972, gu, 40);
      ctx.fillStyle = '#F8FAFC';
      ctx.beginPath();
      ctx.arc(gCenter.x, gCenter.y, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    const lcd = facePt(ox, oy, mainFace, 0.972, rotated ? 2 - 1.58 : 1.42, 28);
    ctx.fillStyle = '#083344';
    ctx.fillRect(lcd.x - 1, lcd.y - 2, 12, 7);
    ctx.fillStyle = SHADES.upsCyan;
    ctx.fillRect(lcd.x + 1, lcd.y, 8, 2);
  } else {
    // Rear service face: insulated supply/return headers & brass ball valves
    drawFacePoly(ctx, ox, oy, mainFace, 0.944, 0.14, 1.86, 12, 50, '#334155', '#1E293B', 1.2);
    // Horizontal insulated manifolds
    drawFaceLine(ctx, ox, oy, mainFace, 0.948, 0.2, 42, 1.8, 42, PALETTE.pipeCold, 4);
    drawFaceLine(ctx, ox, oy, mainFace, 0.948, 0.2, 26, 1.8, 26, PALETTE.pipeHot, 4);
    // Vertical service drops + brass valve squares
    for (const vu of [0.46, 0.98, 1.5]) {
      drawFaceLine(ctx, ox, oy, mainFace, 0.947, vu, 10, vu, 48, '#94A3B8', 2);
      const val = facePt(ox, oy, mainFace, 0.952, vu, 34);
      ctx.fillStyle = '#EAB308';
      ctx.fillRect(val.x - 2, val.y - 2, 4, 4);
    }
  }

  // Cyan coolant header accent stripe
  drawFaceLine(ctx, ox, oy, mainFace, 0.945, 0.1, bodyH - 2, 1.9, bodyH - 2, isRear ? '#94A3B8' : SHADES.upsCyan, 2);

  // Top dual coolant pump domes & overhead supply pipes
  const pumpPts = [
    rotPt(0.55, 0.5, 2, 1, rot),
    rotPt(1.45, 0.5, 2, 1, rot),
  ];
  for (const pp of pumpPts) {
    drawIsoBox(ctx, ox, oy, pp.x - 0.22, pp.y - 0.22, 0.44, 0.44, bodyH, bodyH + 8, '#334155', '#1E293B', '#0F172A');
    const dome = isoPt(ox, oy, pp.x, pp.y, bodyH + 9);
    ctx.fillStyle = '#0EA5E9';
    ctx.beginPath();
    ctx.ellipse(dome.x, dome.y, 7, 3.5, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  const pA = rotPt(0.3, 0.5, 2, 1, rot);
  const pB = rotPt(1.7, 0.5, 2, 1, rot);
  const pipeL = isoPt(ox, oy, pA.x, pA.y, bodyH + 11);
  const pipeR = isoPt(ox, oy, pB.x, pB.y, bodyH + 11);
  ctx.strokeStyle = SHADES.upsCyan;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(pipeL.x, pipeL.y);
  ctx.lineTo(pipeR.x, pipeR.y);
  ctx.stroke();

  return { canvas, width: cw, height: ch, anchorX: ox, anchorY: oy };
}

function drawCduCoolingUnit(rotation: GridRotation): CachedSprite {
  const rot = normalizeRotation(rotation);
  const rotated = rot === 90 || rot === 270;
  const isRear = rot === 180 || rot === 270;
  const mainFace: 'sw' | 'se' = rotated ? 'se' : 'sw';
  const w = 2;
  const h = 2;
  const cw = (w + h) * HALF_TILE_W + 36;
  const ch = (w + h) * HALF_TILE_H + 118;
  const ox = h * HALF_TILE_W + 18;
  const oy = ch - (w + h) * HALF_TILE_H - 12;
  const { canvas, ctx } = createOffscreen(cw, ch);

  drawIsoBox(ctx, ox, oy, 0.05, 0.05, w - 0.1, h - 0.1, 0, 8, '#64748B', '#334155', '#1E293B');

  const bodyH = 64;
  drawIsoBox(
    ctx,
    ox,
    oy,
    0.08,
    0.08,
    w - 0.16,
    h - 0.16,
    8,
    bodyH,
    SHADES.cduHallTop,
    SHADES.cduHallBody,
    SHADES.cduHallSide,
  );

  if (!isRear) {
    drawFacePoly(ctx, ox, oy, mainFace, 1.925, 0.18, 1.82, 16, 56, '#0B1526', '#334155', 1.2);
    for (let i = 0; i < 4; i++) {
      const u = 0.38 + i * 0.34;
      drawFaceLine(ctx, ox, oy, mainFace, 1.93, u, 18, u, 54, i === 3 ? '#FB923C' : SHADES.upsCyan, 3.4);
      drawFaceLine(ctx, ox, oy, mainFace, 1.932, u, 18, u, 54, i === 3 ? '#FED7AA' : '#CFFAFE', 1);
    }
    const lcd = facePt(ox, oy, mainFace, 1.934, 1.55, 30);
    ctx.fillStyle = '#083344';
    ctx.fillRect(lcd.x - 2, lcd.y - 3, 14, 8);
    ctx.fillStyle = SHADES.upsCyan;
    ctx.fillRect(lcd.x, lcd.y - 1, 10, 2);
    for (const gu of [0.42, 0.72]) {
      const gCenter = facePt(ox, oy, mainFace, 1.934, gu, 46);
      ctx.fillStyle = '#F8FAFC';
      ctx.beginPath();
      ctx.arc(gCenter.x, gCenter.y, 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  } else {
    drawFacePoly(ctx, ox, oy, mainFace, 1.925, 0.16, 1.84, 14, 56, '#334155', '#1E293B', 1.2);
    drawFaceLine(ctx, ox, oy, mainFace, 1.93, 0.22, 46, 1.78, 46, PALETTE.pipeCold, 4);
    drawFaceLine(ctx, ox, oy, mainFace, 1.93, 0.22, 28, 1.78, 28, PALETTE.pipeHot, 4);
    for (const vu of [0.48, 1.0, 1.52]) {
      drawFaceLine(ctx, ox, oy, mainFace, 1.929, vu, 12, vu, 54, '#94A3B8', 2);
      const val = facePt(ox, oy, mainFace, 1.934, vu, 36);
      ctx.fillStyle = '#EAB308';
      ctx.fillRect(val.x - 2, val.y - 2, 4, 4);
    }
  }

  drawFaceLine(ctx, ox, oy, mainFace, 1.926, 0.12, bodyH - 2, 1.88, bodyH - 2, isRear ? '#94A3B8' : SHADES.upsCyan, 2.2);

  const pumpPts = [rotPt(0.55, 0.7, 2, 2, rot), rotPt(1.45, 0.7, 2, 2, rot), rotPt(1.0, 1.35, 2, 2, rot)];
  for (const pp of pumpPts) {
    drawIsoBox(ctx, ox, oy, pp.x - 0.2, pp.y - 0.2, 0.4, 0.4, bodyH, bodyH + 8, '#334155', '#1E293B', '#0F172A');
    const dome = isoPt(ox, oy, pp.x, pp.y, bodyH + 9);
    ctx.fillStyle = '#0EA5E9';
    ctx.beginPath();
    ctx.ellipse(dome.x, dome.y, 6.5, 3.2, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  const pA = rotPt(0.28, 0.7, 2, 2, rot);
  const pB = rotPt(1.72, 0.7, 2, 2, rot);
  const pipeL = isoPt(ox, oy, pA.x, pA.y, bodyH + 11);
  const pipeR = isoPt(ox, oy, pB.x, pB.y, bodyH + 11);
  ctx.strokeStyle = SHADES.upsCyan;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(pipeL.x, pipeL.y);
  ctx.lineTo(pipeR.x, pipeR.y);
  ctx.stroke();

  return { canvas, width: cw, height: ch, anchorX: ox, anchorY: oy };
}

function drawWallExtractor(rotation: GridRotation): CachedSprite {
  const rot = normalizeRotation(rotation);
  const onLeftWall = rot === 90 || rot === 270;
  const mirrored = rot === 180 || rot === 270;
  const face: 'sw' | 'se' = onLeftWall ? 'se' : 'sw';

  const cw = TILE_W + 20;
  const ch = 104;
  const ox = Math.round(cw / 2);
  const oy = ch - TILE_H - 6;
  const { canvas, ctx } = createOffscreen(cw, ch);

  // Wall-mounted exhaust housing aligned to right-back wall (y=0) or left-back wall (x=0)
  if (onLeftWall) {
    drawIsoBox(ctx, ox, oy, 0.02, 0.12, 0.36, 0.76, 36, 68, '#475569', '#1E293B', '#334155');
  } else {
    drawIsoBox(ctx, ox, oy, 0.12, 0.02, 0.76, 0.36, 36, 68, '#475569', '#334155', '#1E293B');
  }

  // Dark circular fan shroud on wall-facing plane (slight vertical squash for perspective)
  const centerU = mirrored ? 0.44 : 0.56;
  const center = facePt(ox, oy, face, 0.385, centerU, 52);
  ctx.fillStyle = '#090D16';
  ctx.beginPath();
  ctx.ellipse(center.x, center.y, 10, 11, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = mirrored ? '#94A3B8' : '#64748B';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Mounting bolts
  ctx.fillStyle = '#CBD5E1';
  ctx.fillRect(center.x - 12, center.y - 11, 2, 2);
  ctx.fillRect(center.x + 10, center.y - 11, 2, 2);
  ctx.fillRect(center.x - 12, center.y + 9, 2, 2);
  ctx.fillRect(center.x + 10, center.y + 9, 2, 2);

  // Power conduit drop line (switches side when mirrored 180/270)
  const condU = mirrored ? 0.15 : 0.85;
  drawFaceLine(ctx, ox, oy, face, 0.06, condU, 68, condU, 86, '#64748B', 2);

  // Small status LED opposite the conduit
  const led = facePt(ox, oy, face, 0.39, mirrored ? 0.78 : 0.22, 62);
  ctx.fillStyle = mirrored ? PALETTE.energy : PALETTE.money;
  ctx.fillRect(led.x - 1, led.y - 1, 3, 2);

  return { canvas, width: cw, height: ch, anchorX: ox, anchorY: oy };
}

function drawSplitAc(rotation: GridRotation): CachedSprite {
  const rot = normalizeRotation(rotation);
  const onLeftWall = rot === 90 || rot === 270;
  const mirrored = rot === 180 || rot === 270;
  const face: 'sw' | 'se' = onLeftWall ? 'se' : 'sw';

  const cw = TILE_W + 24;
  const ch = 112;
  const ox = Math.round(cw / 2);
  const oy = ch - TILE_H - 6;
  const { canvas, ctx } = createOffscreen(cw, ch);

  // Brushed industrial white/light-slate indoor wall unit
  if (onLeftWall) {
    drawIsoBox(ctx, ox, oy, 0.02, 0.04, 0.34, 0.92, 46, 68, '#E2E8F0', '#94A3B8', '#CBD5E1');
  } else {
    drawIsoBox(ctx, ox, oy, 0.04, 0.02, 0.92, 0.34, 46, 68, '#E2E8F0', '#CBD5E1', '#94A3B8');
  }

  // Intake grille slots along top face
  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 1;
  for (let i = 0.14; i <= 0.82; i += 0.12) {
    const a = onLeftWall ? isoPt(ox, oy, 0.08, i, 68) : isoPt(ox, oy, i, 0.08, 68);
    const b = onLeftWall ? isoPt(ox, oy, 0.28, i, 68) : isoPt(ox, oy, i, 0.28, 68);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }

  // Front louver vent slot
  drawFacePoly(ctx, ox, oy, face, 0.365, 0.12, 0.88, 48, 53, '#0F172A', '#475569', 1);

  // Cold cyan accent bar + LED readout (swapped side for mirrored 180/270)
  const barU0 = mirrored ? 0.44 : 0.2;
  const barU1 = mirrored ? 0.8 : 0.56;
  drawFaceLine(ctx, ox, oy, face, 0.365, barU0, 60, barU1, 60, PALETTE.pipeCold, 2);

  const led = facePt(ox, oy, face, 0.365, mirrored ? 0.22 : 0.78, 60);
  ctx.fillStyle = mirrored ? PALETTE.compute : PALETTE.money;
  ctx.fillRect(led.x, led.y, 3, 2);

  // Insulated copper refrigerant line descending down wall
  const pipeU = mirrored ? 0.1 : 0.9;
  drawFaceLine(ctx, ox, oy, face, 0.12, pipeU, 2, pipeU, 46, '#64748B', 3);

  return { canvas, width: cw, height: ch, anchorX: ox, anchorY: oy };
}

function drawChillerCompact(rotation: GridRotation): CachedSprite {
  const rot = normalizeRotation(rotation);
  const rotated = rot === 90 || rot === 270;
  const isRear = rot === 180 || rot === 270;
  const mainFace: 'sw' | 'se' = rotated ? 'se' : 'sw';
  const sideFace: 'sw' | 'se' = rotated ? 'sw' : 'se';
  const w = rotated ? 1 : 2;
  const h = rotated ? 2 : 1;
  const cw = (w + h) * HALF_TILE_W + 30;
  const ch = (w + h) * HALF_TILE_H + 92;
  const ox = h * HALF_TILE_W + 15;
  const oy = ch - (w + h) * HALF_TILE_H - 12;
  const { canvas, ctx } = createOffscreen(cw, ch);

  // Base industrial steel skid
  drawIsoBox(ctx, ox, oy, 0.04, 0.04, w - 0.08, h - 0.08, 0, 7, '#27272A', '#18181B', '#09090B');

  // Hazard yellow stripe along skid front
  ctx.setLineDash([4, 4]);
  drawFaceLine(ctx, ox, oy, mainFace, 0.962, 0.08, 4, 1.92, 4, SHADES.hazardYellow, 2);
  ctx.setLineDash([]);

  // Main chiller body
  drawIsoBox(ctx, ox, oy, 0.06, 0.06, w - 0.12, h - 0.12, 7, 46, '#64748B', '#475569', '#334155');

  if (!isRear) {
    // Evaporator grille + digital control LCD on front face (aligned with rotBox!)
    const grU0 = rotated ? 2 - 1.35 : 0.15;
    const grU1 = rotated ? 2 - 0.15 : 1.35;
    drawFacePoly(ctx, ox, oy, mainFace, 0.942, grU0, grU1, 12, 39, '#0F172A', '#1E293B', 1);
    for (let z = 16; z < 38; z += 4) {
      drawFaceLine(ctx, ox, oy, mainFace, 0.945, grU0 + 0.02, z, grU1 - 0.02, z, '#334155', 1);
    }
    const lcdBox = rotBox(1.48, 0.88, 0.32, 0.06, 2, 1, rot);
    drawIsoBox(ctx, ox, oy, lcdBox.x, lcdBox.y, lcdBox.w, lcdBox.h, 22, 34, '#0B1120', '#020617', '#1E293B');
    const lcd = facePt(ox, oy, mainFace, 0.945, rotated ? 2 - 1.64 : 1.56, 29);
    ctx.fillStyle = PALETTE.compute;
    ctx.fillRect(lcd.x, lcd.y, 7, 3);
  } else {
    // Rear compressor access hatches + insulated return louver bays
    for (const u of [0.16, 1.06]) {
      drawFacePoly(ctx, ox, oy, mainFace, 0.942, u, u + 0.78, 12, 39, '#1E293B', '#0F172A', 1);
      for (let z = 16; z < 38; z += 5) {
        drawFaceLine(ctx, ox, oy, mainFace, 0.945, u + 0.06, z, u + 0.72, z, '#475569', 1);
      }
    }
    // Red/blue rear header taps
    drawFaceLine(ctx, ox, oy, mainFace, 0.948, 0.42, 10, 0.42, 42, PALETTE.pipeHot, 3);
    drawFaceLine(ctx, ox, oy, mainFace, 0.948, 0.68, 10, 0.68, 42, PALETTE.pipeCold, 3);
  }

  // Hot (red) and Cold (blue) manifold pipes on side face
  const hotPipeU = isRear ? 0.75 : 0.25;
  const coldPipeU = isRear ? 0.45 : 0.55;
  drawFaceLine(ctx, ox, oy, sideFace, 1.96, hotPipeU, 10, hotPipeU, 42, PALETTE.pipeHot, 4);
  drawFaceLine(ctx, ox, oy, sideFace, 1.96, coldPipeU, 10, coldPipeU, 42, PALETTE.pipeCold, 4);

  // Dual fan shroud rings on top (animated blades drawn in effects.ts)
  const fanCenters = [
    rotPt(0.52, 0.5, 2, 1, rot),
    rotPt(1.42, 0.5, 2, 1, rot),
  ].map((p) => isoPt(ox, oy, p.x, p.y, 46));
  for (const fc of fanCenters) {
    ctx.fillStyle = '#090D16';
    ctx.beginPath();
    ctx.ellipse(fc.x, fc.y, 13, 6.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  return { canvas, width: cw, height: ch, anchorX: ox, anchorY: oy };
}

function drawFounderDesk(rotation: GridRotation): CachedSprite {
  const rot = normalizeRotation(rotation);
  const rotated = rot === 90 || rot === 270;
  const isRear = rot === 180 || rot === 270;
  const mainFace: 'sw' | 'se' = rotated ? 'se' : 'sw';
  const w = rotated ? 1 : 2;
  const h = rotated ? 2 : 1;
  const cw = (w + h) * HALF_TILE_W + 28;
  const ch = (w + h) * HALF_TILE_H + 84;
  const ox = h * HALF_TILE_W + 14;
  const oy = ch - (w + h) * HALF_TILE_H - 12;
  const { canvas, ctx } = createOffscreen(cw, ch);

  const chairBase = rotBox(0.81, 0.66, 0.28, 0.28, 2, 1, rot);
  const chairSeat = rotBox(0.77, 0.6, 0.36, 0.36, 2, 1, rot);
  const chairBack = rotBox(0.77, 0.9, 0.36, 0.08, 2, 1, rot);

  const drawChairLower = () => {
    drawIsoBox(ctx, ox, oy, chairBase.x, chairBase.y, chairBase.w, chairBase.h, 0, 11, '#1F2937', '#111827', '#090D16');
    drawIsoBox(ctx, ox, oy, chairSeat.x, chairSeat.y, chairSeat.w, chairSeat.h, 11, 15, '#334155', '#1E293B', '#0F172A');
  };
  const drawChairBack = () => {
    drawIsoBox(ctx, ox, oy, chairBack.x, chairBack.y, chairBack.w, chairBack.h, 15, 31, '#475569', '#334155', '#1E293B');
  };

  // For rear rotations (180/270), chair sits behind desk (farther from camera)
  if (isRear) {
    drawChairLower();
    drawChairBack();
  }

  // Desk legs rotated around (2, 1)
  const legBoxes = [
    rotBox(0.12, 0.12, 0.1, 0.65, 2, 1, rot),
    rotBox(1.78, 0.12, 0.1, 0.65, 2, 1, rot),
  ].sort((a, b) => a.x + a.w * 0.5 + a.y + a.h * 0.5 - (b.x + b.w * 0.5 + b.y + b.h * 0.5));
  for (const leg of legBoxes) {
    drawIsoBox(ctx, ox, oy, leg.x, leg.y, leg.w, leg.h, 0, 24, '#334155', '#1E293B', '#0F172A');
  }

  if (!isRear) {
    drawChairLower();
  }

  // Warm wooden desktop
  drawIsoBox(ctx, ox, oy, 0.04, 0.04, w - 0.08, h - 0.08, 24, 28, '#B08253', '#8C6239', '#5E3F24');

  // Desk accessories defined in canonical (2x1, monitors along y=0.12 facing +Y)
  const mon1 = rotBox(0.32, 0.12, 0.56, 0.08, 2, 1, rot);
  const mon2 = rotBox(1.0, 0.14, 0.52, 0.08, 2, 1, rot);
  const kbd = rotBox(0.52, 0.46, 0.52, 0.18, 2, 1, rot);
  const mouse = rotBox(1.12, 0.48, 0.12, 0.16, 2, 1, rot);
  const mug = rotBox(1.62, 0.46, 0.12, 0.12, 2, 1, rot);
  const lampBase = rotBox(0.12, 0.16, 0.14, 0.14, 2, 1, rot);
  const lampHeadPt = rotPt(0.22, 0.26, 2, 1, rot);

  const depthOf = (b: { x: number; y: number; w: number; h: number }) =>
    b.x + b.w * 0.5 + (b.y + b.h * 0.5);

  const deskProps: Array<{ depth: number; draw: () => void }> = [
    {
      depth: depthOf(mon1),
      draw: () => {
        // Stand stem
        const st = rotBox(0.56, 0.14, 0.08, 0.05, 2, 1, rot);
        drawIsoBox(ctx, ox, oy, st.x, st.y, st.w, st.h, 28, 31, '#334155', '#1E293B', '#0F172A');
        drawIsoBox(ctx, ox, oy, mon1.x, mon1.y, mon1.w, mon1.h, 30, 48, '#334155', '#0F172A', '#1E293B');
        if (!isRear) {
          // Glowing cyan code screen facing chair (+Y / +X)
          const pPlane = mainFace === 'sw' ? mon1.y + mon1.h + 0.004 : mon1.x + mon1.w + 0.004;
          const u0 = mainFace === 'sw' ? mon1.x + 0.04 : mon1.y + 0.04;
          const u1 = mainFace === 'sw' ? mon1.x + mon1.w - 0.04 : mon1.y + mon1.h - 0.04;
          drawFacePoly(ctx, ox, oy, mainFace, pPlane, u0, u1, 32, 46, '#0C4A6E');
          for (let z = 35; z <= 43; z += 3) {
            const lineLen = (u1 - u0) * (z === 38 ? 0.85 : 0.62);
            drawFaceLine(ctx, ox, oy, mainFace, pPlane + 0.003, u0 + 0.04, z, u0 + 0.04 + lineLen, z, PALETTE.compute, 1);
          }
        } else {
          // Monitor back casing + vent slot + cable drop
          const pPlane = mainFace === 'sw' ? mon1.y + mon1.h + 0.004 : mon1.x + mon1.w + 0.004;
          const uMid = mainFace === 'sw' ? mon1.x + mon1.w * 0.5 : mon1.y + mon1.h * 0.5;
          drawFaceLine(ctx, ox, oy, mainFace, pPlane, uMid - 0.14, 42, uMid + 0.14, 42, '#475569', 1.5);
          drawFaceLine(ctx, ox, oy, mainFace, pPlane, uMid, 28, uMid, 38, '#64748B', 1.2);
          const ledBack = facePt(ox, oy, mainFace, pPlane + 0.003, uMid, 33);
          ctx.fillStyle = PALETTE.compute;
          ctx.fillRect(ledBack.x, ledBack.y, 2, 2);
        }
      },
    },
    {
      depth: depthOf(mon2),
      draw: () => {
        const st = rotBox(1.22, 0.16, 0.08, 0.05, 2, 1, rot);
        drawIsoBox(ctx, ox, oy, st.x, st.y, st.w, st.h, 28, 31, '#334155', '#1E293B', '#0F172A');
        drawIsoBox(ctx, ox, oy, mon2.x, mon2.y, mon2.w, mon2.h, 30, 47, '#334155', '#0F172A', '#1E293B');
        if (!isRear) {
          const pPlane = mainFace === 'sw' ? mon2.y + mon2.h + 0.004 : mon2.x + mon2.w + 0.004;
          const u0 = mainFace === 'sw' ? mon2.x + 0.04 : mon2.y + 0.04;
          const u1 = mainFace === 'sw' ? mon2.x + mon2.w - 0.04 : mon2.y + mon2.h - 0.04;
          drawFacePoly(ctx, ox, oy, mainFace, pPlane, u0, u1, 32, 45, '#1E1B4B');
          const g1 = facePt(ox, oy, mainFace, pPlane + 0.003, u0 + (u1 - u0) * 0.1, 35);
          const g2 = facePt(ox, oy, mainFace, pPlane + 0.003, u0 + (u1 - u0) * 0.38, 39);
          const g3 = facePt(ox, oy, mainFace, pPlane + 0.003, u0 + (u1 - u0) * 0.65, 37);
          const g4 = facePt(ox, oy, mainFace, pPlane + 0.003, u0 + (u1 - u0) * 0.9, 43);
          ctx.strokeStyle = PALETTE.money;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(g1.x, g1.y);
          ctx.lineTo(g2.x, g2.y);
          ctx.lineTo(g3.x, g3.y);
          ctx.lineTo(g4.x, g4.y);
          ctx.stroke();
        } else {
          const pPlane = mainFace === 'sw' ? mon2.y + mon2.h + 0.004 : mon2.x + mon2.w + 0.004;
          const uMid = mainFace === 'sw' ? mon2.x + mon2.w * 0.5 : mon2.y + mon2.h * 0.5;
          drawFaceLine(ctx, ox, oy, mainFace, pPlane, uMid - 0.12, 41, uMid + 0.12, 41, '#475569', 1.5);
          drawFaceLine(ctx, ox, oy, mainFace, pPlane, uMid, 28, uMid, 37, '#64748B', 1.2);
        }
      },
    },
    {
      depth: depthOf(kbd),
      draw: () =>
        drawIsoBox(ctx, ox, oy, kbd.x, kbd.y, kbd.w, kbd.h, 28, 30, '#475569', '#334155', '#1E293B'),
    },
    {
      depth: depthOf(mouse),
      draw: () =>
        drawIsoBox(ctx, ox, oy, mouse.x, mouse.y, mouse.w, mouse.h, 28, 30, '#64748B', '#334155', '#1E293B'),
    },
    {
      depth: depthOf(mug),
      draw: () =>
        drawIsoBox(ctx, ox, oy, mug.x, mug.y, mug.w, mug.h, 28, 34, '#F8FAFC', '#E2E8F0', '#CBD5E1'),
    },
    {
      depth: depthOf(lampBase),
      draw: () => {
        drawIsoBox(ctx, ox, oy, lampBase.x, lampBase.y, lampBase.w, lampBase.h, 28, 30, '#1E293B', '#0F172A', '#090D16');
        const baseC = isoPt(ox, oy, lampBase.x + lampBase.w * 0.5, lampBase.y + lampBase.h * 0.5, 30);
        const lh = isoPt(ox, oy, lampHeadPt.x, lampHeadPt.y, 44);
        ctx.strokeStyle = '#475569';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(baseC.x, baseC.y);
        ctx.lineTo(lh.x, lh.y);
        ctx.stroke();
        ctx.fillStyle = PALETTE.garageLamp;
        ctx.beginPath();
        ctx.arc(lh.x, lh.y, 4, 0, Math.PI * 2);
        ctx.fill();
      },
    },
  ];

  deskProps.sort((a, b) => a.depth - b.depth);
  for (const p of deskProps) p.draw();

  if (!isRear) {
    drawChairBack();
  }

  return { canvas, width: cw, height: ch, anchorX: ox, anchorY: oy };
}

function drawElectricalPanel(rotation: GridRotation): CachedSprite {
  const rot = normalizeRotation(rotation);
  // Default rotation 0 stays on left-back wall (x=0, facing +X/SE) matching initialState!
  const onRightWall = rot === 90 || rot === 270;
  const mirrored = rot === 180 || rot === 270;
  const face: 'sw' | 'se' = onRightWall ? 'sw' : 'se';

  const cw = TILE_W + 24;
  const ch = 120;
  const ox = Math.round(cw / 2);
  const oy = ch - TILE_H - 8;
  const { canvas, ctx } = createOffscreen(cw, ch);

  // Armored conduits up the wall
  for (const offset of [0.22, 0.45, 0.68]) {
    const a = onRightWall ? isoPt(ox, oy, offset, 0.08, 62) : isoPt(ox, oy, 0.08, offset, 62);
    const b = onRightWall ? isoPt(ox, oy, offset, 0.08, 96) : isoPt(ox, oy, 0.08, offset, 96);
    ctx.strokeStyle = '#64748B';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }

  // Cabinet mounted on left-back wall (x=0) or right-back wall (y=0)
  if (onRightWall) {
    drawIsoBox(ctx, ox, oy, 0.14, 0.02, 0.72, 0.26, 24, 66, '#94A3B8', '#475569', '#64748B');
  } else {
    drawIsoBox(ctx, ox, oy, 0.02, 0.14, 0.26, 0.72, 24, 66, '#94A3B8', '#64748B', '#475569');
  }

  // Yellow high-voltage warning diamond on panel door
  const dU = mirrored ? 0.56 : 0.44;
  const dTop = facePt(ox, oy, face, 0.285, dU, 56);
  const dRight = facePt(ox, oy, face, 0.285, dU - 0.14, 48);
  const dBot = facePt(ox, oy, face, 0.285, dU, 42);
  const dLeft = facePt(ox, oy, face, 0.285, dU + 0.14, 48);
  fillPoly(ctx, [dTop, dRight, dBot, dLeft], SHADES.hazardYellow, SHADES.hazardBlack, 1);

  const lMid = facePt(ox, oy, face, 0.288, dU, 49);
  ctx.fillStyle = SHADES.hazardBlack;
  ctx.fillRect(lMid.x - 1, lMid.y - 3, 2, 6);

  // Status LEDs (flipped side when mirrored)
  const ledG = facePt(ox, oy, face, 0.285, mirrored ? 0.66 : 0.34, 61);
  const ledA = facePt(ox, oy, face, 0.285, mirrored ? 0.56 : 0.44, 61);
  ctx.fillStyle = PALETTE.money;
  ctx.fillRect(ledG.x, ledG.y, 2, 2);
  ctx.fillStyle = PALETTE.energy;
  ctx.fillRect(ledA.x, ledA.y, 2, 2);

  return { canvas, width: cw, height: ch, anchorX: ox, anchorY: oy };
}

function drawGarageDoor(): CachedSprite {
  const w = 2;
  const h = 1;
  const cw = (w + h) * HALF_TILE_W + 34;
  const ch = (w + h) * HALF_TILE_H + 92;
  const ox = h * HALF_TILE_W + 17;
  const oy = ch - (w + h) * HALF_TILE_H - 12;
  const { canvas, ctx } = createOffscreen(cw, ch);

  // Hazard yellow-black safety curb strip on floor
  const s0 = isoPt(ox, oy, 0.04, 0.86, 1);
  const s1 = isoPt(ox, oy, 1.96, 0.86, 1);
  const s2 = isoPt(ox, oy, 1.96, 0.99, 1);
  const s3 = isoPt(ox, oy, 0.04, 0.99, 1);
  fillPoly(ctx, [s0, s1, s2, s3], SHADES.hazardBlack, SHADES.outline, 1);

  for (let i = 0; i < 6; i++) {
    const t0 = 0.08 + i * 0.3;
    const t1 = t0 + 0.14;
    fillPoly(
      ctx,
      [
        isoPt(ox, oy, t0, 0.87, 1.5),
        isoPt(ox, oy, t1, 0.87, 1.5),
        isoPt(ox, oy, t1, 0.98, 1.5),
        isoPt(ox, oy, t0, 0.98, 1.5),
      ],
      SHADES.hazardYellow,
    );
  }

  // Corrugated steel diamond-plate ramp threshold mat
  const m0 = isoPt(ox, oy, 0.14, 0.72, 1);
  const m1 = isoPt(ox, oy, 1.86, 0.72, 1);
  const m2 = isoPt(ox, oy, 1.86, 0.86, 1);
  const m3 = isoPt(ox, oy, 0.14, 0.86, 1);
  fillPoly(ctx, [m0, m1, m2, m3], SHADES.garageMetalDoor, SHADES.garageMetalDark, 1);
  ctx.strokeStyle = hexToRgba(SHADES.garageMetalLight, 0.45);
  ctx.lineWidth = 1;
  for (let rx = 0.28; rx <= 1.72; rx += 0.24) {
    const a = isoPt(ox, oy, rx, 0.75, 1.2);
    const b = isoPt(ox, oy, rx + 0.08, 0.83, 1.2);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }

  // Left & right steel vertical track pillars (low cutaway so interior stays readable)
  drawIsoBox(ctx, ox, oy, 0.0, 0.76, 0.14, 0.22, 0, 32, '#64748B', '#475569', '#334155');
  drawIsoBox(ctx, ox, oy, 1.86, 0.76, 0.14, 0.22, 0, 32, '#64748B', '#475569', '#334155');
  // Bright steel inner guide track rails
  for (const px of [0.14, 1.86]) {
    const rTop = isoPt(ox, oy, px, 0.87, 30);
    const rBot = isoPt(ox, oy, px, 0.87, 2);
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(rTop.x, rTop.y);
    ctx.lineTo(rBot.x, rBot.y);
    ctx.stroke();
  }

  // Rolled overhead metal shutter box (semi-translucent cutaway so racks stay visible)
  const shutterBot = 24;
  const shutterTop = 34;
  fillPoly(
    ctx,
    [
      isoPt(ox, oy, 0.06, 0.84, shutterTop),
      isoPt(ox, oy, 1.94, 0.84, shutterTop),
      isoPt(ox, oy, 1.94, 0.84, shutterBot),
      isoPt(ox, oy, 0.06, 0.84, shutterBot),
    ],
    hexToRgba(SHADES.garageMetalDoor, 0.82),
    SHADES.garageMetalDark,
    1.2,
  );
  // Corrugated horizontal slats on the rolled shutter header
  ctx.strokeStyle = hexToRgba(SHADES.garageMetalDark, 0.85);
  ctx.lineWidth = 1;
  for (const z of [26.5, 29, 31.5]) {
    const a = isoPt(ox, oy, 0.09, 0.845, z);
    const b = isoPt(ox, oy, 1.91, 0.845, z);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }
  // 3 small frosted vent windows along shutter bottom slat
  for (const wx of [0.34, 0.86, 1.38]) {
    fillPoly(
      ctx,
      [
        isoPt(ox, oy, wx, 0.85, 31),
        isoPt(ox, oy, wx + 0.28, 0.85, 31),
        isoPt(ox, oy, wx + 0.28, 0.85, 26.5),
        isoPt(ox, oy, wx, 0.85, 26.5),
      ],
      hexToRgba('#FEF3C7', 0.52),
      '#334155',
      1,
    );
  }
  // Red manual emergency pull cord handle on left track
  const cordT = isoPt(ox, oy, 0.2, 0.86, 24);
  const cordB = isoPt(ox, oy, 0.2, 0.86, 16);
  ctx.strokeStyle = '#94A3B8';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(cordT.x, cordT.y);
  ctx.lineTo(cordB.x, cordB.y);
  ctx.stroke();
  ctx.fillStyle = PALETTE.danger;
  ctx.fillRect(cordB.x - 1, cordB.y, 3, 4);

  return { canvas, width: cw, height: ch, anchorX: ox, anchorY: oy };
}

function drawOfficeGlass(
  baseW = 3,
  baseH = 2,
  corporate = false,
  rotation: GridRotation = 0,
): CachedSprite {
  const rot = normalizeRotation(rotation);
  const rotated = rot === 90 || rot === 270;
  const isRear = rot === 180 || rot === 270;
  const w = rotated ? baseH : baseW;
  const h = rotated ? baseW : baseH;
  const mainFace: 'sw' | 'se' = rotated ? 'se' : 'sw';

  const cw = (w + h) * HALF_TILE_W + 40;
  const ch = (w + h) * HALF_TILE_H + 120;
  const ox = h * HALF_TILE_W + 20;
  const oy = ch - (w + h) * HALF_TILE_H - 12;
  const { canvas, ctx } = createOffscreen(cw, ch);

  // Executive warm walnut / laminated wood interior floor platform
  drawIsoBox(
    ctx,
    ox,
    oy,
    0.04,
    0.04,
    w - 0.08,
    h - 0.08,
    0,
    4,
    corporate ? '#4B3C32' : '#6B5340',
    corporate ? '#332922' : '#4A3728',
    corporate ? '#241C17' : '#33261B',
  );

  // Interior furniture rotated cleanly inside (baseW x baseH)
  if (corporate) {
    const tbl = rotBox(0.9, 0.55, Math.max(0.8, baseW - 1.0), 0.72, baseW, baseH, rot);
    drawIsoBox(ctx, ox, oy, tbl.x, tbl.y, tbl.w, tbl.h, 4, 21, '#334155', '#1E293B', '#0F172A');
    const sA = rotPt(1.15, 0.91, baseW, baseH, rot);
    const sB = rotPt(Math.max(1.5, baseW - 0.35), 0.91, baseW, baseH, rot);
    const tStripA = isoPt(ox, oy, sA.x, sA.y, 21.5);
    const tStripB = isoPt(ox, oy, sB.x, sB.y, 21.5);
    ctx.strokeStyle = hexToRgba(SHADES.corpAccent, 0.7);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(tStripA.x, tStripA.y);
    ctx.lineTo(tStripB.x, tStripB.y);
    ctx.stroke();

    for (const cx of [1.25, 2.25]) {
      const chSeat = rotBox(cx, 0.25, 0.34, 0.24, baseW, baseH, rot);
      const chBack = rotBox(cx, 0.2, 0.34, 0.08, baseW, baseH, rot);
      drawIsoBox(ctx, ox, oy, chSeat.x, chSeat.y, chSeat.w, chSeat.h, 4, 15, '#1E293B', '#0F172A', '#020617');
      drawIsoBox(ctx, ox, oy, chBack.x, chBack.y, chBack.w, chBack.h, 15, 28, '#475569', '#334155', '#1E293B');
    }

    const lap = rotBox(1.55, 0.68, 0.44, 0.08, baseW, baseH, rot);
    drawIsoBox(ctx, ox, oy, lap.x, lap.y, lap.w, lap.h, 22, 33, '#1E293B', '#0F172A', '#020617');
  } else {
    const desk = rotBox(0.9, 0.35, Math.min(1.25, baseW - 1.2), 0.55, baseW, baseH, rot);
    const mon = rotBox(1.2, 0.42, 0.48, 0.08, baseW, baseH, rot);
    drawIsoBox(ctx, ox, oy, desk.x, desk.y, desk.w, desk.h, 4, 22, '#9A744C', '#6E5032', '#4D3722');
    drawIsoBox(ctx, ox, oy, mon.x, mon.y, mon.w, mon.h, 23, 35, '#1E293B', '#0F172A', '#020617');
  }

  // Potted office plant rotated cleanly inside corner
  const pot = rotBox(baseW - 0.65, 0.3, 0.35, 0.35, baseW, baseH, rot);
  drawIsoBox(ctx, ox, oy, pot.x, pot.y, pot.w, pot.h, 4, 15, '#78350F', '#92400E', '#451A03');
  const leaf = isoPt(ox, oy, pot.x + pot.w * 0.5, pot.y + pot.h * 0.5, 24);
  ctx.fillStyle = '#16A34A';
  ctx.beginPath();
  ctx.arc(leaf.x, leaf.y, 9, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#22C55E';
  ctx.beginPath();
  ctx.arc(leaf.x - 2, leaf.y - 3, 5, 0, Math.PI * 2);
  ctx.fill();

  // Glass partition wall along the camera-facing long side
  const wallH = corporate ? 66 : 62;
  const glassTint = corporate ? SHADES.corpGlassTint : SHADES.indGlassTint;
  const wallPlane = (mainFace === 'sw' ? h : w) - 0.04;
  const wallLen = mainFace === 'sw' ? w : h;

  drawFacePoly(
    ctx,
    ox,
    oy,
    mainFace,
    wallPlane,
    0.04,
    wallLen - 0.04,
    4,
    wallH,
    hexToRgba(glassTint, isRear ? 0.18 : corporate ? 0.24 : 0.28),
    corporate ? '#64748B' : '#475569',
    2,
  );

  if (corporate) {
    drawFacePoly(
      ctx,
      ox,
      oy,
      mainFace,
      wallPlane + 0.004,
      0.06,
      wallLen - 0.06,
      20,
      30,
      hexToRgba('#E0F2FE', 0.16),
    );
  }

  // Door frame (flips side when rear/180/270)
  const doorU0 = isRear ? wallLen - 0.95 : 0.35;
  const doorU1 = doorU0 + 0.6;
  drawFacePoly(
    ctx,
    ox,
    oy,
    mainFace,
    wallPlane + 0.002,
    doorU0,
    doorU1,
    4,
    wallH - 6,
    hexToRgba('#67E8F9', 0.16),
    '#64748B',
    1.5,
  );

  // Specular diagonal glass streaks
  for (let su = 1.2; su < wallLen - 0.4; su += 0.9) {
    drawFaceLine(
      ctx,
      ox,
      oy,
      mainFace,
      wallPlane + 0.005,
      su,
      16,
      su + 0.32,
      Math.min(wallH - 8, 52),
      hexToRgba('#E0F2FE', 0.38),
      3,
    );
  }

  // Anodized mullions
  const mullionColor = corporate ? '#475569' : '#334155';
  for (let mu = 0.04; mu <= wallLen - 0.04; mu += 1.0) {
    drawFaceLine(ctx, ox, oy, mainFace, wallPlane, Math.min(wallLen - 0.04, mu), 4, Math.min(wallLen - 0.04, mu), wallH, mullionColor, 3);
  }
  drawFaceLine(ctx, ox, oy, mainFace, wallPlane, wallLen - 0.04, 4, wallLen - 0.04, wallH, mullionColor, 3);

  // Top beam
  const beamA = facePt(ox, oy, mainFace, wallPlane, 0.04, wallH);
  const beamB = facePt(ox, oy, mainFace, wallPlane, wallLen - 0.04, wallH);
  const beamC = isoPt(ox, oy, mainFace === 'sw' ? w - 0.04 : 0.04, mainFace === 'sw' ? 0.04 : h - 0.04, wallH);
  ctx.strokeStyle = corporate ? '#94A3B8' : '#64748B';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(beamA.x, beamA.y);
  ctx.lineTo(beamB.x, beamB.y);
  ctx.lineTo(beamC.x, beamC.y);
  ctx.stroke();
  if (corporate) {
    ctx.strokeStyle = hexToRgba(SHADES.corpAccent, 0.72);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(beamA.x, beamA.y + 2);
    ctx.lineTo(beamB.x, beamB.y + 2);
    ctx.stroke();
  }

  return { canvas, width: cw, height: ch, anchorX: ox, anchorY: oy };
}

function drawShelfBoxesProp(): CachedSprite {
  const cw = 96;
  const ch = 128;
  const ox = 48;
  const oy = 90;
  const { canvas, ctx } = createOffscreen(cw, ch);

  // Metal shelf uprights
  for (const [lx, ly] of [
    [0.08, 0.08],
    [0.82, 0.08],
    [0.08, 0.35],
    [0.82, 0.35],
  ]) {
    drawIsoBox(ctx, ox, oy, lx, ly, 0.06, 0.06, 0, 56, '#64748B', '#475569', '#334155');
  }
  // 3 shelves
  for (const z of [8, 28, 48]) {
    drawIsoBox(ctx, ox, oy, 0.08, 0.08, 0.8, 0.34, z, z + 2, '#64748B', '#475569', '#334155');
  }
  // Cardboard shipping boxes
  drawIsoBox(
    ctx,
    ox,
    oy,
    0.14,
    0.12,
    0.32,
    0.26,
    10,
    24,
    SHADES.cardboardLight,
    SHADES.cardboard,
    SHADES.cardboardDark,
  );
  drawIsoBox(
    ctx,
    ox,
    oy,
    0.5,
    0.12,
    0.28,
    0.24,
    10,
    21,
    SHADES.cardboard,
    SHADES.cardboardDark,
    '#5C4026',
  );
  // GPU retail box with emerald Vorta stripe
  drawIsoBox(ctx, ox, oy, 0.16, 0.12, 0.38, 0.22, 30, 42, '#1F2937', '#111827', '#090D16');
  const s1 = isoPt(ox, oy, 0.18, 0.345, 37);
  const s2 = isoPt(ox, oy, 0.52, 0.345, 37);
  ctx.strokeStyle = PALETTE.money;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(s1.x, s1.y);
  ctx.lineTo(s2.x, s2.y);
  ctx.stroke();

  // Small top storage crate + router blinking dot
  drawIsoBox(ctx, ox, oy, 0.44, 0.12, 0.32, 0.24, 50, 58, '#2563EB', '#1D4ED8', '#1E3A8A');
  drawIsoBox(ctx, ox, oy, 0.15, 0.15, 0.2, 0.18, 50, 54, '#334155', '#1E293B', '#0F172A');

  return { canvas, width: cw, height: ch, anchorX: ox, anchorY: oy };
}

function drawSofaRug(rotation: GridRotation = 0): CachedSprite {
  const rot = normalizeRotation(rotation);
  const rotated = rot === 90 || rot === 270;
  const isRear = rot === 180 || rot === 270;
  const w = rotated ? 1 : 2;
  const h = rotated ? 2 : 1;
  const cw = (w + h) * HALF_TILE_W + 24;
  const ch = (w + h) * HALF_TILE_H + 62;
  const ox = h * HALF_TILE_W + 12;
  const oy = ch - (w + h) * HALF_TILE_H - 10;
  const { canvas, ctx } = createOffscreen(cw, ch);

  // Warm crimson patterned startup rug filling the 2x1 / 1x2 footprint
  const rug = rotBox(0.04, 0.04, 1.92, 0.92, 2, 1, rot);
  fillPoly(
    ctx,
    [
      isoPt(ox, oy, rug.x, rug.y, 1),
      isoPt(ox, oy, rug.x + rug.w, rug.y, 1),
      isoPt(ox, oy, rug.x + rug.w, rug.y + rug.h, 1),
      isoPt(ox, oy, rug.x, rug.y + rug.h, 1),
    ],
    SHADES.rugCrimson,
    SHADES.rugGold,
    1.5,
  );
  const rugIn = rotBox(0.16, 0.14, 1.68, 0.72, 2, 1, rot);
  fillPoly(
    ctx,
    [
      isoPt(ox, oy, rugIn.x, rugIn.y, 1.4),
      isoPt(ox, oy, rugIn.x + rugIn.w, rugIn.y, 1.4),
      isoPt(ox, oy, rugIn.x + rugIn.w, rugIn.y + rugIn.h, 1.4),
      isoPt(ox, oy, rugIn.x, rugIn.y + rugIn.h, 1.4),
    ],
    hexToRgba(SHADES.garageRugAccent, 0.45),
    hexToRgba('#FEF3C7', 0.45),
    1,
  );
  // Inner diamond rug motif
  const d0 = rotPt(1.0, 0.24, 2, 1, rot);
  const d1 = rotPt(1.38, 0.5, 2, 1, rot);
  const d2 = rotPt(1.0, 0.76, 2, 1, rot);
  const d3 = rotPt(0.62, 0.5, 2, 1, rot);
  fillPoly(
    ctx,
    [
      isoPt(ox, oy, d0.x, d0.y, 1.6),
      isoPt(ox, oy, d1.x, d1.y, 1.6),
      isoPt(ox, oy, d2.x, d2.y, 1.6),
      isoPt(ox, oy, d3.x, d3.y, 1.6),
    ],
    hexToRgba(SHADES.rugGold, 0.38),
  );
  // Tiny cream fringe ticks along the front rug edge
  ctx.strokeStyle = hexToRgba('#FDE68A', 0.6);
  ctx.lineWidth = 1;
  for (let u = 0.14; u <= 1.84; u += 0.22) {
    const aP = rotPt(u, 0.96, 2, 1, rot);
    const bP = rotPt(u, 1.03, 2, 1, rot);
    const a = isoPt(ox, oy, aP.x, aP.y, 1);
    const b = isoPt(ox, oy, bP.x, bP.y, 1);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }

  // Tufted startup sofa rotated cleanly around (2, 1)
  const feet = [
    rotBox(0.28, 0.1, 0.08, 0.08, 2, 1, rot),
    rotBox(1.62, 0.1, 0.08, 0.08, 2, 1, rot),
    rotBox(0.28, 0.44, 0.08, 0.08, 2, 1, rot),
    rotBox(1.62, 0.44, 0.08, 0.08, 2, 1, rot),
  ];
  for (const f of feet) {
    drawIsoBox(ctx, ox, oy, f.x, f.y, f.w, f.h, 1, 3, '#3E2723', '#271714', '#1B0F0D');
  }

  const base = rotBox(0.24, 0.08, 1.5, 0.46, 2, 1, rot);
  const back = rotBox(0.24, 0.08, 1.5, 0.16, 2, 1, rot);
  const armL = rotBox(0.18, 0.08, 0.12, 0.46, 2, 1, rot);
  const armR = rotBox(1.68, 0.08, 0.12, 0.46, 2, 1, rot);
  const pillow = rotBox(0.36, 0.24, 0.26, 0.16, 2, 1, rot);

  const depthOf = (b: { x: number; y: number; w: number; h: number }) =>
    b.x + b.w * 0.5 + (b.y + b.h * 0.5);

  // Seat base & cushion split seam
  drawIsoBox(ctx, ox, oy, base.x, base.y, base.w, base.h, 3, 12, SHADES.sofaBrownLight, SHADES.sofaBrown, SHADES.sofaBrownDark);
  const csA0 = rotPt(0.99, 0.1, 2, 1, rot);
  const csB0 = rotPt(0.99, 0.52, 2, 1, rot);
  const csA = isoPt(ox, oy, csA0.x, csA0.y, 12.2);
  const csB = isoPt(ox, oy, csB0.x, csB0.y, 12.2);
  ctx.strokeStyle = hexToRgba(SHADES.sofaBrownDark, 0.85);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(csA.x, csA.y);
  ctx.lineTo(csB.x, csB.y);
  ctx.stroke();

  // Draw backrest, arms & throw pillow sorted back-to-front so rear views look solid!
  const parts: Array<{ depth: number; draw: () => void }> = [
    {
      depth: depthOf(back),
      draw: () => {
        drawIsoBox(ctx, ox, oy, back.x, back.y, back.w, back.h, 12, 25, SHADES.sofaBrownLight, SHADES.sofaBrown, SHADES.sofaBrownDark);
        if (isRear) {
          // Subtle tufted leather stitch buttons on the rear panel
          const mainFace: 'sw' | 'se' = rotated ? 'se' : 'sw';
          const plane = mainFace === 'sw' ? back.y + back.h + 0.005 : back.x + back.w + 0.005;
          const start = mainFace === 'sw' ? back.x : back.y;
          for (const offset of [0.35, 0.75, 1.15]) {
            const btn = facePt(ox, oy, mainFace, plane, start + offset, 19);
            ctx.fillStyle = SHADES.sofaBrownDark;
            ctx.fillRect(btn.x - 1, btn.y - 1, 2, 2);
          }
        }
      },
    },
    {
      depth: depthOf(armL),
      draw: () =>
        drawIsoBox(ctx, ox, oy, armL.x, armL.y, armL.w, armL.h, 12, 19, SHADES.sofaBrownLight, SHADES.sofaBrown, SHADES.sofaBrownDark),
    },
    {
      depth: depthOf(armR),
      draw: () =>
        drawIsoBox(ctx, ox, oy, armR.x, armR.y, armR.w, armR.h, 12, 19, SHADES.sofaBrownLight, SHADES.sofaBrown, SHADES.sofaBrownDark),
    },
    {
      depth: depthOf(pillow),
      draw: () =>
        drawIsoBox(ctx, ox, oy, pillow.x, pillow.y, pillow.w, pillow.h, 12, 18, '#22D3EE', '#0891B2', '#155E75'),
    },
  ].sort((a, b) => a.depth - b.depth);
  for (const part of parts) part.draw();

  return { canvas, width: cw, height: ch, anchorX: ox, anchorY: oy };
}

function drawWallWhiteboardProp(): CachedSprite {
  const cw = 84;
  const ch = 66;
  const ox = 42;
  const oy = 33;
  const { canvas, ctx } = createOffscreen(cw, ch);

  // Isometric plane aligned with the right-back wall (y = 0, sloping down-right)
  const w = 1.45;
  const z0 = 8;
  const z1 = 36;
  const p0 = isoPt(ox - 24, oy + 14, 0, 0, z1);
  const p1 = isoPt(ox - 24, oy + 14, w, 0, z1);
  const p2 = isoPt(ox - 24, oy + 14, w, 0, z0);
  const p3 = isoPt(ox - 24, oy + 14, 0, 0, z0);

  // Subtle drop shadow on brick wall
  fillPoly(
    ctx,
    [
      { x: p0.x + 2, y: p0.y + 2 },
      { x: p1.x + 2, y: p1.y + 2 },
      { x: p2.x + 2, y: p2.y + 2 },
      { x: p3.x + 2, y: p3.y + 2 },
    ],
    hexToRgba('#000000', 0.3),
  );

  // Whiteboard surface + aluminum frame
  fillPoly(ctx, [p0, p1, p2, p3], SHADES.whiteboard, SHADES.whiteboardFrame, 2);

  // Drawn neural network nodes & edges in cyan/purple
  const nL1 = isoPt(ox - 24, oy + 14, 0.24, 0, 29);
  const nL2 = isoPt(ox - 24, oy + 14, 0.24, 0, 20);
  const nM1 = isoPt(ox - 24, oy + 14, 0.56, 0, 31);
  const nM2 = isoPt(ox - 24, oy + 14, 0.56, 0, 23);
  const nM3 = isoPt(ox - 24, oy + 14, 0.56, 0, 15);
  const nO1 = isoPt(ox - 24, oy + 14, 0.86, 0, 24);
  ctx.strokeStyle = hexToRgba('#6366F1', 0.72);
  ctx.lineWidth = 1;
  for (const a of [nL1, nL2]) {
    for (const b of [nM1, nM2, nM3]) {
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
  }
  for (const b of [nM1, nM2, nM3]) {
    ctx.beginPath();
    ctx.moveTo(b.x, b.y);
    ctx.lineTo(nO1.x, nO1.y);
    ctx.stroke();
  }
  for (const n of [nL1, nL2, nM1, nM2, nM3, nO1]) {
    ctx.fillStyle = n === nO1 ? PALETTE.money : PALETTE.compute;
    ctx.fillRect(n.x - 1, n.y - 1, 3, 3);
  }

  // Training loss curve sketch on right half
  const c1 = isoPt(ox - 24, oy + 14, 0.98, 0, 29);
  const c2 = isoPt(ox - 24, oy + 14, 1.12, 0, 20);
  const c3 = isoPt(ox - 24, oy + 14, 1.28, 0, 17);
  ctx.strokeStyle = PALETTE.danger;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(c1.x, c1.y);
  ctx.lineTo(c2.x, c2.y);
  ctx.lineTo(c3.x, c3.y);
  ctx.stroke();

  // Yellow sticky note in bottom-right corner
  const st = isoPt(ox - 24, oy + 14, 1.24, 0, 31);
  ctx.fillStyle = '#FDE047';
  ctx.fillRect(st.x, st.y, 5, 5);

  // Tiny marker tray with red & blue markers along bottom rim
  const m1 = isoPt(ox - 24, oy + 14, 0.25, 0, z0);
  const m2 = isoPt(ox - 24, oy + 14, 0.42, 0, z0);
  ctx.fillStyle = PALETTE.danger;
  ctx.fillRect(m1.x, m1.y - 1, 4, 2);
  ctx.fillStyle = '#2563EB';
  ctx.fillRect(m2.x, m2.y - 1, 4, 2);

  return { canvas, width: cw, height: ch, anchorX: ox, anchorY: oy };
}

function drawWallPosterProp(): CachedSprite {
  const cw = 48;
  const ch = 56;
  const ox = 24;
  const oy = 28;
  const { canvas, ctx } = createOffscreen(cw, ch);

  // Left-back wall orientation (x = 0, sloping down-left)
  const bx = ox + 12;
  const by = oy + 16;
  const p0 = isoPt(bx, by, 0, 0, 34);
  const p1 = isoPt(bx, by, 0, 0.72, 34);
  const p2 = isoPt(bx, by, 0, 0.72, 4);
  const p3 = isoPt(bx, by, 0, 0, 4);

  fillPoly(ctx, [p0, p1, p2, p3], '#111827', '#334155', 1.2);
  // Subtle neon corner glow stripes
  const barA = isoPt(bx, by, 0, 0.14, 28);
  const barB = isoPt(bx, by, 0, 0.58, 28);
  ctx.strokeStyle = PALETTE.compute;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(barA.x, barA.y);
  ctx.lineTo(barB.x, barB.y);
  ctx.stroke();

  const barC = isoPt(bx, by, 0, 0.18, 20);
  const barD = isoPt(bx, by, 0, 0.52, 20);
  ctx.strokeStyle = PALETTE.ai;
  ctx.beginPath();
  ctx.moveTo(barC.x, barC.y);
  ctx.lineTo(barD.x, barD.y);
  ctx.stroke();

  // Abstract glowing AI node triangle
  const n1 = isoPt(bx, by, 0, 0.36, 15);
  const n2 = isoPt(bx, by, 0, 0.2, 9);
  const n3 = isoPt(bx, by, 0, 0.52, 9);
  ctx.strokeStyle = hexToRgba(PALETTE.money, 0.85);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(n1.x, n1.y);
  ctx.lineTo(n2.x, n2.y);
  ctx.lineTo(n3.x, n3.y);
  ctx.closePath();
  ctx.stroke();
  for (const n of [n1, n2, n3]) {
    ctx.fillStyle = '#67E8F9';
    ctx.fillRect(n.x - 1, n.y - 1, 2, 2);
  }

  return { canvas, width: cw, height: ch, anchorX: ox, anchorY: oy };
}

function drawCardboardBoxes(rotation: GridRotation = 0): CachedSprite {
  const rot = normalizeRotation(rotation);
  const isSE = rot === 90 || rot === 270;
  const cw = TILE_W + 18;
  const ch = TILE_H + 34 + 26;
  const ox = Math.round(cw / 2);
  const oy = ch - TILE_H - 10;
  const { canvas, ctx } = createOffscreen(cw, ch);

  // Small wooden shipping slat base rotated inside 1x1 footprint
  const pallet = rotBox(0.08, 0.12, 0.84, 0.72, 1, 1, rot);
  drawIsoBox(ctx, ox, oy, pallet.x, pallet.y, pallet.w, pallet.h, 0, 3, '#7C5A3A', '#5C3F26', '#3F2B19');

  const bigBox = rotBox(0.1, 0.14, 0.48, 0.46, 1, 1, rot);
  const gpuCrate = rotBox(0.56, 0.26, 0.36, 0.38, 1, 1, rot);
  const topParcel = rotBox(0.18, 0.2, 0.34, 0.32, 1, 1, rot);
  const depthOf = (b: { x: number; y: number; w: number; h: number }) =>
    b.x + b.w * 0.5 + (b.y + b.h * 0.5);

  const lowerBoxes: Array<{ depth: number; draw: () => void }> = [
    {
      depth: depthOf(bigBox),
      draw: () => {
        drawIsoBox(
          ctx,
          ox,
          oy,
          bigBox.x,
          bigBox.y,
          bigBox.w,
          bigBox.h,
          3,
          19,
          SHADES.cardboardLight,
          SHADES.cardboard,
          SHADES.cardboardDark,
        );
        const tA = rotPt(0.34, 0.14, 1, 1, rot);
        const tB = rotPt(0.34, 0.6, 1, 1, rot);
        const tapeA = isoPt(ox, oy, tA.x, tA.y, 19.2);
        const tapeB = isoPt(ox, oy, tB.x, tB.y, 19.2);
        ctx.strokeStyle = '#E5D3B3';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(tapeA.x, tapeA.y);
        ctx.lineTo(tapeB.x, tapeB.y);
        ctx.stroke();

        // White shipping label on camera-facing side of big box
        const lblFace: 'sw' | 'se' = isSE ? 'se' : 'sw';
        const lblPlane = lblFace === 'sw' ? bigBox.y + bigBox.h + 0.005 : bigBox.x + bigBox.w + 0.005;
        const lblU = lblFace === 'sw' ? bigBox.x + bigBox.w * 0.45 : bigBox.y + bigBox.h * 0.45;
        const lbl = facePt(ox, oy, lblFace, lblPlane, lblU, 13);
        ctx.fillStyle = '#F8FAFC';
        ctx.fillRect(lbl.x - 2, lbl.y - 2, 5, 4);
      },
    },
    {
      depth: depthOf(gpuCrate),
      draw: () => {
        drawIsoBox(
          ctx,
          ox,
          oy,
          gpuCrate.x,
          gpuCrate.y,
          gpuCrate.w,
          gpuCrate.h,
          3,
          16,
          '#1F2937',
          '#111827',
          '#090D16',
        );
        const gFace: 'sw' | 'se' = isSE ? 'se' : 'sw';
        const gPlane = gFace === 'sw' ? gpuCrate.y + gpuCrate.h + 0.004 : gpuCrate.x + gpuCrate.w + 0.004;
        const gU0 = (gFace === 'sw' ? gpuCrate.x : gpuCrate.y) + 0.04;
        const gU1 = gU0 + (gFace === 'sw' ? gpuCrate.w : gpuCrate.h) - 0.08;
        drawFaceLine(ctx, ox, oy, gFace, gPlane, gU0, 11, gU1, 11, PALETTE.money, 2);
      },
    },
  ].sort((a, b) => a.depth - b.depth);

  for (const b of lowerBoxes) b.draw();

  // Stacked smaller parcel resting on top of the big box
  drawIsoBox(
    ctx,
    ox,
    oy,
    topParcel.x,
    topParcel.y,
    topParcel.w,
    topParcel.h,
    19,
    31,
    SHADES.cardboardLight,
    SHADES.cardboard,
    SHADES.cardboardDark,
  );
  const l2Face: 'sw' | 'se' = isSE ? 'se' : 'sw';
  const l2Plane = l2Face === 'sw' ? topParcel.y + topParcel.h + 0.005 : topParcel.x + topParcel.w + 0.005;
  const l2U = (l2Face === 'sw' ? topParcel.x : topParcel.y) + (l2Face === 'sw' ? topParcel.w : topParcel.h) * 0.48;
  const lbl2 = facePt(ox, oy, l2Face, l2Plane, l2U, 25);
  ctx.fillStyle = '#FEF3C7';
  ctx.fillRect(lbl2.x - 2, lbl2.y - 1, 4, 3);

  return { canvas, width: cw, height: ch, anchorX: ox, anchorY: oy };
}

/**
 * Pure cache key builder using all 4 exact cardinal rotations (`r0`, `r90`, `r180`, `r270`).
 */
export function getObjectSpriteCacheKey(
  objectType: GridObjectType,
  rotation: GridRotation,
  widthTiles?: number,
  heightTiles?: number,
  corporate = false,
): string {
  const rot = normalizeRotation(rotation);
  const sizeKey =
    objectType === 'office_glass'
      ? `:${widthTiles ?? 3}x${heightTiles ?? 2}${corporate ? ':corp' : ''}`
      : '';
  return `${objectType}:r${rot}${sizeKey}`;
}

export class SpriteCache {
  private readonly floorCache = new Map<FloorTileKey, CachedSprite>();
  private readonly objectCache = new Map<string, CachedSprite>();
  private readonly propCache = new Map<PropSpriteKey, CachedSprite>();

  getFloorTile(key: FloorTileKey): CachedSprite | null {
    if (typeof document === 'undefined') return null;
    const hit = this.floorCache.get(key);
    if (hit) return hit;
    const sprite = drawFloorTile(key);
    this.floorCache.set(key, sprite);
    return sprite;
  }

  getObjectSprite(
    objectType: GridObjectType,
    rotation: GridRotation,
    widthTiles?: number,
    heightTiles?: number,
    corporate = false,
  ): CachedSprite | null {
    if (typeof document === 'undefined') return null;
    const rot = normalizeRotation(rotation);
    const cacheKey = getObjectSpriteCacheKey(objectType, rot, widthTiles, heightTiles, corporate);
    const hit = this.objectCache.get(cacheKey);
    if (hit) return hit;

    let sprite: CachedSprite;
    switch (objectType) {
      case 'floor_stand':
        sprite = drawFloorStand(rot);
        break;
      case 'workbench_rack':
        sprite = drawWorkbenchRack(rot);
        break;
      case 'rack_12u':
        sprite = drawServerRack(44, PALETTE.compute, false, rot);
        break;
      case 'rack_24u':
        sprite = drawServerRack(68, PALETTE.ai, true, rot);
        break;
      case 'rack_42u':
        sprite = drawRack42u(rot);
        break;
      case 'rack_48u_hd':
        sprite = drawRack48uHd(rot);
        break;
      case 'ups_basic':
        sprite = drawUpsBasic(rot);
        break;
      case 'ups_industrial':
        sprite = drawUpsIndustrial(rot);
        break;
      case 'ups_megawatt_bank':
        sprite = drawUpsMegawattBank(rot);
        break;
      case 'liquid_cooling_unit':
        sprite = drawLiquidCoolingUnit(rot);
        break;
      case 'cdu_cooling_unit':
        sprite = drawCduCoolingUnit(rot);
        break;
      case 'wall_extractor':
        sprite = drawWallExtractor(rot);
        break;
      case 'split_ac':
        sprite = drawSplitAc(rot);
        break;
      case 'chiller_compact':
        sprite = drawChillerCompact(rot);
        break;
      case 'founder_desk':
        sprite = drawFounderDesk(rot);
        break;
      case 'sofa_rug':
        sprite = drawSofaRug(rot);
        break;
      case 'cardboard_boxes':
        sprite = drawCardboardBoxes(rot);
        break;
      case 'electrical_panel':
        sprite = drawElectricalPanel(rot);
        break;
      case 'garage_door':
        sprite = drawGarageDoor();
        break;
      case 'office_glass':
        sprite = drawOfficeGlass(widthTiles ?? 3, heightTiles ?? 2, corporate, rot);
        break;
      default:
        sprite = drawServerRack(44, PALETTE.muted, false, rot);
        break;
    }

    this.objectCache.set(cacheKey, sprite);
    return sprite;
  }

  getObjectCacheSize(): number {
    return this.objectCache.size;
  }

  getPropSprite(key: PropSpriteKey): CachedSprite | null {
    if (typeof document === 'undefined') return null;
    const hit = this.propCache.get(key);
    if (hit) return hit;
    let sprite: CachedSprite;
    switch (key) {
      case 'shelf_boxes':
        sprite = drawShelfBoxesProp();
        break;
      case 'sofa_rug':
        sprite = drawSofaRug(0);
        break;
      case 'wall_whiteboard':
        sprite = drawWallWhiteboardProp();
        break;
      case 'wall_poster':
        sprite = drawWallPosterProp();
        break;
      case 'cardboard_boxes':
        sprite = drawCardboardBoxes(0);
        break;
    }
    this.propCache.set(key, sprite);
    return sprite;
  }

  clear(): void {
    this.floorCache.clear();
    this.objectCache.clear();
    this.propCache.clear();
  }
}

export const sharedSpriteCache = new SpriteCache();
