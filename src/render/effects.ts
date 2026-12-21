import type {
  FacilityInstance,
  GridItem,
  RackInstance,
  ServerHealthStatus,
  ServerInstance,
  ServerWorkload,
} from '@/sim/types';
import { HALF_TILE_H, HALF_TILE_W, snapPixel, type CameraState } from './isoMath';
import { PALETTE, SHADES, hexToRgba } from './palette';

function projectLocal(
  originX: number,
  originY: number,
  lx: number,
  ly: number,
  lz: number,
  zoom: number,
): { x: number; y: number } {
  return {
    x: snapPixel(originX + (lx - ly) * HALF_TILE_W * zoom),
    y: snapPixel(originY + ((lx + ly) * HALF_TILE_H - lz) * zoom),
  };
}

function getLedColor(workload: ServerWorkload, status: ServerHealthStatus): string {
  if (status === 'faulted') return PALETTE.danger;
  if (status === 'throttled') return PALETTE.energy;
  if (workload === 'training') return PALETTE.ai;
  if (workload === 'inference') return PALETTE.compute;
  return PALETTE.money;
}

/**
 * Draws live mounted server chassis bays & blinking activity LEDs inside a rack or workbench.
 */
export function renderRackServersAndLeds(
  ctx: CanvasRenderingContext2D,
  item: GridItem,
  rack: RackInstance | undefined,
  servers: ServerInstance[],
  originX: number,
  originY: number,
  zoom: number,
  timeMs: number,
): { hasHotWarning: boolean; hasFault: boolean } {
  let hasHotWarning = false;
  let hasFault = false;
  if (!rack || servers.length === 0) return { hasHotWarning, hasFault };

  const rotated = item.rotation === 90 || item.rotation === 270;

  if (item.objectType === 'workbench_rack') {
    // Draw up to 2 servers sitting side-by-side on top of the workbench
    const slots = servers.slice(0, 2);
    for (let i = 0; i < slots.length; i++) {
      const server = slots[i];
      if (server.status === 'throttled') hasHotWarning = true;
      if (server.status === 'faulted') hasFault = true;

      const sx = rotated ? 0.22 : 0.26 + i * 0.78;
      const sy = rotated ? 0.26 + i * 0.78 : 0.24;
      const sw = rotated ? 0.54 : 0.62;
      const sh = rotated ? 0.62 : 0.52;
      const z0 = 32;
      const z1 = server.stats.rackUnits === 0 ? 52 : 44;

      const t0 = projectLocal(originX, originY, sx, sy, z1, zoom);
      const t1 = projectLocal(originX, originY, sx + sw, sy, z1, zoom);
      const t2 = projectLocal(originX, originY, sx + sw, sy + sh, z1, zoom);
      const t3 = projectLocal(originX, originY, sx, sy + sh, z1, zoom);
      const b1 = projectLocal(originX, originY, sx + sw, sy, z0, zoom);
      const b2 = projectLocal(originX, originY, sx + sw, sy + sh, z0, zoom);
      const b3 = projectLocal(originX, originY, sx, sy + sh, z0, zoom);

      // Chassis box
      ctx.beginPath();
      ctx.moveTo(t3.x, t3.y);
      ctx.lineTo(t2.x, t2.y);
      ctx.lineTo(b2.x, b2.y);
      ctx.lineTo(b3.x, b3.y);
      ctx.closePath();
      ctx.fillStyle = '#1F2937';
      ctx.fill();
      ctx.strokeStyle = SHADES.outline;
      ctx.lineWidth = Math.max(1, zoom * 0.8);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(t2.x, t2.y);
      ctx.lineTo(t1.x, t1.y);
      ctx.lineTo(b1.x, b1.y);
      ctx.lineTo(b2.x, b2.y);
      ctx.closePath();
      ctx.fillStyle = '#111827';
      ctx.fill();
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(t0.x, t0.y);
      ctx.lineTo(t1.x, t1.y);
      ctx.lineTo(t2.x, t2.y);
      ctx.lineTo(t3.x, t3.y);
      ctx.closePath();
      ctx.fillStyle = server.status === 'faulted' ? '#451A1A' : '#334155';
      ctx.fill();
      ctx.stroke();

      // Blinking LED bar on front-left bezel
      const ledColor = getLedColor(server.workload, server.status);
      const phase = timeMs * (server.status === 'faulted' ? 0.012 : 0.004) + i * 2.1;
      const pulse = server.status === 'faulted' ? (Math.sin(phase) > 0 ? 1 : 0.15) : 0.55 + 0.45 * Math.sin(phase);

      const ledPos = projectLocal(originX, originY, sx + sw * 0.35, sy + sh + 0.01, z0 + 6, zoom);
      const sz = Math.max(2, Math.round(3 * zoom));
      ctx.fillStyle = hexToRgba(ledColor, pulse);
      ctx.fillRect(ledPos.x, ledPos.y, sz * 2, sz);

      if (pulse > 0.72) {
        ctx.fillStyle = hexToRgba(ledColor, 0.25);
        ctx.beginPath();
        ctx.arc(ledPos.x + sz, ledPos.y + sz * 0.5, sz * 2.4, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    return { hasHotWarning, hasFault };
  }

  // Standard 12U / 24U vertical rack blade slots
  const is24u = item.objectType === 'rack_24u';
  const bayTop = is24u ? 62 : 38;
  const bayBot = 9;
  const maxSlots = is24u ? 8 : 5;
  const visibleServers = servers.slice(0, maxSlots);
  const slotStep = (bayTop - bayBot) / maxSlots;

  for (let i = 0; i < visibleServers.length; i++) {
    const server = visibleServers[i];
    if (server.status === 'throttled') hasHotWarning = true;
    if (server.status === 'faulted') hasFault = true;

    const zBot = bayBot + i * slotStep + 0.8;
    const zTop = zBot + slotStep - 1.6;

    const p0 = projectLocal(originX, originY, 0.22, 0.905, zTop, zoom);
    const p1 = projectLocal(originX, originY, 0.78, 0.905, zTop, zoom);
    const p2 = projectLocal(originX, originY, 0.78, 0.905, zBot, zoom);
    const p3 = projectLocal(originX, originY, 0.22, 0.905, zBot, zoom);

    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.lineTo(p3.x, p3.y);
    ctx.closePath();
    ctx.fillStyle = server.status === 'faulted' ? '#4C1D24' : '#1E293B';
    ctx.fill();
    ctx.strokeStyle = '#090D16';
    ctx.lineWidth = Math.max(0.8, zoom * 0.6);
    ctx.stroke();

    // Multiple blinking LED pips across the blade bezel
    const ledColor = getLedColor(server.workload, server.status);
    for (let d = 0; d < 3; d++) {
      const freq = server.status === 'faulted' ? 0.015 : server.workload === 'idle' ? 0.0025 : 0.006 + d * 0.002;
      const blink = Math.sin(timeMs * freq + i * 1.7 + d * 2.3);
      const alpha = server.status === 'faulted' ? (blink > 0 ? 1 : 0.1) : 0.4 + 0.6 * Math.max(0, blink);
      const lx = 0.28 + d * 0.18;
      const lp = projectLocal(originX, originY, lx, 0.908, (zTop + zBot) / 2, zoom);
      const pip = Math.max(1.5, Math.round(2 * zoom));
      ctx.fillStyle = hexToRgba(ledColor, alpha);
      ctx.fillRect(lp.x, lp.y, pip, pip);

      if (d === 0 && alpha > 0.7) {
        ctx.fillStyle = hexToRgba(ledColor, 0.22);
        ctx.beginPath();
        ctx.arc(lp.x + pip * 0.5, lp.y + pip * 0.5, pip * 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  return { hasHotWarning, hasFault };
}

/**
 * Draws spinning fan blades on wall extractors and compact chillers, plus cool airflow streaks on split AC.
 */
export function renderHvacAnimations(
  ctx: CanvasRenderingContext2D,
  item: GridItem,
  originX: number,
  originY: number,
  zoom: number,
  timeMs: number,
  dutyCycle: number,
): void {
  const speed = 0.004 + dutyCycle * 0.01;
  const angle = timeMs * speed;

  if (item.objectType === 'wall_extractor') {
    const center = projectLocal(originX, originY, 0.5, 0.39, 52, zoom);
    const radius = 9 * zoom;
    ctx.save();
    ctx.translate(center.x, center.y);
    ctx.rotate(angle);
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = Math.max(1.5, 2.2 * zoom);
    for (let i = 0; i < 4; i++) {
      ctx.rotate(Math.PI / 2);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(radius, 0);
      ctx.stroke();
    }
    ctx.fillStyle = '#E2E8F0';
    ctx.beginPath();
    ctx.arc(0, 0, Math.max(1.5, 2 * zoom), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  if (item.objectType === 'chiller_compact') {
    const rotated = item.rotation === 90 || item.rotation === 270;
    const fans = rotated
      ? [
          projectLocal(originX, originY, 0.5, 0.52, 46, zoom),
          projectLocal(originX, originY, 0.5, 1.42, 46, zoom),
        ]
      : [
          projectLocal(originX, originY, 0.52, 0.5, 46, zoom),
          projectLocal(originX, originY, 1.42, 0.5, 46, zoom),
        ];

    for (const fc of fans) {
      ctx.save();
      ctx.translate(fc.x, fc.y);
      ctx.scale(1, 0.5);
      ctx.rotate(angle);
      ctx.strokeStyle = '#CBD5E1';
      ctx.lineWidth = Math.max(1.5, 2.5 * zoom);
      for (let i = 0; i < 3; i++) {
        ctx.rotate((Math.PI * 2) / 3);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(10.5 * zoom, 0);
        ctx.stroke();
      }
      ctx.restore();
    }
    return;
  }

  if (item.objectType === 'split_ac') {
    // Subtle drifting cool cyan mist puffs blowing downward-left
    const vent = projectLocal(originX, originY, 0.5, 0.39, 49, zoom);
    for (let i = 0; i < 4; i++) {
      const t = ((timeMs * 0.0007 + i * 0.25) % 1);
      const px = vent.x + (i - 1.5) * 6 * zoom - t * 14 * zoom;
      const py = vent.y + t * 22 * zoom;
      const alpha = (1 - t) * (0.28 + dutyCycle * 0.28);
      ctx.fillStyle = hexToRgba(PALETTE.pipeCold, alpha);
      ctx.fillRect(snapPixel(px), snapPixel(py), Math.max(2, Math.round(3 * zoom)), Math.max(1, Math.round(2 * zoom)));
    }
  }
}

/**
 * Draws floating heat shimmer particles / sparks above warm or faulted racks.
 */
export function renderThermalParticles(
  ctx: CanvasRenderingContext2D,
  originX: number,
  originY: number,
  zoom: number,
  timeMs: number,
  heightOffset: number,
  intensity: 'warm' | 'hot' | 'fault',
  seedOffset: number,
): void {
  const count = intensity === 'fault' ? 6 : intensity === 'hot' ? 4 : 2;
  const color =
    intensity === 'fault' ? PALETTE.danger : intensity === 'hot' ? PALETTE.energy : '#FB923C';

  for (let i = 0; i < count; i++) {
    const t = ((timeMs * 0.0009 + i * (1 / count) + seedOffset * 0.13) % 1);
    const wave = Math.sin(t * Math.PI * 3 + i * 1.4) * 5 * zoom;
    const base = projectLocal(originX, originY, 0.5, 0.5, heightOffset, zoom);
    const px = snapPixel(base.x + wave + (i - count / 2) * 3.5 * zoom);
    const py = snapPixel(base.y - t * (intensity === 'fault' ? 28 : 20) * zoom);
    const alpha = Math.sin(t * Math.PI) * (intensity === 'fault' ? 0.85 : 0.55);
    const size = Math.max(2, Math.round((intensity === 'fault' ? 3 : 2.5) * zoom));
    ctx.fillStyle = hexToRgba(color, alpha);
    ctx.fillRect(px, py, size, size);
  }
}

/**
 * Draws a crisp floating warning diamond badge above an overheated or faulted rack.
 */
export function renderWarningBadge(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  zoom: number,
  timeMs: number,
  isFault: boolean,
): void {
  const bob = Math.sin(timeMs * 0.006) * 3 * zoom;
  const cx = snapPixel(x);
  const cy = snapPixel(y + bob);
  const r = Math.max(6, Math.round(9 * zoom));
  const bg = isFault ? PALETTE.danger : PALETTE.energy;

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(cx, cy - r);
  ctx.lineTo(cx + r, cy);
  ctx.lineTo(cx, cy + r);
  ctx.lineTo(cx - r, cy);
  ctx.closePath();
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.strokeStyle = SHADES.outline;
  ctx.lineWidth = Math.max(1.2, 1.5 * zoom);
  ctx.stroke();

  // Crisp exclamation mark
  ctx.fillStyle = SHADES.outline;
  const barW = Math.max(1.5, Math.round(2 * zoom));
  ctx.fillRect(cx - Math.floor(barW / 2), cy - Math.round(r * 0.5), barW, Math.round(r * 0.58));
  ctx.fillRect(cx - Math.floor(barW / 2), cy + Math.round(r * 0.2), barW, Math.max(1.5, Math.round(2 * zoom)));
  ctx.restore();
}

/**
 * Renders the animated little pixel founder / technician character moving between the desk and active rack.
 */
export function renderTechnicianCharacter(
  ctx: CanvasRenderingContext2D,
  facility: FacilityInstance,
  hasAlert: boolean,
  camera: CameraState,
  timeMs: number,
): void {
  const desk = facility.gridItems.find((i) => i.objectType === 'founder_desk');
  const rack = facility.gridItems.find(
    (i) => i.objectType === 'workbench_rack' || i.objectType === 'rack_12u' || i.objectType === 'rack_24u',
  );

  // Define two comfortable standing spots in tile coordinates
  const spotA = desk
    ? { x: desk.gridX + 0.9, y: desk.gridY + 1.35 }
    : facility.id === 'garage'
      ? { x: 5.5, y: 2.5 }
      : { x: 8.6, y: 2.5 };
  const spotB = rack
    ? { x: rack.gridX + 0.9, y: rack.gridY + 1.35 }
    : facility.id === 'garage'
      ? { x: 2.0, y: 2.6 }
      : { x: 4.5, y: 4.2 };

  // Smooth patrol cycle: pause at desk -> walk to rack -> inspect -> walk back
  const cycleSec = (timeMs / 1000) % 16;
  let posX = spotA.x;
  let posY = spotA.y;
  let walking = false;
  let facingRight = true;

  if (cycleSec < 5) {
    posX = spotA.x;
    posY = spotA.y;
  } else if (cycleSec < 8) {
    const t = (cycleSec - 5) / 3;
    posX = spotA.x + (spotB.x - spotA.x) * t;
    posY = spotA.y + (spotB.y - spotA.y) * t;
    walking = true;
    facingRight = spotB.x >= spotA.x;
  } else if (cycleSec < 13) {
    posX = spotB.x;
    posY = spotB.y;
  } else {
    const t = (cycleSec - 13) / 3;
    posX = spotB.x + (spotA.x - spotB.x) * t;
    posY = spotB.y + (spotA.y - spotB.y) * t;
    walking = true;
    facingRight = spotA.x >= spotB.x;
  }

  const worldX = (posX - posY) * HALF_TILE_W * camera.zoom + camera.offsetX;
  const worldY = (posX + posY) * HALF_TILE_H * camera.zoom + camera.offsetY;
  const z = camera.zoom;
  const sx = snapPixel(worldX);
  const sy = snapPixel(worldY);

  const bob = walking ? Math.abs(Math.sin(timeMs * 0.014)) * 2.5 * z : Math.sin(timeMs * 0.004) * 1 * z;
  const step = walking ? Math.sin(timeMs * 0.014) * 2.2 * z : 0;

  ctx.save();
  ctx.translate(sx, sy);

  // Soft ground contact shadow
  ctx.fillStyle = hexToRgba('#000000', 0.35);
  ctx.beginPath();
  ctx.ellipse(0, 0, Math.max(4, 7 * z), Math.max(2, 3.5 * z), 0, 0, Math.PI * 2);
  ctx.fill();

  const u = (v: number) => snapPixel(v * z);

  // Legs
  ctx.fillStyle = SHADES.pants;
  ctx.fillRect(u(-3.5), u(-8) + snapPixel(step), u(3), u(7));
  ctx.fillRect(u(0.5), u(-8) - snapPixel(step), u(3), u(7));

  // Shoes
  ctx.fillStyle = '#090D16';
  ctx.fillRect(u(-4), u(-2) + snapPixel(step), u(3.5), u(2));
  ctx.fillRect(u(0.5), u(-2) - snapPixel(step), u(3.5), u(2));

  // Torso (blue startup hoodie)
  ctx.fillStyle = SHADES.outline;
  ctx.fillRect(u(-5), u(-19 - bob / z), u(10), u(12));
  ctx.fillStyle = SHADES.hoodie;
  ctx.fillRect(u(-4), u(-18 - bob / z), u(8), u(10));
  ctx.fillStyle = SHADES.hoodieLight;
  ctx.fillRect(u(-3), u(-17 - bob / z), u(3), u(4));

  // Head + hair + pixel glasses
  ctx.fillStyle = SHADES.outline;
  ctx.fillRect(u(-4.5), u(-27 - bob / z), u(9), u(9));
  ctx.fillStyle = SHADES.skin;
  ctx.fillRect(u(-3.5), u(-26 - bob / z), u(7), u(7));
  ctx.fillStyle = SHADES.hair;
  ctx.fillRect(u(-4), u(-27 - bob / z), u(8), u(3));

  // Glasses facing direction
  const gx = facingRight ? -1 : -3;
  ctx.fillStyle = '#0F172A';
  ctx.fillRect(u(gx), u(-23 - bob / z), u(4.5), u(1.8));
  ctx.fillStyle = PALETTE.compute;
  ctx.fillRect(u(gx + 0.5), u(-22.5 - bob / z), u(1.2), u(1));

  // Badge glow on chest
  ctx.fillStyle = hasAlert ? PALETTE.energy : PALETTE.money;
  ctx.fillRect(u(1.5), u(-14.5 - bob / z), u(1.5), u(2));

  // Tiny floating wrench indicator when inspecting near alert
  if (!walking && cycleSec >= 8 && cycleSec < 13 && hasAlert) {
    const wy = u(-32) + snapPixel(Math.sin(timeMs * 0.01) * 2 * z);
    ctx.fillStyle = PALETTE.energy;
    ctx.fillRect(u(-1), wy, u(2), u(5));
    ctx.fillRect(u(-2.5), wy - u(1), u(5), u(2));
  }

  ctx.restore();
}
