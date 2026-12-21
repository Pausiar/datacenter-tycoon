import type {
  ActiveGameEvent,
  FacilityInstance,
  GridItem,
  RackInstance,
  ServerHealthStatus,
  ServerInstance,
  ServerWorkload,
} from '@/sim/types';
import { getFacilityCharacters, renderCharacter } from './characters';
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

function normalizeRot(rotation: GridItem['rotation']): 0 | 90 | 180 | 270 {
  if (rotation === 90 || rotation === 180 || rotation === 270) return rotation;
  return 0;
}

function rotSubBox(
  x0: number,
  y0: number,
  bw: number,
  bh: number,
  baseW: number,
  baseH: number,
  rotation: 0 | 90 | 180 | 270,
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

function projectFaceLocal(
  originX: number,
  originY: number,
  face: 'sw' | 'se',
  planeCoord: number,
  u: number,
  lz: number,
  zoom: number,
): { x: number; y: number } {
  return face === 'sw'
    ? projectLocal(originX, originY, u, planeCoord, lz, zoom)
    : projectLocal(originX, originY, planeCoord, u, lz, zoom);
}

/**
 * Draws live mounted server chassis bays & blinking activity LEDs inside a rack, floor stand, or workbench.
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

  const rot = normalizeRot(item.rotation);
  const isSE = rot === 90 || rot === 270;
  const isRear = rot === 180 || rot === 270;
  const mainFace: 'sw' | 'se' = isSE ? 'se' : 'sw';

  if (item.objectType === 'workbench_rack' || item.objectType === 'floor_stand') {
    const isFloorStand = item.objectType === 'floor_stand';
    const baseW = isFloorStand ? 1 : 2;
    const baseH = 1;
    const z0 = isFloorStand ? 5.2 : 32;

    const slots = servers.slice(0, 2);
    const positioned = slots.map((server, i) => {
      const box = isFloorStand
        ? rotSubBox(0.14 + i * 0.41, 0.27, 0.31, 0.52, baseW, baseH, rot)
        : rotSubBox(0.26 + i * 0.78, 0.24, 0.62, 0.52, baseW, baseH, rot);
      return { server, i, box, depth: box.x + box.w * 0.5 + box.y + box.h * 0.5 };
    });
    positioned.sort((a, b) => a.depth - b.depth);

    for (const { server, i, box } of positioned) {
      if (server.status === 'throttled') hasHotWarning = true;
      if (server.status === 'faulted') hasFault = true;

      const z1 = z0 + (server.stats.rackUnits === 0 ? 19 : 11);

      const t0 = projectLocal(originX, originY, box.x, box.y, z1, zoom);
      const t1 = projectLocal(originX, originY, box.x + box.w, box.y, z1, zoom);
      const t2 = projectLocal(originX, originY, box.x + box.w, box.y + box.h, z1, zoom);
      const t3 = projectLocal(originX, originY, box.x, box.y + box.h, z1, zoom);
      const b1 = projectLocal(originX, originY, box.x + box.w, box.y, z0, zoom);
      const b2 = projectLocal(originX, originY, box.x + box.w, box.y + box.h, z0, zoom);
      const b3 = projectLocal(originX, originY, box.x, box.y + box.h, z0, zoom);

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

      // Blinking LED bar on front bezel (or dimmed rear exhaust status glow on 180/270)
      const ledColor = getLedColor(server.workload, server.status);
      const phase = timeMs * (server.status === 'faulted' ? 0.012 : 0.004) + i * 2.1;
      const basePulse =
        server.status === 'faulted'
          ? Math.sin(phase) > 0
            ? 1
            : 0.15
          : 0.55 + 0.45 * Math.sin(phase);
      const pulse = isRear ? basePulse * 0.45 : basePulse;

      const plane = mainFace === 'sw' ? box.y + box.h + 0.01 : box.x + box.w + 0.01;
      const uMid = mainFace === 'sw' ? box.x + box.w * 0.42 : box.y + box.h * 0.42;
      const ledPos = projectFaceLocal(originX, originY, mainFace, plane, uMid, z0 + (isRear ? 4 : 6), zoom);
      const sz = Math.max(2, Math.round((isFloorStand ? 2.5 : 3) * zoom));
      ctx.fillStyle = hexToRgba(ledColor, pulse);
      ctx.fillRect(ledPos.x, ledPos.y, isRear ? sz : sz * 2, sz);

      if (!isRear && pulse > 0.72) {
        ctx.fillStyle = hexToRgba(ledColor, 0.25);
        ctx.beginPath();
        ctx.arc(ledPos.x + sz, ledPos.y + sz * 0.5, sz * 2.4, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    return { hasHotWarning, hasFault };
  }

  // Standard 12U / 24U / 42U vertical rack blade slots oriented to match item.rotation
  const is42u = item.objectType === 'rack_42u';
  const is24u = item.objectType === 'rack_24u';
  const bayTop = is42u ? 82 : is24u ? 62 : 38;
  const bayBot = 9;
  const maxSlots = is42u ? 12 : is24u ? 8 : 5;
  const visibleServers = servers.slice(0, maxSlots);
  const slotStep = (bayTop - bayBot) / maxSlots;
  const frontPlane = is42u ? 0.926 : 0.905;
  const ledPlane = is42u ? 0.929 : 0.908;
  const minU = is42u ? 0.2 : 0.22;
  const maxU = is42u ? 0.8 : 0.78;

  for (let i = 0; i < visibleServers.length; i++) {
    const server = visibleServers[i];
    if (server.status === 'throttled') hasHotWarning = true;
    if (server.status === 'faulted') hasFault = true;

    const pad = is42u ? 0.55 : 0.8;
    const zBot = bayBot + i * slotStep + pad;
    const zTop = zBot + slotStep - pad * 2;
    const ledColor = getLedColor(server.workload, server.status);

    if (!isRear) {
      // Front face (0 = SW, 90 = SE): full server blade bezel & blinking LED pips
      const p0 = projectFaceLocal(originX, originY, mainFace, frontPlane, minU, zTop, zoom);
      const p1 = projectFaceLocal(originX, originY, mainFace, frontPlane, maxU, zTop, zoom);
      const p2 = projectFaceLocal(originX, originY, mainFace, frontPlane, maxU, zBot, zoom);
      const p3 = projectFaceLocal(originX, originY, mainFace, frontPlane, minU, zBot, zoom);

      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.lineTo(p3.x, p3.y);
      ctx.closePath();
      ctx.fillStyle = server.status === 'faulted' ? '#4C1D24' : is42u ? '#172033' : '#1E293B';
      ctx.fill();
      ctx.strokeStyle = '#090D16';
      ctx.lineWidth = Math.max(0.7, zoom * 0.55);
      ctx.stroke();

      const pipCount = is42u ? 4 : 3;
      for (let d = 0; d < pipCount; d++) {
        const freq = server.status === 'faulted' ? 0.015 : server.workload === 'idle' ? 0.0025 : 0.006 + d * 0.002;
        const blink = Math.sin(timeMs * freq + i * 1.7 + d * 2.3);
        const alpha = server.status === 'faulted' ? (blink > 0 ? 1 : 0.1) : 0.4 + 0.6 * Math.max(0, blink);
        const lu = is42u ? 0.25 + d * 0.14 : 0.28 + d * 0.18;
        const lp = projectFaceLocal(originX, originY, mainFace, ledPlane, lu, (zTop + zBot) / 2, zoom);
        const pip = Math.max(1.2, Math.round((is42u ? 1.8 : 2) * zoom));
        ctx.fillStyle = hexToRgba(ledColor, alpha);
        ctx.fillRect(lp.x, lp.y, pip, pip);

        if (d === 0 && alpha > 0.7) {
          ctx.fillStyle = hexToRgba(ledColor, 0.22);
          ctx.beginPath();
          ctx.arc(lp.x + pip * 0.5, lp.y + pip * 0.5, pip * 2.4, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    } else {
      // Rear face (180 = SW rear, 270 = SE rear): dimmed exhaust glow & tiny rear PSU/link LED
      const exhaustColor =
        server.status === 'faulted'
          ? PALETTE.danger
          : server.status === 'throttled'
            ? PALETTE.energy
            : '#FB923C';
      const glowPulse = 0.16 + 0.1 * Math.sin(timeMs * 0.004 + i * 1.5);
      const p0 = projectFaceLocal(originX, originY, mainFace, frontPlane, minU + 0.08, zTop, zoom);
      const p1 = projectFaceLocal(originX, originY, mainFace, frontPlane, maxU - 0.08, zTop, zoom);
      const p2 = projectFaceLocal(originX, originY, mainFace, frontPlane, maxU - 0.08, zBot, zoom);
      const p3 = projectFaceLocal(originX, originY, mainFace, frontPlane, minU + 0.08, zBot, zoom);
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.lineTo(p3.x, p3.y);
      ctx.closePath();
      ctx.fillStyle = hexToRgba(exhaustColor, server.workload === 'idle' ? glowPulse * 0.45 : glowPulse);
      ctx.fill();

      const lp = projectFaceLocal(originX, originY, mainFace, ledPlane, 0.62, (zTop + zBot) / 2, zoom);
      const pip = Math.max(1.2, Math.round(1.6 * zoom));
      ctx.fillStyle = hexToRgba(ledColor, 0.45 + 0.25 * Math.sin(timeMs * 0.005 + i));
      ctx.fillRect(lp.x, lp.y, pip, pip);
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
  const rot = normalizeRot(item.rotation);
  const onLeftWall = rot === 90 || rot === 270;
  const mirrored = rot === 180 || rot === 270;
  const face: 'sw' | 'se' = onLeftWall ? 'se' : 'sw';
  const speed = 0.004 + dutyCycle * 0.01;
  const angle = timeMs * speed;

  if (item.objectType === 'wall_extractor') {
    const centerU = mirrored ? 0.44 : 0.56;
    const center = projectFaceLocal(originX, originY, face, 0.39, centerU, 52, zoom);
    const radius = 8.5 * zoom;
    ctx.save();
    ctx.translate(center.x, center.y);
    ctx.rotate(onLeftWall ? -angle : angle);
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
    const fans =
      rot === 90
        ? [
            projectLocal(originX, originY, 0.5, 2 - 0.52, 46, zoom),
            projectLocal(originX, originY, 0.5, 2 - 1.42, 46, zoom),
          ]
        : rot === 270
          ? [
              projectLocal(originX, originY, 0.5, 0.52, 46, zoom),
              projectLocal(originX, originY, 0.5, 1.42, 46, zoom),
            ]
          : rot === 180
            ? [
                projectLocal(originX, originY, 2 - 0.52, 0.5, 46, zoom),
                projectLocal(originX, originY, 2 - 1.42, 0.5, 46, zoom),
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
    // Cool cyan mist puffs blowing into the room away from the mounted wall
    const vent = projectFaceLocal(originX, originY, face, 0.39, 0.5, 49, zoom);
    const dirX = onLeftWall ? 1 : -1;
    for (let i = 0; i < 4; i++) {
      const t = (timeMs * 0.0007 + i * 0.25) % 1;
      const px = vent.x + (i - 1.5) * 6 * zoom + dirX * t * 14 * zoom;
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
 * Renders the animated pixel founder / technician characters for the given facility.
 * Delegates to the cached hi-bit pixel-art character renderer in `./characters`.
 */
export function renderTechnicianCharacter(
  ctx: CanvasRenderingContext2D,
  facility: FacilityInstance,
  hasAlert: boolean,
  camera: CameraState,
  timeMs: number,
): void {
  const characters = getFacilityCharacters(facility, hasAlert, timeMs);
  for (const char of characters) {
    renderCharacter(ctx, char, camera, timeMs);
  }
}

/**
 * Draws live status animations on Etapa 2 UPS towers/cabinets and liquid cooling distribution units.
 */
export function renderPlaceableAnimations(
  ctx: CanvasRenderingContext2D,
  item: GridItem,
  originX: number,
  originY: number,
  zoom: number,
  timeMs: number,
  facility: FacilityInstance,
): void {
  const outage = facility.telemetry.powerOutageActive;
  const upsCoversLoad =
    facility.telemetry.upsBackupKw >= facility.telemetry.totalPowerKw &&
    facility.telemetry.upsBackupKw > 0;

  const rot = normalizeRot(item.rotation);
  const isSE = rot === 90 || rot === 270;
  const isRear = rot === 180 || rot === 270;
  const mainFace: 'sw' | 'se' = isSE ? 'se' : 'sw';

  if (item.objectType === 'ups_basic') {
    const activeColor = outage
      ? upsCoversLoad
        ? SHADES.upsCyan
        : PALETTE.energy
      : PALETTE.money;
    if (!isRear) {
      const segments = 4;
      for (let i = 0; i < segments; i++) {
        const pulse = outage
          ? 0.4 + 0.6 * Math.abs(Math.sin(timeMs * 0.008 - i * 0.7))
          : 0.7 + 0.3 * Math.sin(timeMs * 0.002 + i * 0.6);
        const pt = projectFaceLocal(originX, originY, mainFace, 0.828, 0.33 + i * 0.095, 27.5, zoom);
        const w = Math.max(2, Math.round(2.5 * zoom));
        const h = Math.max(2, Math.round(5 * zoom));
        ctx.fillStyle = hexToRgba(i === 3 && !outage ? PALETTE.energy : activeColor, pulse);
        ctx.fillRect(pt.x, pt.y - Math.round(h / 2), w, h);
      }
    } else {
      // Rear breaker/status indicator LED pip on rear panel
      const pulse = 0.45 + 0.35 * Math.sin(timeMs * 0.004);
      const pt = projectFaceLocal(originX, originY, mainFace, 0.828, 0.37, 26.5, zoom);
      const sz = Math.max(2, Math.round(2.5 * zoom));
      ctx.fillStyle = hexToRgba(outage ? PALETTE.danger : activeColor, pulse);
      ctx.fillRect(pt.x, pt.y, sz, sz);
    }
    return;
  }

  if (item.objectType === 'ups_industrial') {
    const activeColor = outage
      ? upsCoversLoad
        ? SHADES.upsCyan
        : PALETTE.danger
      : PALETTE.money;
    if (!isRear) {
      for (const gu of [0.3, 1.3]) {
        for (let i = 0; i < 4; i++) {
          const pulse = outage
            ? 0.35 + 0.65 * Math.abs(Math.sin(timeMs * 0.009 - i * 0.6))
            : 0.65 + 0.35 * Math.sin(timeMs * 0.003 + i * 0.8 + gu);
          const pt = projectFaceLocal(originX, originY, mainFace, 0.952, gu + i * 0.11, 38, zoom);
          const w = Math.max(2, Math.round(3 * zoom));
          const h = Math.max(2, Math.round(5 * zoom));
          ctx.fillStyle = hexToRgba(i === 3 && !outage ? PALETTE.energy : activeColor, pulse);
          ctx.fillRect(pt.x, pt.y - Math.round(h / 2), w, h);
        }
      }
    } else {
      // Subtle dimmed rear exhaust/fault status pip
      const pulse = 0.4 + 0.3 * Math.sin(timeMs * 0.004);
      const pt = projectFaceLocal(originX, originY, mainFace, 0.952, 1.0, 46, zoom);
      const sz = Math.max(2, Math.round(3 * zoom));
      ctx.fillStyle = hexToRgba(outage ? PALETTE.danger : activeColor, pulse);
      ctx.fillRect(pt.x, pt.y, sz, sz);
    }
    return;
  }

  if (item.objectType === 'liquid_cooling_unit') {
    const duty = Math.max(0.25, facility.telemetry.hvacDutyCycle);
    const speed = 0.0012 + duty * 0.0016;

    if (!isRear) {
      for (let i = 0; i < 3; i++) {
        const t = (timeMs * speed + i * 0.33) % 1;
        const z = 17 + (i % 2 === 0 ? t * 30 : (1 - t) * 30);
        const isWarm = i === 2;
        const uRaw = 0.3 + i * 0.28;
        const u = isSE ? 2 - uRaw : uRaw;
        const p = projectFaceLocal(originX, originY, mainFace, 0.955, u, z, zoom);
        const sz = Math.max(2, Math.round(3 * zoom));
        ctx.fillStyle = hexToRgba(isWarm ? '#FED7AA' : '#ECFEFF', 0.85);
        ctx.fillRect(p.x - Math.floor(sz / 2), p.y - Math.floor(sz / 2), sz, sz);
      }

      // Jittering pressure gauge needles on front face (0° SW and 90° SE)
      const angle = -Math.PI * 0.7 + Math.sin(timeMs * 0.005) * 0.35 * duty;
      for (const guRaw of [1.44, 1.72]) {
        const gu = isSE ? 2 - guRaw : guRaw;
        const c = projectFaceLocal(originX, originY, mainFace, 0.975, gu, 40, zoom);
        const r = Math.max(2.5, 3.6 * zoom);
        ctx.strokeStyle = PALETTE.danger;
        ctx.lineWidth = Math.max(1, 1.2 * zoom);
        ctx.beginPath();
        ctx.moveTo(c.x, c.y);
        ctx.lineTo(c.x + Math.cos(angle) * r, c.y + Math.sin(angle) * r);
        ctx.stroke();
      }
    } else {
      // Rear manifold subtle thermal flow glow pips
      for (const [vu, color] of [
        [0.46, PALETTE.pipeCold],
        [0.98, SHADES.upsCyan],
        [1.5, PALETTE.pipeHot],
      ] as const) {
        const pulse = 0.35 + 0.35 * Math.sin(timeMs * 0.004 + vu * 2);
        const p = projectFaceLocal(originX, originY, mainFace, 0.955, vu, 42, zoom);
        const sz = Math.max(2, Math.round(2.5 * zoom));
        ctx.fillStyle = hexToRgba(color, pulse);
        ctx.fillRect(p.x - Math.floor(sz / 2), p.y - Math.floor(sz / 2), sz, sz);
      }
    }
  }
}

export interface EventVisualSummary {
  hasPowerOutage: boolean;
  upsBacked: boolean;
  hasHeatwave: boolean;
  hasCyberAttack: boolean;
}

export function getFacilityEventVisuals(
  activeEvents: readonly ActiveGameEvent[] | undefined,
  facility: FacilityInstance,
): EventVisualSummary {
  const unresolved = (activeEvents ?? []).filter((e) => !e.resolved);
  const affectsFacility = (e: ActiveGameEvent) =>
    !e.targetFacilityId || e.targetFacilityId === facility.id;

  const hasPowerOutage =
    facility.telemetry.powerOutageActive ||
    unresolved.some((e) => e.kind === 'power_outage' && affectsFacility(e));
  const upsBacked =
    hasPowerOutage &&
    facility.telemetry.upsBackupKw > 0 &&
    facility.telemetry.upsBackupKw >= facility.telemetry.totalPowerKw;
  const hasHeatwave = unresolved.some((e) => e.kind === 'heatwave' && affectsFacility(e));
  const hasCyberAttack = unresolved.some((e) => e.kind === 'cyber_attack' && affectsFacility(e));

  return { hasPowerOutage, upsBacked, hasHeatwave, hasCyberAttack };
}

/**
 * Renders subtle ambient overlays and corner beacon indicators for active Etapa 2 events:
 * - power_outage: dimmed room + amber/red strobe (or calm cyan UPS-backed indicator)
 * - heatwave: warm orange thermal shimmer wave across the viewport
 * - cyber_attack: subtle pulsing magenta/red alert beacon on HUD canvas corner & panel
 */
export function renderEventEffects(
  ctx: CanvasRenderingContext2D,
  activeEvents: readonly ActiveGameEvent[] | undefined,
  facility: FacilityInstance,
  viewportW: number,
  viewportH: number,
  camera: CameraState,
  timeMs: number,
): void {
  const visuals = getFacilityEventVisuals(activeEvents, facility);
  if (!visuals.hasPowerOutage && !visuals.hasHeatwave && !visuals.hasCyberAttack) return;

  ctx.save();

  if (visuals.hasPowerOutage) {
    if (visuals.upsBacked) {
      // Dim slightly and tint calm cyan showing UPS is holding the load
      ctx.fillStyle = hexToRgba('#041524', 0.24);
      ctx.fillRect(0, 0, viewportW, viewportH);

      const pulse = 0.55 + 0.45 * Math.sin(timeMs * 0.004);
      const edge = ctx.createRadialGradient(
        viewportW * 0.5,
        viewportH * 0.5,
        Math.min(viewportW, viewportH) * 0.28,
        viewportW * 0.5,
        viewportH * 0.5,
        Math.max(viewportW, viewportH) * 0.72,
      );
      edge.addColorStop(0, 'rgba(0,0,0,0)');
      edge.addColorStop(1, hexToRgba(SHADES.upsCyan, 0.16 * pulse));
      ctx.fillStyle = edge;
      ctx.fillRect(0, 0, viewportW, viewportH);

      // Subtle corner UPS-backed pill
      drawEventCornerBeacon(ctx, viewportW - 14, 14, 'UPS ACTIVE', SHADES.upsCyan, pulse);
    } else {
      // Unprotected outage: darker room + soft amber/red emergency strobe tint
      ctx.fillStyle = hexToRgba('#050811', 0.42);
      ctx.fillRect(0, 0, viewportW, viewportH);

      const strobe = 0.35 + 0.65 * Math.pow(0.5 + 0.5 * Math.sin(timeMs * 0.006), 2);
      const edge = ctx.createRadialGradient(
        viewportW * 0.5,
        viewportH * 0.5,
        Math.min(viewportW, viewportH) * 0.22,
        viewportW * 0.5,
        viewportH * 0.5,
        Math.max(viewportW, viewportH) * 0.75,
      );
      edge.addColorStop(0, 'rgba(0,0,0,0)');
      edge.addColorStop(1, hexToRgba(PALETTE.danger, 0.24 * strobe));
      ctx.fillStyle = edge;
      ctx.fillRect(0, 0, viewportW, viewportH);

      drawEventCornerBeacon(ctx, viewportW - 14, 14, 'OUTAGE', PALETTE.danger, strobe);
    }
  }

  if (visuals.hasHeatwave) {
    // Warm orange ambient thermal shimmer across the room
    const wave = 0.7 + 0.3 * Math.sin(timeMs * 0.0025);
    const heatGrad = ctx.createLinearGradient(0, viewportH, 0, 0);
    heatGrad.addColorStop(0, hexToRgba('#EA580C', 0.12 * wave));
    heatGrad.addColorStop(0.55, hexToRgba('#FB923C', 0.05 * wave));
    heatGrad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = heatGrad;
    ctx.fillRect(0, 0, viewportW, viewportH);

    // Subtle rising horizontal shimmer bands
    ctx.fillStyle = hexToRgba('#FDBA74', 0.045);
    for (let i = 0; i < 3; i++) {
      const yNorm = 1 - ((timeMs * 0.00009 + i * 0.33) % 1);
      const bandY = snapPixel(yNorm * viewportH);
      ctx.fillRect(0, bandY, viewportW, 6);
    }

    const offsetY = visuals.hasPowerOutage ? 42 : 14;
    drawEventCornerBeacon(ctx, viewportW - 14, offsetY, 'HEATWAVE', PALETTE.energy, wave);
  }

  if (visuals.hasCyberAttack) {
    const pulse = 0.4 + 0.6 * Math.abs(Math.sin(timeMs * 0.009));

    // Faint magenta/red pulse ring around electrical panel / primary rack
    const targetItem =
      facility.gridItems.find((i) => i.objectType === 'electrical_panel') ??
      facility.gridItems.find(
        (i) =>
          i.objectType === 'rack_42u' ||
          i.objectType === 'rack_24u' ||
          i.objectType === 'rack_12u' ||
          i.objectType === 'workbench_rack' ||
          i.objectType === 'floor_stand',
      );
    if (targetItem) {
      const wx = (targetItem.gridX + 0.5 - (targetItem.gridY + 0.5)) * HALF_TILE_W * camera.zoom + camera.offsetX;
      const wy =
        (targetItem.gridX + 0.5 + targetItem.gridY + 0.5) * HALF_TILE_H * camera.zoom +
        camera.offsetY -
        42 * camera.zoom;
      const r = (18 + pulse * 14) * camera.zoom;
      ctx.strokeStyle = hexToRgba(SHADES.cyberAlert, 0.55 * pulse);
      ctx.lineWidth = Math.max(1.5, 2 * camera.zoom);
      ctx.beginPath();
      ctx.arc(snapPixel(wx), snapPixel(wy), r, 0, Math.PI * 2);
      ctx.stroke();
    }

    const offsetY =
      14 + (visuals.hasPowerOutage ? 28 : 0) + (visuals.hasHeatwave ? 28 : 0);
    drawEventCornerBeacon(ctx, viewportW - 14, offsetY, 'CYBER ALERT', SHADES.cyberAlert, pulse);
  }

  ctx.restore();
}

function drawEventCornerBeacon(
  ctx: CanvasRenderingContext2D,
  rightX: number,
  topY: number,
  label: string,
  color: string,
  pulse: number,
): void {
  ctx.save();
  ctx.font = 'bold 10px ui-monospace, SFMono-Regular, Menlo, monospace';
  const tw = Math.ceil(ctx.measureText(label).width);
  const w = tw + 24;
  const h = 21;
  const x = snapPixel(rightX - w);
  const y = snapPixel(topY);

  ctx.fillStyle = hexToRgba(PALETTE.bg, 0.86);
  ctx.strokeStyle = hexToRgba(color, 0.55 + 0.4 * pulse);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 4);
  ctx.fill();
  ctx.stroke();

  // Pulsing status dot
  ctx.fillStyle = hexToRgba(color, 0.5 + 0.5 * pulse);
  ctx.beginPath();
  ctx.arc(x + 9, y + h / 2, 3, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = color;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x + 17, y + h / 2 + 0.5);
  ctx.restore();
}
