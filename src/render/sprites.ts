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
  | 'ind_vent';

export type PropSpriteKey = 'shelf_boxes' | 'sofa_rug';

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

  // Thin concrete/raised-floor edge skirt
  const left = isoPt(ox, oy, 0, 1, 0);
  const bottom = isoPt(ox, oy, 1, 1, 0);
  const right = isoPt(ox, oy, 1, 0, 0);
  const topPt = isoPt(ox, oy, 0, 0, 0);

  fillPoly(
    ctx,
    [left, bottom, { x: bottom.x, y: bottom.y + slabDepth }, { x: left.x, y: left.y + slabDepth }],
    isGarage ? '#46434D' : '#141B29',
  );
  fillPoly(
    ctx,
    [bottom, right, { x: right.x, y: right.y + slabDepth }, { x: bottom.x, y: bottom.y + slabDepth }],
    isGarage ? '#3A3740' : '#0F1521',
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
    const innerColor = hexToRgba(PALETTE.compute, key === 'ind_vent' ? 0.14 : 0.05);
    const iPts = [
      isoPt(ox, oy, 0.14, 0.14, 0),
      isoPt(ox, oy, 0.86, 0.14, 0),
      isoPt(ox, oy, 0.86, 0.86, 0),
      isoPt(ox, oy, 0.14, 0.86, 0),
    ];
    fillPoly(ctx, iPts, innerColor, hexToRgba(SHADES.indFloorSpec, 0.4), 1);

    if (key === 'ind_vent') {
      // Cold-aisle perforated vent slots
      ctx.strokeStyle = hexToRgba('#020617', 0.7);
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
      ctx.fillStyle = hexToRgba(PALETTE.pipeCold, 0.08);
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
    ctx.fillStyle = hexToRgba('#94A3B8', 0.15);
    ctx.fillRect(corner.x, corner.y, 1, 1);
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
  const cw = (w + h) * HALF_TILE_W + 32;
  const ch = (w + h) * HALF_TILE_H + 80;
  const ox = h * HALF_TILE_W + 16;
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

  // Left & right metal door threshold pillars (low so interior stays readable!)
  drawIsoBox(ctx, ox, oy, 0.0, 0.78, 0.14, 0.2, 0, 22, '#64748B', '#475569', '#334155');
  drawIsoBox(ctx, ox, oy, 1.86, 0.78, 0.14, 0.2, 0, 22, '#64748B', '#475569', '#334155');

  // Corrugated rolled steel mat / threshold lip
  const m0 = isoPt(ox, oy, 0.14, 0.76, 1);
  const m1 = isoPt(ox, oy, 1.86, 0.76, 1);
  const m2 = isoPt(ox, oy, 1.86, 0.85, 1);
  const m3 = isoPt(ox, oy, 0.14, 0.85, 1);
  fillPoly(ctx, [m0, m1, m2, m3], SHADES.garageMetalDoor, SHADES.garageMetalDark, 1);

  // Overhead subtle rolled steel lintel shadow indicator (transparent dashed arch)
  const archL = isoPt(ox, oy, 0.08, 0.88, 22);
  const archR = isoPt(ox, oy, 1.92, 0.88, 22);
  ctx.strokeStyle = hexToRgba(PALETTE.garageLamp, 0.28);
  ctx.lineWidth = 2;
  ctx.setLineDash([5, 4]);
  ctx.beginPath();
  ctx.moveTo(archL.x, archL.y);
  ctx.lineTo(archR.x, archR.y);
  ctx.stroke();
  ctx.setLineDash([]);

  return { canvas, width: cw, height: ch, anchorX: ox, anchorY: oy };
}

function drawOfficeGlass(): CachedSprite {
  const w = 3;
  const h = 2;
  const cw = (w + h) * HALF_TILE_W + 40;
  const ch = (w + h) * HALF_TILE_H + 120;
  const ox = h * HALF_TILE_W + 20;
  const oy = ch - (w + h) * HALF_TILE_H - 12;
  const { canvas, ctx } = createOffscreen(cw, ch);

  // Warm laminated wood interior floor platform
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
    '#6B5340',
    '#4A3728',
    '#33261B',
  );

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

  // Potted office plant in corner
  drawIsoBox(ctx, ox, oy, 2.35, 0.3, 0.35, 0.35, 4, 15, '#78350F', '#92400E', '#451A03');
  const leaf = isoPt(ox, oy, 2.52, 0.48, 24);
  ctx.fillStyle = '#16A34A';
  ctx.beginPath();
  ctx.arc(leaf.x, leaf.y, 9, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#22C55E';
  ctx.beginPath();
  ctx.arc(leaf.x - 2, leaf.y - 3, 5, 0, Math.PI * 2);
  ctx.fill();

  // Glass partition walls (front-left along y=h, front-right along x=w)
  const wallH = 62;
  // Front-left glass
  fillPoly(
    ctx,
    [
      isoPt(ox, oy, 0.04, h - 0.04, wallH),
      isoPt(ox, oy, w - 0.04, h - 0.04, wallH),
      isoPt(ox, oy, w - 0.04, h - 0.04, 4),
      isoPt(ox, oy, 0.04, h - 0.04, 4),
    ],
    hexToRgba(SHADES.indGlassTint, 0.28),
    '#475569',
    2,
  );

  // Glass door frame & handle near left corner
  fillPoly(
    ctx,
    [
      isoPt(ox, oy, 0.35, h - 0.038, wallH - 6),
      isoPt(ox, oy, 0.95, h - 0.038, wallH - 6),
      isoPt(ox, oy, 0.95, h - 0.038, 4),
      isoPt(ox, oy, 0.35, h - 0.038, 4),
    ],
    hexToRgba('#67E8F9', 0.14),
    '#64748B',
    1.5,
  );

  // Specular diagonal glass streaks
  ctx.strokeStyle = hexToRgba('#E0F2FE', 0.38);
  ctx.lineWidth = 3;
  for (const sx of [1.2, 2.1]) {
    const a = isoPt(ox, oy, sx, h - 0.035, 16);
    const b = isoPt(ox, oy, sx + 0.32, h - 0.035, 52);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }

  // Anodized dark aluminum mullions
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 3;
  for (const mx of [0.04, 1.0, 2.0, w - 0.04]) {
    const top = isoPt(ox, oy, mx, h - 0.04, wallH);
    const bot = isoPt(ox, oy, mx, h - 0.04, 4);
    ctx.beginPath();
    ctx.moveTo(top.x, top.y);
    ctx.lineTo(bot.x, bot.y);
    ctx.stroke();
  }

  // Sleek top beam
  const beamA = isoPt(ox, oy, 0.04, h - 0.04, wallH);
  const beamB = isoPt(ox, oy, w - 0.04, h - 0.04, wallH);
  const beamC = isoPt(ox, oy, w - 0.04, 0.04, wallH);
  ctx.strokeStyle = '#64748B';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(beamA.x, beamA.y);
  ctx.lineTo(beamB.x, beamB.y);
  ctx.lineTo(beamC.x, beamC.y);
  ctx.stroke();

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
  const cw = 110;
  const ch = 84;
  const ox = 55;
  const oy = 42;
  const { canvas, ctx } = createOffscreen(cw, ch);

  // Woven startup rug
  fillPoly(
    ctx,
    [
      isoPt(ox, oy, 0.0, 0.0, 1),
      isoPt(ox, oy, 1.4, 0.0, 1),
      isoPt(ox, oy, 1.4, 0.9, 1),
      isoPt(ox, oy, 0.0, 0.9, 1),
    ],
    SHADES.garageRug,
    SHADES.garageRugAccent,
    2,
  );
  fillPoly(
    ctx,
    [
      isoPt(ox, oy, 0.2, 0.18, 1.5),
      isoPt(ox, oy, 1.2, 0.18, 1.5),
      isoPt(ox, oy, 1.2, 0.72, 1.5),
      isoPt(ox, oy, 0.2, 0.72, 1.5),
    ],
    hexToRgba(SHADES.garageRugAccent, 0.35),
  );

  // Compact dark-blue couch
  drawIsoBox(ctx, ox, oy, 0.12, 0.08, 1.0, 0.42, 2, 11, SHADES.garageSofaLight, SHADES.garageSofa, '#253147');
  drawIsoBox(ctx, ox, oy, 0.12, 0.08, 1.0, 0.14, 11, 24, SHADES.garageSofaLight, SHADES.garageSofa, '#1E293B');
  drawIsoBox(ctx, ox, oy, 0.08, 0.08, 0.1, 0.42, 11, 18, SHADES.garageSofaLight, '#253147', '#1E293B');
  drawIsoBox(ctx, ox, oy, 1.06, 0.08, 0.1, 0.42, 11, 18, SHADES.garageSofaLight, '#253147', '#1E293B');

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

  getObjectSprite(objectType: GridObjectType, rotation: GridRotation): CachedSprite | null {
    if (typeof document === 'undefined') return null;
    const rotated = rotation === 90 || rotation === 270;
    const cacheKey = `${objectType}:${rotated ? 'rot' : 'std'}`;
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
        sprite = drawOfficeGlass();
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
    const sprite = key === 'shelf_boxes' ? drawShelfBoxesProp() : drawSofaRugProp();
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
