import { getFacilityDefById } from '@/data/facilities';
import type { FacilityId, GridRotation } from '@/sim/types';

export const TILE_W = 64;
export const TILE_H = 32;
export const HALF_TILE_W = TILE_W / 2;
export const HALF_TILE_H = TILE_H / 2;

export const MIN_ZOOM = 0.35;
export const MAX_ZOOM = 3.0;
export const DEFAULT_ZOOM = 1.2;
/** Auto-fit floor used by `centerCameraOnFacility` so 16×14 / 18×16 rooms stay readable. */
export const AUTO_FIT_MIN_ZOOM = 0.45;

export interface CameraState {
  offsetX: number;
  offsetY: number;
  zoom: number;
}

export interface TileCoord {
  x: number;
  y: number;
}

export interface ScreenPoint {
  x: number;
  y: number;
}

export interface TileDiamond {
  top: ScreenPoint;
  right: ScreenPoint;
  bottom: ScreenPoint;
  left: ScreenPoint;
  center: ScreenPoint;
}

export function snapPixel(value: number): number {
  return Math.round(value);
}

export function getDevicePixelRatio(): number {
  if (typeof window === 'undefined') return 1;
  return Math.max(1, Math.min(2, window.devicePixelRatio || 1));
}

export function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return DEFAULT_ZOOM;
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom));
}

/**
 * Projects a tile corner/vertex (gx, gy) into screen coordinates.
 * (0, 0) corresponds to the top vertex of tile (0, 0).
 */
export function tileTopToScreen(tileX: number, tileY: number, camera: CameraState): ScreenPoint {
  const worldX = (tileX - tileY) * HALF_TILE_W;
  const worldY = (tileX + tileY) * HALF_TILE_H;
  return {
    x: snapPixel(worldX * camera.zoom + camera.offsetX),
    y: snapPixel(worldY * camera.zoom + camera.offsetY),
  };
}

/**
 * Projects a tile coordinate (tileX, tileY) to the pixel-snapped screen CENTER
 * of that isometric diamond so `screenToTile(tileToScreen(x, y, cam), cam)`
 * round-trips cleanly across every zoom, pan offset, and DPR.
 */
export function tileToScreen(tileX: number, tileY: number, camera: CameraState): ScreenPoint {
  const worldX = (tileX - tileY) * HALF_TILE_W;
  const worldY = (tileX + tileY + 1) * HALF_TILE_H;
  return {
    x: snapPixel(worldX * camera.zoom + camera.offsetX),
    y: snapPixel(worldY * camera.zoom + camera.offsetY),
  };
}

/**
 * Converts a screen point back to an integer tile coordinate inside the given facility.
 * Returns null if the point falls outside the facility grid bounds.
 */
export function screenToTile(
  screenX: number,
  screenY: number,
  camera: CameraState,
  facilityId: FacilityId,
): TileCoord | null {
  const zoom = camera.zoom > 0 ? camera.zoom : DEFAULT_ZOOM;
  const worldX = (screenX - camera.offsetX) / zoom;
  const worldY = (screenY - camera.offsetY) / zoom;

  const fx = (worldX / HALF_TILE_W + worldY / HALF_TILE_H) / 2;
  const fy = (worldY / HALF_TILE_H - worldX / HALF_TILE_W) / 2;

  const tx = Math.floor(fx);
  const ty = Math.floor(fy);

  if (!isInFacilityBounds(tx, ty, facilityId)) {
    return null;
  }
  return { x: tx, y: ty };
}

/**
 * Unclamped inverse projection for internal geometry / camera math.
 */
export function screenToTileFloat(
  screenX: number,
  screenY: number,
  camera: CameraState,
): { x: number; y: number } {
  const zoom = camera.zoom > 0 ? camera.zoom : DEFAULT_ZOOM;
  const worldX = (screenX - camera.offsetX) / zoom;
  const worldY = (screenY - camera.offsetY) / zoom;
  return {
    x: (worldX / HALF_TILE_W + worldY / HALF_TILE_H) / 2,
    y: (worldY / HALF_TILE_H - worldX / HALF_TILE_W) / 2,
  };
}

export function isInFacilityBounds(tileX: number, tileY: number, facilityId: FacilityId): boolean {
  const def = getFacilityDefById(facilityId);
  return tileX >= 0 && tileY >= 0 && tileX < def.gridWidth && tileY < def.gridHeight;
}

export function getTileDiamond(tileX: number, tileY: number, camera: CameraState): TileDiamond {
  const top = tileTopToScreen(tileX, tileY, camera);
  const right = tileTopToScreen(tileX + 1, tileY, camera);
  const bottom = tileTopToScreen(tileX + 1, tileY + 1, camera);
  const left = tileTopToScreen(tileX, tileY + 1, camera);
  const center = tileToScreen(tileX, tileY, camera);
  return { top, right, bottom, left, center };
}

export function getRotatedFootprint(
  width: number,
  height: number,
  rotation: GridRotation,
): { w: number; h: number } {
  if (rotation === 90 || rotation === 270) {
    return { w: height, h: width };
  }
  return { w: width, h: height };
}

export function getFacilityWorldBounds(gridWidth: number, gridHeight: number): {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  width: number;
  height: number;
  centerX: number;
  centerY: number;
} {
  // Include visual headroom for tall back walls (~104 world px above floor)
  const wallHeadroom = 112;
  const minX = -gridHeight * HALF_TILE_W;
  const maxX = gridWidth * HALF_TILE_W;
  const minY = -wallHeadroom;
  const maxY = (gridWidth + gridHeight) * HALF_TILE_H + 24;
  return {
    minX,
    maxX,
    minY,
    maxY,
    width: maxX - minX,
    height: maxY - minY,
    centerX: (minX + maxX) / 2,
    centerY: (minY + maxY) / 2,
  };
}

/**
 * Clamps camera zoom and offset so the facility never scrolls completely offscreen.
 */
export function clampCamera(
  camera: CameraState,
  viewportW: number,
  viewportH: number,
  gridWidth: number,
  gridHeight: number,
): CameraState {
  const zoom = clampZoom(camera.zoom);
  const bounds = getFacilityWorldBounds(gridWidth, gridHeight);

  const safeW = Math.max(1, viewportW);
  const safeH = Math.max(1, viewportH);

  // Allow panning up to keeping at least 120px (or half viewport if tiny) inside
  const marginX = Math.min(180, safeW * 0.3);
  const marginY = Math.min(140, safeH * 0.3);

  const minOffsetX = marginX - bounds.maxX * zoom;
  const maxOffsetX = safeW - marginX - bounds.minX * zoom;
  const minOffsetY = marginY - bounds.maxY * zoom;
  const maxOffsetY = safeH - marginY - bounds.minY * zoom;

  const offsetX =
    minOffsetX <= maxOffsetX
      ? Math.max(minOffsetX, Math.min(maxOffsetX, camera.offsetX))
      : safeW / 2 - bounds.centerX * zoom;
  const offsetY =
    minOffsetY <= maxOffsetY
      ? Math.max(minOffsetY, Math.min(maxOffsetY, camera.offsetY))
      : safeH / 2 - bounds.centerY * zoom;

  return {
    offsetX: snapPixel(offsetX),
    offsetY: snapPixel(offsetY),
    zoom,
  };
}

/**
 * Zooms smoothly around the given screen coordinate so the point under the cursor stays anchored.
 */
export function zoomAtPoint(
  camera: CameraState,
  screenX: number,
  screenY: number,
  targetZoom: number,
  viewportW: number,
  viewportH: number,
  gridWidth: number,
  gridHeight: number,
): CameraState {
  const nextZoom = clampZoom(targetZoom);
  const worldX = (screenX - camera.offsetX) / camera.zoom;
  const worldY = (screenY - camera.offsetY) / camera.zoom;
  const nextOffsetX = screenX - worldX * nextZoom;
  const nextOffsetY = screenY - worldY * nextZoom;
  return clampCamera(
    { offsetX: nextOffsetX, offsetY: nextOffsetY, zoom: nextZoom },
    viewportW,
    viewportH,
    gridWidth,
    gridHeight,
  );
}

/**
 * Computes a comfortable centered camera framing for the given facility.
 */
export function centerCameraOnFacility(
  viewportW: number,
  viewportH: number,
  facilityId: FacilityId,
  preferredZoom?: number,
): CameraState {
  const def = getFacilityDefById(facilityId);
  const bounds = getFacilityWorldBounds(def.gridWidth, def.gridHeight);

  const usableW = Math.max(240, viewportW - 220);
  const usableH = Math.max(200, viewportH - 170);

  const fitZoom = Math.min(usableW / bounds.width, usableH / bounds.height);
  const zoom = clampZoom(preferredZoom ?? Math.max(AUTO_FIT_MIN_ZOOM, Math.min(1.65, fitZoom)));

  // Slight rightward shift balances the left sidebar HUD rail
  const centerScreenX = viewportW > 640 ? viewportW * 0.52 : viewportW * 0.5;
  const centerScreenY = viewportH * 0.51;

  return clampCamera(
    {
      offsetX: centerScreenX - bounds.centerX * zoom,
      offsetY: centerScreenY - bounds.centerY * zoom,
      zoom,
    },
    viewportW,
    viewportH,
    def.gridWidth,
    def.gridHeight,
  );
}

export function pointInPolygon(px: number, py: number, polygon: ScreenPoint[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].x;
    const yi = polygon[i].y;
    const xj = polygon[j].x;
    const yj = polygon[j].y;

    const intersect =
      yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi || 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}
