import { describe, expect, it } from 'vitest';
import { getFacilityDefById } from '@/data/facilities';
import {
  AUTO_FIT_MIN_ZOOM,
  MAX_ZOOM,
  MIN_ZOOM,
  TILE_H,
  TILE_W,
  centerCameraOnFacility,
  clampCamera,
  clampZoom,
  getRotatedFootprint,
  screenToTile,
  tileToScreen,
  tileTopToScreen,
  zoomAtPoint,
  type CameraState,
} from '../isoMath';

describe('isoMath', () => {
  it('uses crisp 2:1 isometric tile constants', () => {
    expect(TILE_W).toBe(64);
    expect(TILE_H).toBe(32);
    expect(TILE_W / TILE_H).toBe(2);
  });

  it('lowers zoom bounds so 16x14 and 18x16 halls can fit smaller viewports', () => {
    expect(MIN_ZOOM).toBe(0.35);
    expect(AUTO_FIT_MIN_ZOOM).toBe(0.45);
    expect(clampZoom(0.2)).toBe(0.35);
    expect(clampZoom(0.4)).toBe(0.4);
  });

  it('round-trips tileToScreen <-> screenToTile for every tile in garage (8x8)', () => {
    const def = getFacilityDefById('garage');
    const cameras: CameraState[] = [
      { offsetX: 0, offsetY: 0, zoom: 1 },
      { offsetX: 640, offsetY: 220, zoom: 1.35 },
      { offsetX: -120, offsetY: 45, zoom: 0.72 },
      { offsetX: 960, offsetY: 180, zoom: 2.5 },
      { offsetX: 300, offsetY: 110, zoom: MIN_ZOOM },
      { offsetX: 500, offsetY: -80, zoom: MAX_ZOOM },
    ];

    for (const camera of cameras) {
      for (let x = 0; x < def.gridWidth; x++) {
        for (let y = 0; y < def.gridHeight; y++) {
          const screen = tileToScreen(x, y, camera);
          expect(Number.isInteger(screen.x)).toBe(true);
          expect(Number.isInteger(screen.y)).toBe(true);
          expect(screenToTile(screen.x, screen.y, camera, 'garage')).toEqual({ x, y });
        }
      }
    }
  });

  it('round-trips tileToScreen <-> screenToTile for every tile in nave-b1 (12x12)', () => {
    const def = getFacilityDefById('nave-b1');
    const camera = centerCameraOnFacility(1440, 900, 'nave-b1');

    for (let x = 0; x < def.gridWidth; x++) {
      for (let y = 0; y < def.gridHeight; y++) {
        const screen = tileToScreen(x, y, camera);
        expect(screenToTile(screen.x, screen.y, camera, 'nave-b1')).toEqual({ x, y });
      }
    }
  });

  it('centers office-c (corporate 12x12) inside viewport and round-trips all tiles', () => {
    const def = getFacilityDefById('office-c');
    expect(def.theme).toBe('corporate');
    expect(def.gridWidth).toBe(12);
    expect(def.gridHeight).toBe(12);

    const camera = centerCameraOnFacility(1440, 900, 'office-c');
    const center = tileToScreen(def.gridWidth / 2, def.gridHeight / 2, camera);
    expect(center.x).toBeGreaterThan(360);
    expect(center.x).toBeLessThan(1180);
    expect(center.y).toBeGreaterThan(220);
    expect(center.y).toBeLessThan(720);

    for (let x = 0; x < def.gridWidth; x++) {
      for (let y = 0; y < def.gridHeight; y++) {
        const screen = tileToScreen(x, y, camera);
        expect(screenToTile(screen.x, screen.y, camera, 'office-c')).toEqual({ x, y });
      }
    }
  });

  it('centers metro-dc (16x14) and campus-hq (18x16) and round-trips every tile', () => {
    const viewports: Array<[number, number]> = [
      [1280, 720],
      [1024, 640],
      [800, 600],
    ];

    for (const facilityId of ['metro-dc', 'campus-hq'] as const) {
      const def = getFacilityDefById(facilityId);
      expect(def.gridWidth).toBe(facilityId === 'metro-dc' ? 16 : 18);
      expect(def.gridHeight).toBe(facilityId === 'metro-dc' ? 14 : 16);

      for (const [vw, vh] of viewports) {
        const camera = centerCameraOnFacility(vw, vh, facilityId);
        expect(camera.zoom).toBeGreaterThanOrEqual(MIN_ZOOM);
        expect(camera.zoom).toBeLessThanOrEqual(MAX_ZOOM);

        const mid = tileToScreen(def.gridWidth / 2, def.gridHeight / 2, camera);
        expect(mid.x).toBeGreaterThan(vw * 0.18);
        expect(mid.x).toBeLessThan(vw * 0.88);
        expect(mid.y).toBeGreaterThan(vh * 0.12);
        expect(mid.y).toBeLessThan(vh * 0.92);

        for (let x = 0; x < def.gridWidth; x++) {
          for (let y = 0; y < def.gridHeight; y++) {
            const screen = tileToScreen(x, y, camera);
            expect(screenToTile(screen.x, screen.y, camera, facilityId)).toEqual({ x, y });
          }
        }
      }
    }
  });

  it('returns null when screen coordinate lies outside facility bounds', () => {
    const camera: CameraState = { offsetX: 400, offsetY: 150, zoom: 1 };
    expect(screenToTile(-5000, -5000, camera, 'garage')).toBeNull();
    expect(screenToTile(9000, 9000, camera, 'garage')).toBeNull();

    const outsideNegX = tileToScreen(-1, 3, camera);
    expect(screenToTile(outsideNegX.x, outsideNegX.y, camera, 'garage')).toBeNull();

    const outsideMaxY = tileToScreen(2, 8, camera);
    expect(screenToTile(outsideMaxY.x, outsideMaxY.y, camera, 'garage')).toBeNull();
  });

  it('computes tileTopToScreen using exact 2:1 projection offset from center', () => {
    const camera: CameraState = { offsetX: 200, offsetY: 100, zoom: 1 };
    const top = tileTopToScreen(2, 1, camera);
    const center = tileToScreen(2, 1, camera);
    expect(top).toEqual({ x: 200 + 32, y: 100 + 48 });
    expect(center).toEqual({ x: top.x, y: top.y + TILE_H / 2 });
  });

  it('clamps zoom and camera offsets within bounds', () => {
    expect(clampZoom(0.05)).toBe(MIN_ZOOM);
    expect(clampZoom(99)).toBe(MAX_ZOOM);
    expect(clampZoom(Number.NaN)).toBeGreaterThanOrEqual(MIN_ZOOM);

    const farOff: CameraState = { offsetX: 99999, offsetY: -99999, zoom: 10 };
    const clamped = clampCamera(farOff, 1280, 720, 8, 8);
    expect(clamped.zoom).toBe(MAX_ZOOM);
    expect(clamped.offsetX).toBeLessThan(99999);
    expect(clamped.offsetY).toBeGreaterThan(-99999);

    const centerAfterClamp = tileToScreen(4, 4, clamped);
    expect(centerAfterClamp.x).toBeGreaterThan(-2000);
    expect(centerAfterClamp.y).toBeLessThan(3000);
  });

  it('keeps hovered tile anchored when zooming around cursor', () => {
    const camera = centerCameraOnFacility(1440, 900, 'garage', 1.1);
    const anchor = tileToScreen(3, 4, camera);
    const zoomed = zoomAtPoint(camera, anchor.x, anchor.y, 2.0, 1440, 900, 8, 8);
    expect(zoomed.zoom).toBe(2.0);
    expect(screenToTile(anchor.x, anchor.y, zoomed, 'garage')).toEqual({ x: 3, y: 4 });
  });

  it('swaps footprint dimensions on 90/270 degree rotation', () => {
    expect(getRotatedFootprint(2, 1, 0)).toEqual({ w: 2, h: 1 });
    expect(getRotatedFootprint(2, 1, 180)).toEqual({ w: 2, h: 1 });
    expect(getRotatedFootprint(2, 1, 90)).toEqual({ w: 1, h: 2 });
    expect(getRotatedFootprint(2, 1, 270)).toEqual({ w: 1, h: 2 });
  });
});
