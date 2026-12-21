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
  | 'corp_vent';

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
      const width = (3 + 2) * HALF_TILE_W + 40;
      const height = (3 + 2) * HALF_TILE_H + 120;
      return {
        width,
        height,
        anchorX: 2 * HALF_TILE_W + 20,
        anchorY: height - (3 + 2) * HALF_TILE_H - 12,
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
  outline = SHADES.outline,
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

  // Thin concrete/raised-floor edge skirt
  const left = isoPt(ox, oy, 0, 1, 0);
  const bottom = isoPt(ox, oy, 1, 1, 0);
  const right = isoPt(ox, oy, 1, 0, 0);
  const topPt = isoPt(ox, oy, 0, 0, 0);

  fillPoly(
    ctx,
    [left, bottom, { x: bottom.x, y: bottom.y + slabDepth }, { x: left.x, y: left.y + slabDepth }],
    isGarage ? '#46434D' : isCorp ? '#111827' : '#141B29',
  );
  fillPoly(
    ctx,
    [bottom, right, { x: right.x, y: right.y + slabDepth }, { x: bottom.x, y: bottom.y + slabDepth }],
    isGarage ? '#3A3740' : isCorp ? '#0B101B' : '#0F1521',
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
    const isVent = key === 'ind_vent' || key === 'corp_vent';
    const accent = isCorp ? SHADES.corpAccent : PALETTE.compute;
    const innerColor = hexToRgba(accent, isVent ? 0.14 : isCorp ? 0.04 : 0.05);
    const iPts = [
      isoPt(ox, oy, 0.14, 0.14, 0),
      isoPt(ox, oy, 0.86, 0.14, 0),
      isoPt(ox, oy, 0.86, 0.86, 0),
      isoPt(ox, oy, 0.14, 0.86, 0),
    ];
    fillPoly(ctx, iPts, innerColor, hexToRgba(isCorp ? SHADES.corpFloorSpec : SHADES.indFloorSpec, 0.45), 1);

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
      ctx.fillStyle = hexToRgba(PALETTE.pipeCold, isCorp ? 0.11 : 0.08);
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
    ctx.fillStyle = hexToRgba(isCorp ? '#CBD5E1' : '#94A3B8', isCorp ? 0.18 : 0.15);
    ctx.fillRect(corner.x, corner.y, 1, 1);
    if (isCorp) {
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

function drawWorkbenchRack(rotated: boolean): CachedSprite {
  const w = rotated ? 1 : 2;
  const h = rotated ? 2 : 1;
  const cw = (w + h) * HALF_TILE_W + 24;
  const ch = (w + h) * HALF_TILE_H + 80;
  const ox = h * HALF_TILE_W + 12;
  const oy = ch - (w + h) * HALF_TILE_H - 12;
  const { canvas, ctx } = createOffscreen(cw, ch);

  const legOffsets = rotated
    ? [
        [0.08, 0.08],
        [0.8, 0.08],
        [0.08, 1.8],
        [0.8, 1.8],
      ]
    : [
        [0.08, 0.08],
        [1.8, 0.08],
        [0.08, 0.8],
        [1.8, 0.8],
      ];

  // Dark steel legs
  for (const [lx, ly] of legOffsets) {
    drawIsoBox(ctx, ox, oy, lx, ly, 0.12, 0.12, 0, 26, '#334155', '#1E293B', '#0F172A');
  }

  // Lower metal shelf
  drawIsoBox(
    ctx,
    ox,
    oy,
    0.08,
    0.08,
    w - 0.16,
    h - 0.16,
    8,
    11,
    '#334155',
    '#1F2937',
    '#111827',
  );

  // Small yellow power strip on lower shelf
  drawIsoBox(ctx, ox, oy, 0.25, 0.25, 0.35, 0.2, 11, 14, '#F59E0B', '#B45309', '#78350F');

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

  // Dark anti-static mat on top
  drawIsoBox(
    ctx,
    ox,
    oy,
    0.14,
    0.14,
    w - 0.28,
    h - 0.28,
    31,
    32,
    '#243045',
    '#1B2436',
    '#131A29',
  );

  // Tool tray / screwdrivers accent
  const tx = rotated ? 0.55 : w - 0.42;
  const ty = rotated ? h - 0.42 : 0.2;
  drawIsoBox(ctx, ox, oy, tx, ty, 0.22, 0.22, 32, 35, '#DC2626', '#991B1B', '#7F1D1D');

  // Subtle metallic rack rail bracket strip on back edge
  if (!rotated) {
    drawIsoBox(ctx, ox, oy, 0.08, 0.08, w - 0.16, 0.1, 32, 40, '#475569', '#334155', '#1E293B');
  } else {
    drawIsoBox(ctx, ox, oy, 0.08, 0.08, 0.1, h - 0.16, 32, 40, '#475569', '#334155', '#1E293B');
  }

  return { canvas, width: cw, height: ch, anchorX: ox, anchorY: oy };
}

function drawServerRack(heightPx: number, labelColor: string, is24u: boolean): CachedSprite {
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
    drawIsoBox(
      ctx,
      ox,
      oy,
      0.22,
      0.22,
      0.56,
      0.56,
      heightPx,
      heightPx + 5,
      '#1F2937',
      '#111827',
      '#090D16',
    );
    const fanA = isoPt(ox, oy, 0.5, 0.5, heightPx + 5);
    ctx.fillStyle = '#0B1120';
    ctx.beginPath();
    ctx.ellipse(fanA.x, fanA.y, 10, 5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = hexToRgba(PALETTE.compute, 0.45);
    ctx.lineWidth = 1;
    ctx.stroke();
  } else {
    // Perforated vent pattern on 12U top
    const topL = isoPt(ox, oy, 0.25, 0.25, heightPx);
    const topR = isoPt(ox, oy, 0.75, 0.25, heightPx);
    const topB = isoPt(ox, oy, 0.75, 0.75, heightPx);
    const topF = isoPt(ox, oy, 0.25, 0.75, heightPx);
    fillPoly(ctx, [topL, topR, topB, topF], '#1F2937', '#111827');
  }

  // Front-left face recessed server rail cavity
  const bayTop = heightPx - 6;
  const bayBot = 9;
  fillPoly(
    ctx,
    [
      isoPt(ox, oy, 0.17, 0.901, bayTop),
      isoPt(ox, oy, 0.83, 0.901, bayTop),
      isoPt(ox, oy, 0.83, 0.901, bayBot),
      isoPt(ox, oy, 0.17, 0.901, bayBot),
    ],
    SHADES.rackVent,
    SHADES.rackRail,
    1,
  );

  // Subtle horizontal empty slot rails
  const bayRows = is24u ? 8 : 5;
  ctx.strokeStyle = hexToRgba('#475569', 0.45);
  ctx.lineWidth = 1;
  for (let i = 1; i < bayRows; i++) {
    const z = bayBot + ((bayTop - bayBot) * i) / bayRows;
    const p1 = isoPt(ox, oy, 0.19, 0.902, z);
    const p2 = isoPt(ox, oy, 0.81, 0.902, z);
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.stroke();
  }

  // Side ventilation grille lines on right face
  ctx.strokeStyle = hexToRgba('#000000', 0.55);
  for (let z = 12; z < heightPx - 8; z += 6) {
    const a = isoPt(ox, oy, 0.901, 0.2, z);
    const b = isoPt(ox, oy, 0.901, 0.8, z);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }

  // Crisp accent brand stripe along top front lip
  const s1 = isoPt(ox, oy, 0.14, 0.903, heightPx - 2);
  const s2 = isoPt(ox, oy, 0.86, 0.903, heightPx - 2);
  ctx.strokeStyle = labelColor;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(s1.x, s1.y);
  ctx.lineTo(s2.x, s2.y);
  ctx.stroke();

  // Vertical cyan rack rail posts inside cavity
  ctx.strokeStyle = hexToRgba(PALETTE.compute, 0.35);
  ctx.lineWidth = 1;
  for (const rx of [0.21, 0.79]) {
    const p1 = isoPt(ox, oy, rx, 0.903, bayTop);
    const p2 = isoPt(ox, oy, rx, 0.903, bayBot);
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.stroke();
  }

  return { canvas, width: cw, height: ch, anchorX: ox, anchorY: oy };
}

function drawRack42u(): CachedSprite {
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

  // Dual roof exhaust fan pods & overhead fiber waterfall tray
  drawIsoBox(
    ctx,
    ox,
    oy,
    0.16,
    0.16,
    0.68,
    0.68,
    heightPx,
    heightPx + 6,
    '#1E293B',
    '#0F172A',
    '#090D16',
  );
  for (const [fx, fy] of [
    [0.36, 0.45],
    [0.64, 0.45],
  ]) {
    const fan = isoPt(ox, oy, fx, fy, heightPx + 6);
    ctx.fillStyle = '#05080F';
    ctx.beginPath();
    ctx.ellipse(fan.x, fan.y, 7.5, 3.8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = hexToRgba(PALETTE.compute, 0.55);
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  // Yellow/cyan fiber cable waterfall bar at back-top corner
  const wf1 = isoPt(ox, oy, 0.22, 0.14, heightPx + 7);
  const wf2 = isoPt(ox, oy, 0.78, 0.14, heightPx + 7);
  ctx.strokeStyle = PALETTE.compute;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(wf1.x, wf1.y);
  ctx.lineTo(wf2.x, wf2.y);
  ctx.stroke();

  // Deep front perforated bay cavity
  const bayTop = heightPx - 6;
  const bayBot = 9;
  fillPoly(
    ctx,
    [
      isoPt(ox, oy, 0.15, 0.922, bayTop),
      isoPt(ox, oy, 0.85, 0.922, bayTop),
      isoPt(ox, oy, 0.85, 0.922, bayBot),
      isoPt(ox, oy, 0.15, 0.922, bayBot),
    ],
    '#070B14',
    '#334155',
    1,
  );

  // 12 dense horizontal server slot guide rails
  const bayRows = 12;
  ctx.strokeStyle = hexToRgba('#475569', 0.4);
  ctx.lineWidth = 1;
  for (let i = 1; i < bayRows; i++) {
    const z = bayBot + ((bayTop - bayBot) * i) / bayRows;
    const p1 = isoPt(ox, oy, 0.17, 0.923, z);
    const p2 = isoPt(ox, oy, 0.83, 0.923, z);
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.stroke();
  }

  // Subtle perforated hex/mesh diagonal sheen across door frame
  ctx.strokeStyle = hexToRgba('#64748B', 0.18);
  for (let z = bayBot + 4; z < bayTop; z += 5) {
    const a = isoPt(ox, oy, 0.18, 0.924, z);
    const b = isoPt(ox, oy, 0.82, 0.924, z + 2);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }

  // Dual vertical zero-U PDU power rails (amber & cyan accents)
  const pduL1 = isoPt(ox, oy, 0.17, 0.924, bayTop);
  const pduL2 = isoPt(ox, oy, 0.17, 0.924, bayBot);
  ctx.strokeStyle = hexToRgba(PALETTE.compute, 0.55);
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(pduL1.x, pduL1.y);
  ctx.lineTo(pduL2.x, pduL2.y);
  ctx.stroke();

  const pduR1 = isoPt(ox, oy, 0.83, 0.924, bayTop);
  const pduR2 = isoPt(ox, oy, 0.83, 0.924, bayBot);
  ctx.strokeStyle = hexToRgba(PALETTE.ai, 0.55);
  ctx.beginPath();
  ctx.moveTo(pduR1.x, pduR1.y);
  ctx.lineTo(pduR2.x, pduR2.y);
  ctx.stroke();

  // Enterprise side perforated exhaust louver lines
  ctx.strokeStyle = hexToRgba('#000000', 0.65);
  ctx.lineWidth = 1;
  for (let z = 11; z < heightPx - 7; z += 5) {
    const a = isoPt(ox, oy, 0.921, 0.16, z);
    const b = isoPt(ox, oy, 0.921, 0.84, z);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }

  // Top luminous enterprise header bar
  const s1 = isoPt(ox, oy, 0.12, 0.925, heightPx - 2);
  const s2 = isoPt(ox, oy, 0.88, 0.925, heightPx - 2);
  ctx.strokeStyle = PALETTE.compute;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(s1.x, s1.y);
  ctx.lineTo(s2.x, s2.y);
  ctx.stroke();

  return { canvas, width: cw, height: ch, anchorX: ox, anchorY: oy };
}

function drawUpsBasic(): CachedSprite {
  const heightPx = 38;
  const cw = TILE_W + 20;
  const ch = TILE_H + heightPx + 32;
  const ox = Math.round(cw / 2);
  const oy = ch - TILE_H - 10;
  const { canvas, ctx } = createOffscreen(cw, ch);

  // Rubberized floor feet
  drawIsoBox(ctx, ox, oy, 0.22, 0.2, 0.56, 0.6, 0, 3, '#090D16', '#05070B', '#020408');

  // Compact matte charcoal battery tower body
  drawIsoBox(
    ctx,
    ox,
    oy,
    0.2,
    0.18,
    0.6,
    0.64,
    3,
    heightPx,
    SHADES.upsTop,
    SHADES.upsBody,
    SHADES.upsSide,
  );

  // Lower battery intake grille
  fillPoly(
    ctx,
    [
      isoPt(ox, oy, 0.26, 0.823, 18),
      isoPt(ox, oy, 0.74, 0.823, 18),
      isoPt(ox, oy, 0.74, 0.823, 6),
      isoPt(ox, oy, 0.26, 0.823, 6),
    ],
    '#0B1120',
    '#334155',
    1,
  );
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 1;
  for (let z = 9; z <= 15; z += 3) {
    const a = isoPt(ox, oy, 0.28, 0.825, z);
    const b = isoPt(ox, oy, 0.72, 0.825, z);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }

  // Front recessed OLED charge display panel (live LED bars drawn in effects.ts)
  fillPoly(
    ctx,
    [
      isoPt(ox, oy, 0.27, 0.823, 33),
      isoPt(ox, oy, 0.73, 0.823, 33),
      isoPt(ox, oy, 0.73, 0.823, 22),
      isoPt(ox, oy, 0.27, 0.823, 22),
    ],
    '#090D16',
    '#475569',
    1,
  );

  // Amber/green accent stripe along upper bezel
  const bar1 = isoPt(ox, oy, 0.24, 0.824, heightPx - 2);
  const bar2 = isoPt(ox, oy, 0.76, 0.824, heightPx - 2);
  ctx.strokeStyle = PALETTE.energy;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(bar1.x, bar1.y);
  ctx.lineTo(bar2.x, bar2.y);
  ctx.stroke();

  // Top orange lightning badge + cable gland
  const bTop = isoPt(ox, oy, 0.5, 0.48, heightPx + 0.5);
  ctx.fillStyle = PALETTE.energy;
  ctx.fillRect(bTop.x - 2, bTop.y - 1, 4, 2);
  drawIsoBox(ctx, ox, oy, 0.62, 0.26, 0.12, 0.12, heightPx, heightPx + 4, '#475569', '#334155', '#1E293B');

  // Side heat-sink louvers
  ctx.strokeStyle = hexToRgba('#000000', 0.5);
  for (let z = 10; z < heightPx - 6; z += 5) {
    const a = isoPt(ox, oy, 0.802, 0.28, z);
    const b = isoPt(ox, oy, 0.802, 0.72, z);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }

  return { canvas, width: cw, height: ch, anchorX: ox, anchorY: oy };
}

function drawUpsIndustrial(rotated: boolean): CachedSprite {
  const w = rotated ? 1 : 2;
  const h = rotated ? 2 : 1;
  const cw = (w + h) * HALF_TILE_W + 30;
  const ch = (w + h) * HALF_TILE_H + 98;
  const ox = h * HALF_TILE_W + 15;
  const oy = ch - (w + h) * HALF_TILE_H - 12;
  const { canvas, ctx } = createOffscreen(cw, ch);

  // Heavy industrial steel plinth with warning stripes
  drawIsoBox(ctx, ox, oy, 0.04, 0.04, w - 0.08, h - 0.08, 0, 7, '#27272A', '#18181B', '#09090B');
  const hs1 = isoPt(ox, oy, 0.08, h - 0.038, 4);
  const hs2 = isoPt(ox, oy, w - 0.08, h - 0.038, 4);
  ctx.strokeStyle = SHADES.hazardYellow;
  ctx.lineWidth = 2.5;
  ctx.setLineDash([5, 4]);
  ctx.beginPath();
  ctx.moveTo(hs1.x, hs1.y);
  ctx.lineTo(hs2.x, hs2.y);
  ctx.stroke();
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
  if (!rotated) {
    const midT = isoPt(ox, oy, 1.0, h - 0.056, bodyH - 4);
    const midB = isoPt(ox, oy, 1.0, h - 0.056, 10);
    ctx.strokeStyle = '#090D16';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(midT.x, midT.y);
    ctx.lineTo(midB.x, midB.y);
    ctx.stroke();

    // Door handles
    for (const hx of [0.88, 1.12]) {
      const h1 = isoPt(ox, oy, hx, h - 0.054, 34);
      const h2 = isoPt(ox, oy, hx, h - 0.054, 24);
      ctx.strokeStyle = '#94A3B8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(h1.x, h1.y);
      ctx.lineTo(h2.x, h2.y);
      ctx.stroke();
    }

    // Dual recessed status gauge panels on front doors
    for (const gx of [0.24, 1.24]) {
      fillPoly(
        ctx,
        [
          isoPt(ox, oy, gx, h - 0.055, 45),
          isoPt(ox, oy, gx + 0.52, h - 0.055, 45),
          isoPt(ox, oy, gx + 0.52, h - 0.055, 31),
          isoPt(ox, oy, gx, h - 0.055, 31),
        ],
        '#090D16',
        '#475569',
        1,
      );
      // Ventilation louver slats beneath each gauge
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 1;
      for (let z = 13; z <= 25; z += 4) {
        const a = isoPt(ox, oy, gx, h - 0.055, z);
        const b = isoPt(ox, oy, gx + 0.52, h - 0.055, z);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
    }
  } else {
    // Rotated view gauge panel on right side
    fillPoly(
      ctx,
      [
        isoPt(ox, oy, w - 0.055, 0.42, 45),
        isoPt(ox, oy, w - 0.055, 1.58, 45),
        isoPt(ox, oy, w - 0.055, 1.58, 30),
        isoPt(ox, oy, w - 0.055, 0.42, 30),
      ],
      '#090D16',
      '#475569',
      1,
    );
  }

  // High-voltage warning diamond on cabinet face
  const dPos = rotated ? { x: w - 0.053, y: 1.0 } : { x: 0.5, y: h - 0.053 };
  const dTop = isoPt(ox, oy, dPos.x, dPos.y, 26);
  const dBot = isoPt(ox, oy, dPos.x, dPos.y, 16);
  const dL = isoPt(ox, oy, rotated ? dPos.x : dPos.x - 0.1, rotated ? dPos.y + 0.1 : dPos.y, 21);
  const dR = isoPt(ox, oy, rotated ? dPos.x : dPos.x + 0.1, rotated ? dPos.y - 0.1 : dPos.y, 21);
  fillPoly(ctx, [dTop, dR, dBot, dL], SHADES.hazardYellow, SHADES.hazardBlack, 1);

  // Top amber busbar & armored conduit risers
  drawIsoBox(ctx, ox, oy, 0.14, 0.14, w - 0.28, h - 0.28, bodyH, bodyH + 5, '#334155', '#1E293B', '#0F172A');
  const bus1 = isoPt(ox, oy, 0.18, h - 0.12, bodyH + 1);
  const bus2 = isoPt(ox, oy, w - 0.18, h - 0.12, bodyH + 1);
  ctx.strokeStyle = PALETTE.energy;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(bus1.x, bus1.y);
  ctx.lineTo(bus2.x, bus2.y);
  ctx.stroke();

  // Heavy conduit risers along back corner
  for (const offset of [0.22, 0.42]) {
    const c1 = isoPt(ox, oy, offset, 0.18, bodyH + 5);
    const c2 = isoPt(ox, oy, offset, 0.18, bodyH + 14);
    ctx.strokeStyle = '#64748B';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(c1.x, c1.y);
    ctx.lineTo(c2.x, c2.y);
    ctx.stroke();
  }

  return { canvas, width: cw, height: ch, anchorX: ox, anchorY: oy };
}

function drawLiquidCoolingUnit(rotated: boolean): CachedSprite {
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

  // Dark recessed coolant manifold window on front face
  if (!rotated) {
    fillPoly(
      ctx,
      [
        isoPt(ox, oy, 0.16, h - 0.056, 51),
        isoPt(ox, oy, 1.18, h - 0.056, 51),
        isoPt(ox, oy, 1.18, h - 0.056, 14),
        isoPt(ox, oy, 0.16, h - 0.056, 14),
      ],
      '#0B1526',
      '#334155',
      1.2,
    );

    // Glowing cyan supply & warm return vertical coolant tubes inside window
    for (let i = 0; i < 3; i++) {
      const tx = 0.3 + i * 0.28;
      const pTop = isoPt(ox, oy, tx, h - 0.052, 48);
      const pBot = isoPt(ox, oy, tx, h - 0.052, 16);
      ctx.strokeStyle = i === 2 ? '#FB923C' : SHADES.upsCyan;
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(pTop.x, pTop.y);
      ctx.lineTo(pBot.x, pBot.y);
      ctx.stroke();

      ctx.strokeStyle = i === 2 ? '#FED7AA' : '#CFFAFE';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(pTop.x, pTop.y);
      ctx.lineTo(pBot.x, pBot.y);
      ctx.stroke();
    }

    // Right-side telemetry panel + dual circular pressure gauges
    drawIsoBox(ctx, ox, oy, 1.3, h - 0.09, 0.56, 0.06, 20, 48, '#1E293B', '#0F172A', '#020617');
    for (const gx of [1.44, 1.72]) {
      const gCenter = isoPt(ox, oy, gx, h - 0.028, 40);
      ctx.fillStyle = '#F8FAFC';
      ctx.beginPath();
      ctx.arc(gCenter.x, gCenter.y, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    // Digital cyan readout bar below gauges
    const lcd = isoPt(ox, oy, 1.38, h - 0.028, 28);
    ctx.fillStyle = '#083344';
    ctx.fillRect(lcd.x - 1, lcd.y - 2, 14, 7);
    ctx.fillStyle = SHADES.upsCyan;
    ctx.fillRect(lcd.x + 1, lcd.y, 10, 2);
  } else {
    // Rotated CDU manifold window along right face
    fillPoly(
      ctx,
      [
        isoPt(ox, oy, w - 0.056, 0.25, 51),
        isoPt(ox, oy, w - 0.056, 1.75, 51),
        isoPt(ox, oy, w - 0.056, 1.75, 14),
        isoPt(ox, oy, w - 0.056, 0.25, 14),
      ],
      '#0B1526',
      '#334155',
      1.2,
    );
    for (let i = 0; i < 4; i++) {
      const ty = 0.45 + i * 0.36;
      const pTop = isoPt(ox, oy, w - 0.052, ty, 48);
      const pBot = isoPt(ox, oy, w - 0.052, ty, 16);
      ctx.strokeStyle = i === 3 ? '#FB923C' : SHADES.upsCyan;
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(pTop.x, pTop.y);
      ctx.lineTo(pBot.x, pBot.y);
      ctx.stroke();
    }
  }

  // Cyan coolant header accent stripe
  const s1 = isoPt(ox, oy, 0.1, h - 0.055, bodyH - 2);
  const s2 = isoPt(ox, oy, w - 0.1, h - 0.055, bodyH - 2);
  ctx.strokeStyle = SHADES.upsCyan;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(s1.x, s1.y);
  ctx.lineTo(s2.x, s2.y);
  ctx.stroke();

  // Top dual coolant pump domes & overhead supply pipes
  const pumpPts = rotated
    ? [
        [0.5, 0.55],
        [0.5, 1.45],
      ]
    : [
        [0.55, 0.5],
        [1.45, 0.5],
      ];
  for (const [px, py] of pumpPts) {
    drawIsoBox(ctx, ox, oy, px - 0.22, py - 0.22, 0.44, 0.44, bodyH, bodyH + 8, '#334155', '#1E293B', '#0F172A');
    const dome = isoPt(ox, oy, px, py, bodyH + 9);
    ctx.fillStyle = '#0EA5E9';
    ctx.beginPath();
    ctx.ellipse(dome.x, dome.y, 7, 3.5, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  const pipeL = isoPt(ox, oy, rotated ? 0.5 : 0.3, rotated ? 0.3 : 0.5, bodyH + 11);
  const pipeR = isoPt(ox, oy, rotated ? 0.5 : 1.7, rotated ? 1.7 : 0.5, bodyH + 11);
  ctx.strokeStyle = SHADES.upsCyan;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(pipeL.x, pipeL.y);
  ctx.lineTo(pipeR.x, pipeR.y);
  ctx.stroke();

  return { canvas, width: cw, height: ch, anchorX: ox, anchorY: oy };
}

function drawWallExtractor(): CachedSprite {
  const cw = TILE_W + 20;
  const ch = 104;
  const ox = Math.round(cw / 2);
  const oy = ch - TILE_H - 6;
  const { canvas, ctx } = createOffscreen(cw, ch);

  // Wall-mounted exhaust housing near wall elevation
  drawIsoBox(ctx, ox, oy, 0.12, 0.02, 0.76, 0.36, 36, 68, '#475569', '#334155', '#1E293B');

  // Dark circular fan shroud on front face
  const center = isoPt(ox, oy, 0.5, 0.385, 52);
  ctx.fillStyle = '#090D16';
  ctx.beginPath();
  ctx.ellipse(center.x, center.y, 11, 11, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#64748B';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Mounting bolts
  ctx.fillStyle = '#CBD5E1';
  ctx.fillRect(center.x - 13, center.y - 11, 2, 2);
  ctx.fillRect(center.x + 11, center.y - 11, 2, 2);
  ctx.fillRect(center.x - 13, center.y + 9, 2, 2);
  ctx.fillRect(center.x + 11, center.y + 9, 2, 2);

  // Power conduit drop line
  const cTop = isoPt(ox, oy, 0.85, 0.06, 68);
  const cBot = isoPt(ox, oy, 0.85, 0.06, 86);
  ctx.strokeStyle = '#64748B';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cTop.x, cTop.y);
  ctx.lineTo(cBot.x, cBot.y);
  ctx.stroke();

  return { canvas, width: cw, height: ch, anchorX: ox, anchorY: oy };
}

function drawSplitAc(): CachedSprite {
  const cw = TILE_W + 24;
  const ch = 112;
  const ox = Math.round(cw / 2);
  const oy = ch - TILE_H - 6;
  const { canvas, ctx } = createOffscreen(cw, ch);

  // Brushed industrial white/light-slate indoor wall unit
  drawIsoBox(ctx, ox, oy, 0.04, 0.02, 0.92, 0.34, 46, 68, '#E2E8F0', '#CBD5E1', '#94A3B8');

  // Intake grille slots along top face
  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 1;
  for (let i = 0.14; i <= 0.82; i += 0.12) {
    const a = isoPt(ox, oy, i, 0.08, 68);
    const b = isoPt(ox, oy, i, 0.28, 68);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }

  // Front louver vent slot
  fillPoly(
    ctx,
    [
      isoPt(ox, oy, 0.12, 0.365, 53),
      isoPt(ox, oy, 0.88, 0.365, 53),
      isoPt(ox, oy, 0.88, 0.365, 48),
      isoPt(ox, oy, 0.12, 0.365, 48),
    ],
    '#0F172A',
    '#475569',
    1,
  );

  // Cold cyan accent bar + LED readout
  const l1 = isoPt(ox, oy, 0.2, 0.365, 60);
  const l2 = isoPt(ox, oy, 0.56, 0.365, 60);
  ctx.strokeStyle = PALETTE.pipeCold;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(l1.x, l1.y);
  ctx.lineTo(l2.x, l2.y);
  ctx.stroke();

  const led = isoPt(ox, oy, 0.78, 0.365, 60);
  ctx.fillStyle = PALETTE.money;
  ctx.fillRect(led.x, led.y, 3, 2);

  // Insulated copper refrigerant line descending down wall
  const p1 = isoPt(ox, oy, 0.9, 0.12, 46);
  const p2 = isoPt(ox, oy, 0.9, 0.12, 2);
  ctx.strokeStyle = '#64748B';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(p1.x, p1.y);
  ctx.lineTo(p2.x, p2.y);
  ctx.stroke();

  return { canvas, width: cw, height: ch, anchorX: ox, anchorY: oy };
}

function drawChillerCompact(rotated: boolean): CachedSprite {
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
  const hs1 = isoPt(ox, oy, 0.08, h - 0.038, 4);
  const hs2 = isoPt(ox, oy, w - 0.08, h - 0.038, 4);
  ctx.strokeStyle = SHADES.hazardYellow;
  ctx.lineWidth = 2;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(hs1.x, hs1.y);
  ctx.lineTo(hs2.x, hs2.y);
  ctx.stroke();
  ctx.setLineDash([]);

  // Main chiller body
  drawIsoBox(
    ctx,
    ox,
    oy,
    0.06,
    0.06,
    w - 0.12,
    h - 0.12,
    7,
    46,
    '#64748B',
    '#475569',
    '#334155',
  );

  // Side evaporator grille
  fillPoly(
    ctx,
    [
      isoPt(ox, oy, 0.15, h - 0.058, 39),
      isoPt(ox, oy, rotated ? 0.82 : 1.35, h - 0.058, 39),
      isoPt(ox, oy, rotated ? 0.82 : 1.35, h - 0.058, 12),
      isoPt(ox, oy, 0.15, h - 0.058, 12),
    ],
    '#0F172A',
    '#1E293B',
    1,
  );

  // Horizontal condenser fins
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 1;
  for (let z = 16; z < 38; z += 4) {
    const a = isoPt(ox, oy, 0.17, h - 0.055, z);
    const b = isoPt(ox, oy, rotated ? 0.8 : 1.33, h - 0.055, z);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }

  // Hot (red) and Cold (blue) manifold pipes on right face
  const hot1 = isoPt(ox, oy, w - 0.04, 0.25, 10);
  const hot2 = isoPt(ox, oy, w - 0.04, 0.25, 42);
  ctx.strokeStyle = PALETTE.pipeHot;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(hot1.x, hot1.y);
  ctx.lineTo(hot2.x, hot2.y);
  ctx.stroke();

  const cold1 = isoPt(ox, oy, w - 0.04, 0.55, 10);
  const cold2 = isoPt(ox, oy, w - 0.04, 0.55, 42);
  ctx.strokeStyle = PALETTE.pipeCold;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(cold1.x, cold1.y);
  ctx.lineTo(cold2.x, cold2.y);
  ctx.stroke();

  // Digital status panel
  if (!rotated) {
    drawIsoBox(ctx, ox, oy, 1.48, h - 0.12, 0.32, 0.06, 22, 34, '#0B1120', '#020617', '#1E293B');
    const lcd = isoPt(ox, oy, 1.56, h - 0.055, 29);
    ctx.fillStyle = PALETTE.compute;
    ctx.fillRect(lcd.x, lcd.y, 7, 3);
  }

  // Dual fan shroud rings on top (animated blades drawn in effects.ts)
  const fanCenters = rotated
    ? [isoPt(ox, oy, 0.5, 0.52, 46), isoPt(ox, oy, 0.5, 1.42, 46)]
    : [isoPt(ox, oy, 0.52, 0.5, 46), isoPt(ox, oy, 1.42, 0.5, 46)];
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

function drawFounderDesk(rotated: boolean): CachedSprite {
  const w = rotated ? 1 : 2;
  const h = rotated ? 2 : 1;
  const cw = (w + h) * HALF_TILE_W + 28;
  const ch = (w + h) * HALF_TILE_H + 84;
  const ox = h * HALF_TILE_W + 14;
  const oy = ch - (w + h) * HALF_TILE_H - 12;
  const { canvas, ctx } = createOffscreen(cw, ch);

  // Rolling office chair tucked in front
  const cx = rotated ? 0.85 : 0.95;
  const cy = rotated ? 0.95 : 0.78;
  drawIsoBox(ctx, ox, oy, cx - 0.14, cy - 0.12, 0.28, 0.28, 0, 11, '#1F2937', '#111827', '#090D16');
  drawIsoBox(ctx, ox, oy, cx - 0.18, cy - 0.18, 0.36, 0.36, 11, 15, '#334155', '#1E293B', '#0F172A');
  drawIsoBox(ctx, ox, oy, cx - 0.18, cy + 0.12, 0.36, 0.08, 15, 31, '#475569', '#334155', '#1E293B');

  // Desk legs
  const legPos = rotated
    ? [
        [0.12, 0.12],
        [0.12, 1.78],
      ]
    : [
        [0.12, 0.12],
        [1.78, 0.12],
      ];
  for (const [lx, ly] of legPos) {
    drawIsoBox(ctx, ox, oy, lx, ly, 0.1, 0.65, 0, 24, '#334155', '#1E293B', '#0F172A');
  }

  // Warm wooden desktop
  drawIsoBox(
    ctx,
    ox,
    oy,
    0.04,
    0.04,
    w - 0.08,
    h - 0.08,
    24,
    28,
    '#B08253',
    '#8C6239',
    '#5E3F24',
  );

  // Dual glowing coding monitors
  drawIsoBox(ctx, ox, oy, 0.32, 0.12, 0.56, 0.08, 30, 48, '#334155', '#0F172A', '#1E293B');
  fillPoly(
    ctx,
    [
      isoPt(ox, oy, 0.36, 0.205, 46),
      isoPt(ox, oy, 0.84, 0.205, 46),
      isoPt(ox, oy, 0.84, 0.205, 32),
      isoPt(ox, oy, 0.36, 0.205, 32),
    ],
    '#0C4A6E',
  );
  // Crisp green/cyan code lines
  ctx.strokeStyle = PALETTE.compute;
  ctx.lineWidth = 1;
  for (let z = 35; z <= 43; z += 3) {
    const a = isoPt(ox, oy, 0.4, 0.208, z);
    const b = isoPt(ox, oy, z === 38 ? 0.78 : 0.66, 0.208, z);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }

  // Second monitor (metrics chart purple/green)
  drawIsoBox(ctx, ox, oy, 1.0, 0.14, 0.52, 0.08, 30, 47, '#334155', '#0F172A', '#1E293B');
  fillPoly(
    ctx,
    [
      isoPt(ox, oy, 1.04, 0.225, 45),
      isoPt(ox, oy, 1.48, 0.225, 45),
      isoPt(ox, oy, 1.48, 0.225, 32),
      isoPt(ox, oy, 1.04, 0.225, 32),
    ],
    '#1E1B4B',
  );
  ctx.strokeStyle = PALETTE.money;
  ctx.beginPath();
  const g1 = isoPt(ox, oy, 1.07, 0.228, 35);
  const g2 = isoPt(ox, oy, 1.2, 0.228, 39);
  const g3 = isoPt(ox, oy, 1.32, 0.228, 37);
  const g4 = isoPt(ox, oy, 1.44, 0.228, 43);
  ctx.moveTo(g1.x, g1.y);
  ctx.lineTo(g2.x, g2.y);
  ctx.lineTo(g3.x, g3.y);
  ctx.lineTo(g4.x, g4.y);
  ctx.stroke();

  // Keyboard & mouse
  drawIsoBox(ctx, ox, oy, 0.52, 0.42, 0.52, 0.18, 28, 30, '#475569', '#334155', '#1E293B');
  drawIsoBox(ctx, ox, oy, 1.12, 0.44, 0.12, 0.16, 28, 30, '#64748B', '#334155', '#1E293B');

  // Coffee mug
  drawIsoBox(ctx, ox, oy, 1.62, 0.46, 0.12, 0.12, 28, 34, '#F8FAFC', '#E2E8F0', '#CBD5E1');

  // Small amber desk lamp
  drawIsoBox(ctx, ox, oy, 0.12, 0.16, 0.14, 0.14, 28, 30, '#1E293B', '#0F172A', '#090D16');
  const lampHead = isoPt(ox, oy, 0.22, 0.26, 44);
  ctx.fillStyle = PALETTE.garageLamp;
  ctx.beginPath();
  ctx.arc(lampHead.x, lampHead.y, 4, 0, Math.PI * 2);
  ctx.fill();

  return { canvas, width: cw, height: ch, anchorX: ox, anchorY: oy };
}

function drawElectricalPanel(): CachedSprite {
  const cw = TILE_W + 24;
  const ch = 120;
  const ox = Math.round(cw / 2);
  const oy = ch - TILE_H - 8;
  const { canvas, ctx } = createOffscreen(cw, ch);

  // Armored conduits up the wall
  for (const offset of [0.22, 0.45, 0.68]) {
    const a = isoPt(ox, oy, 0.08, offset, 62);
    const b = isoPt(ox, oy, 0.08, offset, 96);
    ctx.strokeStyle = '#64748B';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }

  // Cabinet mounted on left-back wall (x=0 side)
  drawIsoBox(ctx, ox, oy, 0.02, 0.14, 0.26, 0.72, 24, 66, '#94A3B8', '#64748B', '#475569');

  // Yellow high-voltage warning diamond on front-right door
  const dTop = isoPt(ox, oy, 0.285, 0.5, 56);
  const dRight = isoPt(ox, oy, 0.285, 0.36, 48);
  const dBot = isoPt(ox, oy, 0.285, 0.5, 42);
  const dLeft = isoPt(ox, oy, 0.285, 0.64, 48);
  fillPoly(ctx, [dTop, dRight, dBot, dLeft], SHADES.hazardYellow, SHADES.hazardBlack, 1);

  // Tiny lightning mark inside hazard diamond
  const lMid = isoPt(ox, oy, 0.288, 0.5, 49);
  ctx.fillStyle = SHADES.hazardBlack;
  ctx.fillRect(lMid.x - 1, lMid.y - 3, 2, 6);

  // Status LEDs
  const ledG = isoPt(ox, oy, 0.285, 0.34, 61);
  const ledA = isoPt(ox, oy, 0.285, 0.44, 61);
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

function drawOfficeGlass(w = 3, h = 2, corporate = false): CachedSprite {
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

  if (corporate) {
    // Sleek conference table + dual executive chairs + glowing display screen
    drawIsoBox(ctx, ox, oy, 0.9, 0.55, 2.0, 0.72, 4, 21, '#334155', '#1E293B', '#0F172A');
    // Subtle cyan centerpiece strip on table
    const tStripA = isoPt(ox, oy, 1.15, 0.91, 21.5);
    const tStripB = isoPt(ox, oy, 2.65, 0.91, 21.5);
    ctx.strokeStyle = hexToRgba(SHADES.corpAccent, 0.7);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(tStripA.x, tStripA.y);
    ctx.lineTo(tStripB.x, tStripB.y);
    ctx.stroke();

    // Chairs behind table
    for (const cx of [1.25, 2.25]) {
      drawIsoBox(ctx, ox, oy, cx, 0.25, 0.34, 0.24, 4, 15, '#1E293B', '#0F172A', '#020617');
      drawIsoBox(ctx, ox, oy, cx, 0.2, 0.34, 0.08, 15, 28, '#475569', '#334155', '#1E293B');
    }

    // Laptop on table
    drawIsoBox(ctx, ox, oy, 1.55, 0.68, 0.44, 0.08, 22, 33, '#1E293B', '#0F172A', '#020617');
    fillPoly(
      ctx,
      [
        isoPt(ox, oy, 1.59, 0.765, 31),
        isoPt(ox, oy, 1.95, 0.765, 31),
        isoPt(ox, oy, 1.95, 0.765, 24),
        isoPt(ox, oy, 1.59, 0.765, 24),
      ],
      SHADES.corpAccent,
    );
  } else {
    // Interior mini desk + glowing cyan monitor
    drawIsoBox(ctx, ox, oy, 0.9, 0.35, 1.25, 0.55, 4, 22, '#9A744C', '#6E5032', '#4D3722');
    drawIsoBox(ctx, ox, oy, 1.2, 0.42, 0.48, 0.08, 23, 35, '#1E293B', '#0F172A', '#020617');
    fillPoly(
      ctx,
      [
        isoPt(ox, oy, 1.24, 0.51, 33),
        isoPt(ox, oy, 1.64, 0.51, 33),
        isoPt(ox, oy, 1.64, 0.51, 25),
        isoPt(ox, oy, 1.24, 0.51, 25),
      ],
      PALETTE.compute,
    );
  }

  // Potted office plant in back corner
  const plantX = w - 0.65;
  drawIsoBox(ctx, ox, oy, plantX, 0.3, 0.35, 0.35, 4, 15, '#78350F', '#92400E', '#451A03');
  const leaf = isoPt(ox, oy, plantX + 0.17, 0.48, 24);
  ctx.fillStyle = '#16A34A';
  ctx.beginPath();
  ctx.arc(leaf.x, leaf.y, 9, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#22C55E';
  ctx.beginPath();
  ctx.arc(leaf.x - 2, leaf.y - 3, 5, 0, Math.PI * 2);
  ctx.fill();

  // Glass partition walls (front-left along y=h, front-right along x=w)
  const wallH = corporate ? 66 : 62;
  const glassTint = corporate ? SHADES.corpGlassTint : SHADES.indGlassTint;
  fillPoly(
    ctx,
    [
      isoPt(ox, oy, 0.04, h - 0.04, wallH),
      isoPt(ox, oy, w - 0.04, h - 0.04, wallH),
      isoPt(ox, oy, w - 0.04, h - 0.04, 4),
      isoPt(ox, oy, 0.04, h - 0.04, 4),
    ],
    hexToRgba(glassTint, corporate ? 0.24 : 0.28),
    corporate ? '#64748B' : '#475569',
    2,
  );

  // Subtle horizontal frosted privacy stripe for corporate lab glass
  if (corporate) {
    fillPoly(
      ctx,
      [
        isoPt(ox, oy, 0.06, h - 0.036, 30),
        isoPt(ox, oy, w - 0.06, h - 0.036, 30),
        isoPt(ox, oy, w - 0.06, h - 0.036, 20),
        isoPt(ox, oy, 0.06, h - 0.036, 20),
      ],
      hexToRgba('#E0F2FE', 0.16),
    );
  }

  // Glass door frame & handle near left corner
  fillPoly(
    ctx,
    [
      isoPt(ox, oy, 0.35, h - 0.038, wallH - 6),
      isoPt(ox, oy, 0.95, h - 0.038, wallH - 6),
      isoPt(ox, oy, 0.95, h - 0.038, 4),
      isoPt(ox, oy, 0.35, h - 0.038, 4),
    ],
    hexToRgba('#67E8F9', 0.16),
    '#64748B',
    1.5,
  );

  // Specular diagonal glass streaks
  ctx.strokeStyle = hexToRgba('#E0F2FE', 0.38);
  ctx.lineWidth = 3;
  for (let sx = 1.2; sx < w - 0.4; sx += 0.9) {
    const a = isoPt(ox, oy, sx, h - 0.035, 16);
    const b = isoPt(ox, oy, sx + 0.32, h - 0.035, Math.min(wallH - 8, 52));
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }

  // Anodized dark aluminum mullions
  ctx.strokeStyle = corporate ? '#475569' : '#334155';
  ctx.lineWidth = 3;
  for (let mx = 0.04; mx <= w - 0.04; mx += 1.0) {
    const clampedX = Math.min(w - 0.04, mx);
    const top = isoPt(ox, oy, clampedX, h - 0.04, wallH);
    const bot = isoPt(ox, oy, clampedX, h - 0.04, 4);
    ctx.beginPath();
    ctx.moveTo(top.x, top.y);
    ctx.lineTo(bot.x, bot.y);
    ctx.stroke();
  }
  const endTop = isoPt(ox, oy, w - 0.04, h - 0.04, wallH);
  const endBot = isoPt(ox, oy, w - 0.04, h - 0.04, 4);
  ctx.beginPath();
  ctx.moveTo(endTop.x, endTop.y);
  ctx.lineTo(endBot.x, endBot.y);
  ctx.stroke();

  // Sleek top beam + corporate LED soffit strip
  const beamA = isoPt(ox, oy, 0.04, h - 0.04, wallH);
  const beamB = isoPt(ox, oy, w - 0.04, h - 0.04, wallH);
  const beamC = isoPt(ox, oy, w - 0.04, 0.04, wallH);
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

function drawSofaRugProp(): CachedSprite {
  const cw = 114;
  const ch = 88;
  const ox = 57;
  const oy = 42;
  const { canvas, ctx } = createOffscreen(cw, ch);

  // Warm crimson patterned startup rug with gold geometric border
  fillPoly(
    ctx,
    [
      isoPt(ox, oy, 0.0, 0.0, 1),
      isoPt(ox, oy, 1.45, 0.0, 1),
      isoPt(ox, oy, 1.45, 0.95, 1),
      isoPt(ox, oy, 0.0, 0.95, 1),
    ],
    SHADES.rugCrimson,
    SHADES.rugGold,
    1.5,
  );
  fillPoly(
    ctx,
    [
      isoPt(ox, oy, 0.14, 0.12, 1.4),
      isoPt(ox, oy, 1.31, 0.12, 1.4),
      isoPt(ox, oy, 1.31, 0.83, 1.4),
      isoPt(ox, oy, 0.14, 0.83, 1.4),
    ],
    hexToRgba(SHADES.garageRugAccent, 0.45),
    hexToRgba('#FEF3C7', 0.45),
    1,
  );
  // Inner diamond rug motif
  fillPoly(
    ctx,
    [
      isoPt(ox, oy, 0.72, 0.2, 1.6),
      isoPt(ox, oy, 1.05, 0.48, 1.6),
      isoPt(ox, oy, 0.72, 0.76, 1.6),
      isoPt(ox, oy, 0.39, 0.48, 1.6),
    ],
    hexToRgba(SHADES.rugGold, 0.38),
  );
  // Tiny cream fringe ticks along rug edges
  ctx.strokeStyle = hexToRgba('#FDE68A', 0.6);
  ctx.lineWidth = 1;
  for (let i = 0.1; i <= 1.35; i += 0.18) {
    const a = isoPt(ox, oy, i, 0.95, 1);
    const b = isoPt(ox, oy, i, 1.03, 1);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }

  // Warm cognac/brown tufted startup sofa on wooden feet
  for (const [fx, fy] of [
    [0.18, 0.1],
    [1.1, 0.1],
    [0.18, 0.42],
    [1.1, 0.42],
  ]) {
    drawIsoBox(ctx, ox, oy, fx, fy, 0.08, 0.08, 1, 3, '#3E2723', '#271714', '#1B0F0D');
  }
  drawIsoBox(ctx, ox, oy, 0.14, 0.08, 1.06, 0.44, 3, 12, SHADES.sofaBrownLight, SHADES.sofaBrown, SHADES.sofaBrownDark);
  // Seat cushion split seam
  const csA = isoPt(ox, oy, 0.67, 0.1, 12.2);
  const csB = isoPt(ox, oy, 0.67, 0.5, 12.2);
  ctx.strokeStyle = hexToRgba(SHADES.sofaBrownDark, 0.85);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(csA.x, csA.y);
  ctx.lineTo(csB.x, csB.y);
  ctx.stroke();
  // Sofa backrest & rolled armrests
  drawIsoBox(ctx, ox, oy, 0.14, 0.08, 1.06, 0.16, 12, 25, SHADES.sofaBrownLight, SHADES.sofaBrown, SHADES.sofaBrownDark);
  drawIsoBox(ctx, ox, oy, 0.08, 0.08, 0.11, 0.44, 12, 19, SHADES.sofaBrownLight, SHADES.sofaBrown, SHADES.sofaBrownDark);
  drawIsoBox(ctx, ox, oy, 1.15, 0.08, 0.11, 0.44, 12, 19, SHADES.sofaBrownLight, SHADES.sofaBrown, SHADES.sofaBrownDark);
  // Accent teal throw pillow tucked on left cushion
  drawIsoBox(ctx, ox, oy, 0.24, 0.22, 0.22, 0.14, 12, 18, '#22D3EE', '#0891B2', '#155E75');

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

function drawCardboardBoxesProp(): CachedSprite {
  const cw = 82;
  const ch = 78;
  const ox = 41;
  const oy = 48;
  const { canvas, ctx } = createOffscreen(cw, ch);

  // Small wooden shipping slat base
  drawIsoBox(ctx, ox, oy, 0.08, 0.12, 0.84, 0.72, 0, 3, '#7C5A3A', '#5C3F26', '#3F2B19');

  // Large bottom cardboard box with packing tape stripe
  drawIsoBox(
    ctx,
    ox,
    oy,
    0.1,
    0.14,
    0.48,
    0.46,
    3,
    19,
    SHADES.cardboardLight,
    SHADES.cardboard,
    SHADES.cardboardDark,
  );
  const tapeA = isoPt(ox, oy, 0.34, 0.14, 19.2);
  const tapeB = isoPt(ox, oy, 0.34, 0.6, 19.2);
  ctx.strokeStyle = '#E5D3B3';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(tapeA.x, tapeA.y);
  ctx.lineTo(tapeB.x, tapeB.y);
  ctx.stroke();
  // Shipping label
  const lbl = isoPt(ox, oy, 0.24, 0.605, 13);
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(lbl.x, lbl.y, 5, 4);

  // Second box beside it (GPU retail crate with green accent)
  drawIsoBox(ctx, ox, oy, 0.56, 0.26, 0.36, 0.38, 3, 16, '#1F2937', '#111827', '#090D16');
  const gA = isoPt(ox, oy, 0.58, 0.642, 11);
  const gB = isoPt(ox, oy, 0.9, 0.642, 11);
  ctx.strokeStyle = PALETTE.money;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(gA.x, gA.y);
  ctx.lineTo(gB.x, gB.y);
  ctx.stroke();

  // Stacked smaller parcel on top
  drawIsoBox(
    ctx,
    ox,
    oy,
    0.18,
    0.2,
    0.34,
    0.32,
    19,
    31,
    SHADES.cardboardLight,
    SHADES.cardboard,
    SHADES.cardboardDark,
  );
  const lbl2 = isoPt(ox, oy, 0.28, 0.525, 25);
  ctx.fillStyle = '#FEF3C7';
  ctx.fillRect(lbl2.x, lbl2.y, 4, 3);

  return { canvas, width: cw, height: ch, anchorX: ox, anchorY: oy };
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
    const rotated = rotation === 90 || rotation === 270;
    const sizeKey =
      objectType === 'office_glass'
        ? `:${widthTiles ?? 3}x${heightTiles ?? 2}${corporate ? ':corp' : ''}`
        : '';
    const cacheKey = `${objectType}:${rotated ? 'rot' : 'std'}${sizeKey}`;
    const hit = this.objectCache.get(cacheKey);
    if (hit) return hit;

    let sprite: CachedSprite;
    switch (objectType) {
      case 'workbench_rack':
        sprite = drawWorkbenchRack(rotated);
        break;
      case 'rack_12u':
        sprite = drawServerRack(44, PALETTE.compute, false);
        break;
      case 'rack_24u':
        sprite = drawServerRack(68, PALETTE.ai, true);
        break;
      case 'rack_42u':
        sprite = drawRack42u();
        break;
      case 'ups_basic':
        sprite = drawUpsBasic();
        break;
      case 'ups_industrial':
        sprite = drawUpsIndustrial(rotated);
        break;
      case 'liquid_cooling_unit':
        sprite = drawLiquidCoolingUnit(rotated);
        break;
      case 'wall_extractor':
        sprite = drawWallExtractor();
        break;
      case 'split_ac':
        sprite = drawSplitAc();
        break;
      case 'chiller_compact':
        sprite = drawChillerCompact(rotated);
        break;
      case 'founder_desk':
        sprite = drawFounderDesk(rotated);
        break;
      case 'electrical_panel':
        sprite = drawElectricalPanel();
        break;
      case 'garage_door':
        sprite = drawGarageDoor();
        break;
      case 'office_glass':
        sprite = drawOfficeGlass(widthTiles ?? 3, heightTiles ?? 2, corporate);
        break;
      default:
        sprite = drawServerRack(44, PALETTE.muted, false);
        break;
    }

    this.objectCache.set(cacheKey, sprite);
    return sprite;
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
        sprite = drawSofaRugProp();
        break;
      case 'wall_whiteboard':
        sprite = drawWallWhiteboardProp();
        break;
      case 'wall_poster':
        sprite = drawWallPosterProp();
        break;
      case 'cardboard_boxes':
        sprite = drawCardboardBoxesProp();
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
