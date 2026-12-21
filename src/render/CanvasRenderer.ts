import { getFacilityDefById, getPlaceableById } from '@/data/facilities';
import type {
  FacilityDefinition,
  FacilityId,
  FacilityInstance,
  GameState,
  GridItem,
  RackInstance,
  ServerInstance,
} from '@/sim/types';
import {
  renderHvacAnimations,
  renderRackServersAndLeds,
  renderTechnicianCharacter,
  renderThermalParticles,
  renderWarningBadge,
} from './effects';
import {
  HALF_TILE_H,
  HALF_TILE_W,
  TILE_H,
  getDevicePixelRatio,
  getRotatedFootprint,
  getTileDiamond,
  pointInPolygon,
  screenToTile,
  snapPixel,
  tileToScreen,
  tileTopToScreen,
  type CameraState,
  type ScreenPoint,
  type TileCoord,
} from './isoMath';
import { PALETTE, SHADES, hexToRgba, mixHex } from './palette';
import { sharedSpriteCache, type FloorTileKey } from './sprites';
import type {
  BuildPreviewState,
  IsoHitTestResult,
  IsoRenderer,
  RenderFrameOptions,
} from './index';

export interface ExtendedRenderFrameOptions extends RenderFrameOptions {
  showPowerOverlay?: boolean;
}

const WALL_HEIGHT_GARAGE = 88;
const WALL_HEIGHT_INDUSTRIAL = 96;

function tracePoly(ctx: CanvasRenderingContext2D, pts: ScreenPoint[]): void {
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(pts[i].x, pts[i].y);
  }
  ctx.closePath();
}

function drawFootprintDiamond(
  ctx: CanvasRenderingContext2D,
  gridX: number,
  gridY: number,
  width: number,
  height: number,
  camera: CameraState,
  fill: string,
  stroke?: string,
  lineWidth = 1.5,
): void {
  const pts: ScreenPoint[] = [
    tileTopToScreen(gridX, gridY, camera),
    tileTopToScreen(gridX + width, gridY, camera),
    tileTopToScreen(gridX + width, gridY + height, camera),
    tileTopToScreen(gridX, gridY + height, camera),
  ];
  tracePoly(ctx, pts);
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
}

export class CanvasRenderer implements IsoRenderer {
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private width = 1280;
  private height = 720;
  private dpr = 1;

  attach(canvas: HTMLCanvasElement): void {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.imageSmoothingEnabled = false;
      this.ctx = ctx;
    }
    this.resize(canvas.clientWidth || this.width, canvas.clientHeight || this.height);
  }

  detach(): void {
    this.canvas = null;
    this.ctx = null;
  }

  resize(width: number, height: number, dpr?: number): void {
    this.width = Math.max(1, Math.floor(width));
    this.height = Math.max(1, Math.floor(height));
    this.dpr = dpr ?? getDevicePixelRatio();
    if (!this.canvas) return;
    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
    if (this.ctx) {
      this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      this.ctx.imageSmoothingEnabled = false;
    }
  }

  tileToScreen(tileX: number, tileY: number, camera: CameraState): { x: number; y: number } {
    return tileToScreen(tileX, tileY, camera);
  }

  screenToTile(
    screenX: number,
    screenY: number,
    camera: CameraState,
    facilityId: FacilityId,
  ): TileCoord | null {
    return screenToTile(screenX, screenY, camera, facilityId);
  }

  hitTest(
    screenX: number,
    screenY: number,
    state: GameState,
    camera: CameraState,
  ): IsoHitTestResult {
    const facility = state.facilities[state.activeFacilityId];
    const items = [...facility.gridItems].sort((a, b) => this.getItemDepth(b) - this.getItemDepth(a));

    for (const item of items) {
      const fp = getRotatedFootprint(item.width, item.height, item.rotation);
      const top = tileTopToScreen(item.gridX, item.gridY, camera);
      const right = tileTopToScreen(item.gridX + fp.w, item.gridY, camera);
      const bottom = tileTopToScreen(item.gridX + fp.w, item.gridY + fp.h, camera);
      const left = tileTopToScreen(item.gridX, item.gridY + fp.h, camera);

      const heightBoost = this.getItemPickHeight(item.objectType) * camera.zoom;
      const expandedPoly: ScreenPoint[] = [
        { x: left.x, y: left.y - heightBoost },
        { x: top.x, y: top.y - heightBoost },
        { x: right.x, y: right.y - heightBoost },
        right,
        bottom,
        left,
      ];

      if (pointInPolygon(screenX, screenY, expandedPoly)) {
        return {
          tile: { x: item.gridX, y: item.gridY },
          itemId: item.id,
          rackId: item.rackId ?? null,
        };
      }
    }

    const tile = this.screenToTile(screenX, screenY, camera, state.activeFacilityId);
    return { tile, itemId: null, rackId: null };
  }

  render(options: ExtendedRenderFrameOptions): void {
    const ctx = this.ctx;
    if (!ctx) return;

    const {
      state,
      camera,
      overlayMode,
      hoveredTile,
      selectedItemId,
      buildPreview,
      timeMs,
      showPowerOverlay,
    } = options;

    const facility = state.facilities[state.activeFacilityId];
    const def = getFacilityDefById(state.activeFacilityId);
    const isGarage = def.theme === 'garage';
    const powerMode = Boolean(showPowerOverlay) || (overlayMode as string) === 'power';
    const thermalMode = overlayMode === 'thermal';
    const buildMode = overlayMode === 'build';

    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.imageSmoothingEnabled = false;

    // 1. Backdrop vignette & subtle blueprint dot grid
    this.renderBackdrop(ctx, isGarage);

    // 2. Back walls (behind floor objects)
    this.renderBackWalls(ctx, def, facility, camera, timeMs);

    // 3. Floor tiles & safety decals
    this.renderFloor(ctx, def, facility, camera, buildMode);

    // 4. Exterior apron outside garage door for grounding
    if (isGarage) {
      this.renderGarageApron(ctx, camera);
    }

    // 5. Thermal heatmap base wash under objects
    if (thermalMode) {
      this.renderThermalFloorOverlay(ctx, def, facility, state, camera, timeMs);
    }

    // 6. Power overlay cables from electrical panel to powered equipment
    if (powerMode) {
      this.renderPowerCablesOverlay(ctx, facility, state, camera, timeMs);
    }

    // 7. Hover tile diamond highlight (under objects when not selecting)
    if (hoveredTile && !buildPreview) {
      const diamond = getTileDiamond(hoveredTile.x, hoveredTile.y, camera);
      tracePoly(ctx, [diamond.top, diamond.right, diamond.bottom, diamond.left]);
      ctx.fillStyle = hexToRgba(PALETTE.compute, 0.14);
      ctx.fill();
      ctx.strokeStyle = hexToRgba(PALETTE.compute, 0.72);
      ctx.lineWidth = Math.max(1.2, 1.5 * camera.zoom);
      ctx.stroke();
    }

    // 8. Index racks & servers once per frame
    const rackById = new Map<string, RackInstance>();
    for (const r of state.racks) {
      if (r.facilityId === facility.id) rackById.set(r.id, r);
    }
    const serversByRack = new Map<string, ServerInstance[]>();
    for (const s of state.servers) {
      if (s.facilityId !== facility.id) continue;
      const list = serversByRack.get(s.rackId) ?? [];
      list.push(s);
      serversByRack.set(s.rackId, list);
    }

    const hasAnyFacilityAlert =
      facility.telemetry.temperatureC > 28 ||
      facility.telemetry.powerOverloaded ||
      state.servers.some((s) => s.facilityId === facility.id && s.status !== 'ok');

    // 9. Depth-sorted objects + animated technician
    const sortedItems = [...facility.gridItems].sort(
      (a, b) => this.getItemDepth(a) - this.getItemDepth(b),
    );
    const techDepth = this.estimateTechDepth(facility, timeMs);
    let techRendered = false;

    const powerBadges: Array<{ x: number; y: number; text: string; color: string }> = [];

    for (let idx = 0; idx < sortedItems.length; idx++) {
      const item = sortedItems[idx];
      const depth = this.getItemDepth(item);
      if (!techRendered && techDepth < depth) {
        renderTechnicianCharacter(ctx, facility, hasAnyFacilityAlert, camera, timeMs);
        techRendered = true;
      }

      const isSelected = selectedItemId === item.id;
      const fp = getRotatedFootprint(item.width, item.height, item.rotation);

      // Selected item glow underneath
      if (isSelected) {
        drawFootprintDiamond(
          ctx,
          item.gridX,
          item.gridY,
          fp.w,
          fp.h,
          camera,
          hexToRgba(PALETTE.compute, 0.2),
          PALETTE.compute,
          Math.max(2, 2.2 * camera.zoom),
        );
      }

      // Contact shadow for floor-standing objects
      if (!item.wallMounted && item.objectType !== 'garage_door' && item.objectType !== 'office_glass') {
        drawFootprintDiamond(
          ctx,
          item.gridX + 0.06,
          item.gridY + 0.08,
          fp.w - 0.08,
          fp.h - 0.08,
          camera,
          hexToRgba('#000000', 0.28),
        );
      }

      const anchor = tileTopToScreen(item.gridX, item.gridY, camera);
      const sprite = sharedSpriteCache.getObjectSprite(item.objectType, item.rotation);
      if (sprite) {
        const dx = snapPixel(anchor.x - sprite.anchorX * camera.zoom);
        const dy = snapPixel(anchor.y - sprite.anchorY * camera.zoom);
        const dw = snapPixel(sprite.width * camera.zoom);
        const dh = snapPixel(sprite.height * camera.zoom);
        ctx.drawImage(sprite.canvas, dx, dy, dw, dh);
      }

      // Dynamic mounted servers & LEDs for racks/workbenches
      const rack = item.rackId ? rackById.get(item.rackId) : undefined;
      const rackServers = rack ? (serversByRack.get(rack.id) ?? []) : [];
      const { hasHotWarning, hasFault } = renderRackServersAndLeds(
        ctx,
        item,
        rack,
        rackServers,
        anchor.x,
        anchor.y,
        camera.zoom,
        timeMs,
      );

      // Spinning fans / split A/C cool mist
      if (
        item.objectType === 'wall_extractor' ||
        item.objectType === 'chiller_compact' ||
        item.objectType === 'split_ac'
      ) {
        renderHvacAnimations(
          ctx,
          item,
          anchor.x,
          anchor.y,
          camera.zoom,
          timeMs,
          facility.telemetry.hvacDutyCycle,
        );
      }

      // Subtle heat shimmer particles and warning badges
      const roomTemp = facility.telemetry.temperatureC;
      if (rack && rackServers.length > 0) {
        const heightOffset =
          item.objectType === 'rack_24u' ? 70 : item.objectType === 'rack_12u' ? 48 : 42;
        if (hasFault) {
          renderThermalParticles(ctx, anchor.x, anchor.y, camera.zoom, timeMs, heightOffset, 'fault', idx);
          const badgePt = tileToScreen(item.gridX + fp.w * 0.5 - 0.5, item.gridY + fp.h * 0.5 - 0.5, camera);
          renderWarningBadge(ctx, badgePt.x, badgePt.y - (heightOffset + 12) * camera.zoom, camera.zoom, timeMs, true);
        } else if (hasHotWarning || roomTemp > 28) {
          renderThermalParticles(
            ctx,
            anchor.x,
            anchor.y,
            camera.zoom,
            timeMs,
            heightOffset,
            roomTemp > 34 ? 'hot' : 'warm',
            idx,
          );
          if (hasHotWarning || roomTemp > 32) {
            const badgePt = tileToScreen(item.gridX + fp.w * 0.5 - 0.5, item.gridY + fp.h * 0.5 - 0.5, camera);
            renderWarningBadge(
              ctx,
              badgePt.x,
              badgePt.y - (heightOffset + 10) * camera.zoom,
              camera.zoom,
              timeMs,
              false,
            );
          }
        }
      }

      // Collect power overlay badges to draw sharply on top
      if (powerMode) {
        if (rack) {
          const watts = rackServers.reduce(
            (sum, s) =>
              sum +
              (s.status === 'faulted'
                ? 0
                : s.workload === 'idle'
                  ? s.stats.idleWatts
                  : s.stats.loadWatts),
            0,
          );
          const labelPt = tileToScreen(item.gridX + fp.w * 0.5 - 0.5, item.gridY + fp.h * 0.5 - 0.5, camera);
          powerBadges.push({
            x: labelPt.x,
            y: labelPt.y - 54 * camera.zoom,
            text: watts >= 1000 ? `${(watts / 1000).toFixed(1)} kW` : `${Math.round(watts)} W`,
            color: facility.telemetry.powerOverloaded ? PALETTE.danger : PALETTE.energy,
          });
        } else if (
          item.objectType === 'wall_extractor' ||
          item.objectType === 'split_ac' ||
          item.objectType === 'chiller_compact'
        ) {
          const pDef = getPlaceableById(item.objectType);
          const kw = (pDef?.powerDrawKw ?? 0) * facility.telemetry.hvacDutyCycle;
          const labelPt = tileToScreen(item.gridX + fp.w * 0.5 - 0.5, item.gridY + fp.h * 0.5 - 0.5, camera);
          powerBadges.push({
            x: labelPt.x,
            y: labelPt.y - 68 * camera.zoom,
            text: `${kw.toFixed(2)} kW`,
            color: PALETTE.pipeCold,
          });
        }
      }
    }

    if (!techRendered) {
      renderTechnicianCharacter(ctx, facility, hasAnyFacilityAlert, camera, timeMs);
    }

    // 10. Build placement ghost preview
    if (buildPreview) {
      this.renderBuildPreview(ctx, buildPreview, camera, timeMs);
    }

    // 11. Floating HUD overlay pills for thermal / power mode
    if (powerMode) {
      for (const b of powerBadges) {
        this.drawPillLabel(ctx, b.x, b.y, b.text, b.color);
      }
      const bannerPt = tileTopToScreen(def.gridWidth * 0.5, 0, camera);
      const loadText = `${facility.telemetry.totalPowerKw.toFixed(1)} / ${facility.maxPowerKw.toFixed(0)} kW`;
      this.drawPillLabel(
        ctx,
        bannerPt.x,
        bannerPt.y - (isGarage ? WALL_HEIGHT_GARAGE : WALL_HEIGHT_INDUSTRIAL) * camera.zoom - 18,
        `PWR ${loadText}`,
        facility.telemetry.powerOverloaded ? PALETTE.danger : PALETTE.energy,
      );
    }

    if (thermalMode) {
      const bannerPt = tileTopToScreen(def.gridWidth * 0.5, 0, camera);
      const tempC = facility.telemetry.temperatureC;
      const tempColor = tempC > 36 ? PALETTE.danger : tempC > 28 ? PALETTE.energy : PALETTE.money;
      this.drawPillLabel(
        ctx,
        bannerPt.x,
        bannerPt.y - (isGarage ? WALL_HEIGHT_GARAGE : WALL_HEIGHT_INDUSTRIAL) * camera.zoom - 18,
        `${tempC.toFixed(1)} °C · PUE ${facility.telemetry.pue.toFixed(2)}`,
        tempColor,
      );
    }

    // 12. Subtle ambient lighting wash across room edges
    this.renderAmbientLighting(ctx, def, camera, isGarage, timeMs);

    ctx.restore();
  }

  private getItemDepth(item: GridItem): number {
    const fp = getRotatedFootprint(item.width, item.height, item.rotation);
    const maxCorner = item.gridX + fp.w - 1 + (item.gridY + fp.h - 1);
    if (item.objectType === 'garage_door') return -1;
    if (item.wallMounted) return maxCorner - 0.45;
    return maxCorner;
  }

  private getItemPickHeight(objectType: GridItem['objectType']): number {
    switch (objectType) {
      case 'rack_24u':
        return 70;
      case 'office_glass':
        return 62;
      case 'electrical_panel':
      case 'split_ac':
      case 'wall_extractor':
        return 66;
      case 'rack_12u':
      case 'chiller_compact':
        return 48;
      case 'founder_desk':
        return 44;
      case 'workbench_rack':
        return 40;
      case 'garage_door':
      default:
        return 20;
    }
  }

  private estimateTechDepth(facility: FacilityInstance, timeMs: number): number {
    const desk = facility.gridItems.find((i) => i.objectType === 'founder_desk');
    const rack = facility.gridItems.find(
      (i) => i.objectType === 'workbench_rack' || i.objectType === 'rack_12u' || i.objectType === 'rack_24u',
    );
    const ax = desk ? desk.gridX + 0.9 : facility.id === 'garage' ? 5.5 : 8.6;
    const ay = desk ? desk.gridY + 1.35 : facility.id === 'garage' ? 2.5 : 2.5;
    const bx = rack ? rack.gridX + 0.9 : facility.id === 'garage' ? 2.0 : 4.5;
    const by = rack ? rack.gridY + 1.35 : facility.id === 'garage' ? 2.6 : 4.2;

    const cycleSec = (timeMs / 1000) % 16;
    let t = 0;
    if (cycleSec < 5) t = 0;
    else if (cycleSec < 8) t = (cycleSec - 5) / 3;
    else if (cycleSec < 13) t = 1;
    else t = 1 - (cycleSec - 13) / 3;

    const px = ax + (bx - ax) * t;
    const py = ay + (by - ay) * t;
    return px + py - 0.6;
  }

  private renderBackdrop(ctx: CanvasRenderingContext2D, isGarage: boolean): void {
    const grad = ctx.createRadialGradient(
      this.width * 0.52,
      this.height * 0.48,
      Math.min(this.width, this.height) * 0.1,
      this.width * 0.52,
      this.height * 0.5,
      Math.max(this.width, this.height) * 0.72,
    );
    if (isGarage) {
      grad.addColorStop(0, '#1B1A26');
      grad.addColorStop(0.55, '#101424');
      grad.addColorStop(1, PALETTE.bg);
    } else {
      grad.addColorStop(0, '#121E36');
      grad.addColorStop(0.6, '#0D1426');
      grad.addColorStop(1, '#070B16');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, this.width, this.height);

    // Faint pixel blueprint dot matrix in background
    ctx.fillStyle = hexToRgba(isGarage ? PALETTE.garageLamp : PALETTE.compute, 0.06);
    const step = 32;
    for (let y = 16; y < this.height; y += step) {
      for (let x = 16; x < this.width; x += step) {
        ctx.fillRect(x, y, 2, 2);
      }
    }
  }

  private renderBackWalls(
    ctx: CanvasRenderingContext2D,
    def: FacilityDefinition,
    facility: FacilityInstance,
    camera: CameraState,
    timeMs: number,
  ): void {
    const isGarage = def.theme === 'garage';
    const wallH = (isGarage ? WALL_HEIGHT_GARAGE : WALL_HEIGHT_INDUSTRIAL) * camera.zoom;
    const thick = Math.max(4, Math.round(8 * camera.zoom));

    const nwTop = tileTopToScreen(0, 0, camera);
    const neTop = tileTopToScreen(def.gridWidth, 0, camera);
    const swTop = tileTopToScreen(0, def.gridHeight, camera);

    // Left-back wall (x = 0, running from (0,0) to (0, gridHeight))
    const leftWall: ScreenPoint[] = [
      { x: swTop.x, y: swTop.y - wallH },
      { x: nwTop.x, y: nwTop.y - wallH },
      nwTop,
      swTop,
    ];
    tracePoly(ctx, leftWall);
    ctx.fillStyle = isGarage ? PALETTE.garageBrickDark : SHADES.indWallDark;
    ctx.fill();
    ctx.strokeStyle = SHADES.outline;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Right-back wall (y = 0, running from (0,0) to (gridWidth, 0))
    const rightWall: ScreenPoint[] = [
      { x: nwTop.x, y: nwTop.y - wallH },
      { x: neTop.x, y: neTop.y - wallH },
      neTop,
      nwTop,
    ];
    tracePoly(ctx, rightWall);
    ctx.fillStyle = isGarage ? PALETTE.garageBrickLight : PALETTE.industrialWall;
    ctx.fill();
    ctx.strokeStyle = SHADES.outline;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Wall thickness cap along top edges
    ctx.fillStyle = isGarage ? '#3A231C' : '#334155';
    tracePoly(ctx, [
      { x: swTop.x - thick, y: swTop.y - wallH - thick * 0.5 },
      { x: nwTop.x, y: nwTop.y - wallH - thick * 0.7 },
      { x: nwTop.x, y: nwTop.y - wallH },
      { x: swTop.x, y: swTop.y - wallH },
    ]);
    ctx.fill();
    ctx.stroke();

    tracePoly(ctx, [
      { x: nwTop.x, y: nwTop.y - wallH - thick * 0.7 },
      { x: neTop.x + thick, y: neTop.y - wallH - thick * 0.5 },
      { x: neTop.x, y: neTop.y - wallH },
      { x: nwTop.x, y: nwTop.y - wallH },
    ]);
    ctx.fill();
    ctx.stroke();

    if (isGarage) {
      // Staggered brick mortar lines on both walls
      ctx.strokeStyle = hexToRgba(SHADES.garageBrickMortar, 0.55);
      ctx.lineWidth = Math.max(0.8, camera.zoom * 0.8);
      const rows = 8;
      for (let r = 1; r < rows; r++) {
        const yOff = (wallH * r) / rows;
        ctx.beginPath();
        ctx.moveTo(swTop.x, swTop.y - yOff);
        ctx.lineTo(nwTop.x, nwTop.y - yOff);
        ctx.lineTo(neTop.x, neTop.y - yOff);
        ctx.stroke();

        // Staggered vertical brick joints
        for (let c = 0; c < def.gridWidth; c++) {
          const frac = (c + (r % 2) * 0.5) / def.gridWidth;
          if (frac <= 0 || frac >= 1) continue;
          const lx = swTop.x + (nwTop.x - swTop.x) * frac;
          const ly = swTop.y + (nwTop.y - swTop.y) * frac - yOff;
          ctx.beginPath();
          ctx.moveTo(lx, ly);
          ctx.lineTo(lx, ly + wallH / rows);
          ctx.stroke();

          const rx = nwTop.x + (neTop.x - nwTop.x) * frac;
          const ry = nwTop.y + (neTop.y - nwTop.y) * frac - yOff;
          ctx.beginPath();
          ctx.moveTo(rx, ry);
          ctx.lineTo(rx, ry + wallH / rows);
          ctx.stroke();
        }
      }

      // Warm dark wainscoting baseboard along lower wall
      const dadoH = 14 * camera.zoom;
      ctx.fillStyle = hexToRgba(SHADES.garageTrim, 0.88);
      tracePoly(ctx, [
        { x: swTop.x, y: swTop.y - dadoH },
        { x: nwTop.x, y: nwTop.y - dadoH },
        nwTop,
        swTop,
      ]);
      ctx.fill();
      tracePoly(ctx, [
        { x: nwTop.x, y: nwTop.y - dadoH },
        { x: neTop.x, y: neTop.y - dadoH },
        neTop,
        nwTop,
      ]);
      ctx.fill();

      // Flat wall-mounted shelving prop painted cleanly on back-right wall
      const shelf = sharedSpriteCache.getPropSprite('shelf_boxes');
      if (shelf) {
        const sAnchor = tileTopToScreen(2.2, 0.05, camera);
        ctx.drawImage(
          shelf.canvas,
          snapPixel(sAnchor.x - shelf.anchorX * camera.zoom * 0.72),
          snapPixel(sAnchor.y - shelf.anchorY * camera.zoom * 0.72 - 14 * camera.zoom),
          snapPixel(shelf.width * camera.zoom * 0.72),
          snapPixel(shelf.height * camera.zoom * 0.72),
        );
      }

      // Subtle coiled Ethernet/power cables hanging on left-back brick wall
      const cA = tileTopToScreen(0, 1.3, camera);
      const cB = tileTopToScreen(0, 2.8, camera);
      ctx.strokeStyle = hexToRgba('#1E293B', 0.85);
      ctx.lineWidth = Math.max(1.2, 2 * camera.zoom);
      ctx.beginPath();
      ctx.moveTo(cA.x, cA.y - wallH * 0.62);
      ctx.quadraticCurveTo(
        (cA.x + cB.x) / 2,
        (cA.y + cB.y) / 2 - wallH * 0.42,
        cB.x,
        cB.y - wallH * 0.58,
      );
      ctx.stroke();

      ctx.strokeStyle = hexToRgba(PALETTE.compute, 0.45);
      ctx.lineWidth = Math.max(1, 1.4 * camera.zoom);
      ctx.beginPath();
      ctx.moveTo(cA.x, cA.y - wallH * 0.58);
      ctx.quadraticCurveTo(
        (cA.x + cB.x) / 2,
        (cA.y + cB.y) / 2 - wallH * 0.36,
        cB.x,
        cB.y - wallH * 0.54,
      );
      ctx.stroke();

      // Hanging fluorescent/amber shop lamps along right-back wall casting warm glow
      const flicker = 0.94 + 0.06 * Math.sin(timeMs * 0.004);
      for (const lx of [2, 5.5]) {
        const p = tileTopToScreen(lx, 0, camera);
        const lampY = p.y - wallH * 0.78;
        ctx.strokeStyle = '#1E293B';
        ctx.lineWidth = Math.max(1, 2 * camera.zoom);
        ctx.beginPath();
        ctx.moveTo(p.x, p.y - wallH);
        ctx.lineTo(p.x, lampY);
        ctx.stroke();

        // Fixture housing & warm tube
        const hw = 18 * camera.zoom;
        const hh = 4 * camera.zoom;
        ctx.fillStyle = '#334155';
        ctx.fillRect(snapPixel(p.x - hw), snapPixel(lampY - hh), snapPixel(hw * 2), snapPixel(hh));
        ctx.fillStyle = hexToRgba(PALETTE.garageLamp, flicker);
        ctx.fillRect(snapPixel(p.x - hw + 2), snapPixel(lampY), snapPixel(hw * 2 - 4), Math.max(2, snapPixel(3 * camera.zoom)));

        // Soft warm radial pool on brick wall
        const glow = ctx.createRadialGradient(p.x, lampY + 8 * camera.zoom, 2, p.x, lampY + 26 * camera.zoom, 64 * camera.zoom);
        glow.addColorStop(0, hexToRgba(PALETTE.garageLamp, 0.22 * flicker));
        glow.addColorStop(1, hexToRgba(PALETTE.garageLamp, 0));
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(p.x, lampY + 26 * camera.zoom, 64 * camera.zoom, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      // Nave B-1 industrial wall panel seams
      ctx.strokeStyle = hexToRgba(SHADES.indWallSeam, 0.85);
      ctx.lineWidth = Math.max(1, camera.zoom);
      for (let i = 1; i < def.gridWidth; i++) {
        const ptR = tileTopToScreen(i, 0, camera);
        ctx.beginPath();
        ctx.moveTo(ptR.x, ptR.y - wallH);
        ctx.lineTo(ptR.x, ptR.y);
        ctx.stroke();
      }
      for (let j = 1; j < def.gridHeight; j++) {
        const ptL = tileTopToScreen(0, j, camera);
        ctx.beginPath();
        ctx.moveTo(ptL.x, ptL.y - wallH);
        ctx.lineTo(ptL.x, ptL.y);
        ctx.stroke();
      }

      // Overhead yellow power cable tray along both back walls
      const trayY = wallH * 0.84;
      ctx.strokeStyle = PALETTE.powerTray;
      ctx.lineWidth = Math.max(2.5, 5 * camera.zoom);
      ctx.beginPath();
      ctx.moveTo(swTop.x, swTop.y - trayY);
      ctx.lineTo(nwTop.x, nwTop.y - trayY);
      ctx.lineTo(neTop.x, neTop.y - trayY);
      ctx.stroke();

      // Hot (red) & Cold (blue) chiller pipes along back walls
      const hotY = wallH * 0.72;
      ctx.strokeStyle = PALETTE.pipeHot;
      ctx.lineWidth = Math.max(2, 3.5 * camera.zoom);
      ctx.beginPath();
      ctx.moveTo(swTop.x, swTop.y - hotY);
      ctx.lineTo(nwTop.x, nwTop.y - hotY);
      ctx.lineTo(neTop.x, neTop.y - hotY);
      ctx.stroke();

      const coldY = wallH * 0.63;
      ctx.strokeStyle = PALETTE.pipeCold;
      ctx.lineWidth = Math.max(2, 3.5 * camera.zoom);
      ctx.beginPath();
      ctx.moveTo(swTop.x, swTop.y - coldY);
      ctx.lineTo(nwTop.x, nwTop.y - coldY);
      ctx.lineTo(neTop.x, neTop.y - coldY);
      ctx.stroke();

      // Cool LED strip fixtures along right-back wall
      for (const lx of [2, 5.5, 9]) {
        const p = tileTopToScreen(lx, 0, camera);
        const ly = p.y - wallH * 0.92;
        ctx.fillStyle = '#E0F2FE';
        ctx.fillRect(snapPixel(p.x - 16 * camera.zoom), snapPixel(ly), snapPixel(32 * camera.zoom), Math.max(2, snapPixel(2.5 * camera.zoom)));
      }

      // Metallic baseboard
      const dadoH = 8 * camera.zoom;
      ctx.fillStyle = '#182234';
      tracePoly(ctx, [
        { x: swTop.x, y: swTop.y - dadoH },
        { x: nwTop.x, y: nwTop.y - dadoH },
        nwTop,
        swTop,
      ]);
      ctx.fill();
      tracePoly(ctx, [
        { x: nwTop.x, y: nwTop.y - dadoH },
        { x: neTop.x, y: neTop.y - dadoH },
        neTop,
        nwTop,
      ]);
      ctx.fill();

      // Subtle glowing power overload pulse along yellow tray
      if (facility.telemetry.powerOverloaded) {
        const pulse = 0.4 + 0.5 * Math.sin(timeMs * 0.01);
        ctx.strokeStyle = hexToRgba(PALETTE.danger, pulse);
        ctx.lineWidth = Math.max(3, 7 * camera.zoom);
        ctx.beginPath();
        ctx.moveTo(swTop.x, swTop.y - trayY);
        ctx.lineTo(nwTop.x, nwTop.y - trayY);
        ctx.lineTo(neTop.x, neTop.y - trayY);
        ctx.stroke();
      }
    }
  }

  private renderFloor(
    ctx: CanvasRenderingContext2D,
    def: FacilityDefinition,
    facility: FacilityInstance,
    camera: CameraState,
    buildMode: boolean,
  ): void {
    const isGarage = def.theme === 'garage';
    const occupied = new Set<string>();
    for (const item of facility.gridItems) {
      if (item.wallMounted) continue;
      const fp = getRotatedFootprint(item.width, item.height, item.rotation);
      for (let dx = 0; dx < fp.w; dx++) {
        for (let dy = 0; dy < fp.h; dy++) {
          occupied.add(`${item.gridX + dx},${item.gridY + dy}`);
        }
      }
    }
    const blocked = new Set<string>(def.blockedTiles.map((b) => `${b.x},${b.y}`));

    for (let y = 0; y < def.gridHeight; y++) {
      for (let x = 0; x < def.gridWidth; x++) {
        let key: FloorTileKey;
        if (isGarage) {
          if ((x === 2 && y === 4) || (x === 5 && y === 5)) {
            key = 'garage_crack';
          } else {
            key = (x + y) % 2 === 0 ? 'garage_a' : 'garage_b';
          }
        } else {
          // Cold-aisle perforated vent strips across industrial datacenter floor
          const isVentRow = (y === 4 || y === 7) && x >= 1 && x <= 9;
          key = isVentRow ? 'ind_vent' : (x + y) % 2 === 0 ? 'ind_a' : 'ind_b';
        }

        const topPt = tileTopToScreen(x, y, camera);
        const sprite = sharedSpriteCache.getFloorTile(key);
        if (sprite) {
          ctx.drawImage(
            sprite.canvas,
            snapPixel(topPt.x - sprite.anchorX * camera.zoom),
            snapPixel(topPt.y - sprite.anchorY * camera.zoom),
            snapPixel(sprite.width * camera.zoom),
            snapPixel(sprite.height * camera.zoom),
          );
        }

        if (buildMode) {
          const coordKey = `${x},${y}`;
          const isInvalid = occupied.has(coordKey) || blocked.has(coordKey);
          drawFootprintDiamond(
            ctx,
            x,
            y,
            1,
            1,
            camera,
            isInvalid ? hexToRgba(PALETTE.danger, 0.16) : hexToRgba(PALETTE.money, 0.1),
            isInvalid ? hexToRgba(PALETTE.danger, 0.45) : hexToRgba(PALETTE.money, 0.35),
            1,
          );
        }
      }
    }

    // Safety floor markings
    if (isGarage) {
      // Subtle yellow loading-bay border near garage door (3,7)-(4,7)
      drawFootprintDiamond(
        ctx,
        3,
        6,
        2,
        1,
        camera,
        hexToRgba(SHADES.hazardYellow, 0.05),
        hexToRgba(SHADES.hazardYellow, 0.45),
        Math.max(1, 1.5 * camera.zoom),
      );
      // Warm woven accent rug under founder coding desk (decorative floor decal)
      const desk = facility.gridItems.find((i) => i.objectType === 'founder_desk');
      if (desk) {
        drawFootprintDiamond(
          ctx,
          desk.gridX + 0.08,
          desk.gridY + 0.08,
          desk.width - 0.16,
          desk.height + 0.45,
          camera,
          hexToRgba(SHADES.garageRug, 0.52),
          hexToRgba(SHADES.garageRugAccent, 0.72),
          Math.max(1, 1.5 * camera.zoom),
        );
      }
    } else {
      // Industrial yellow safety aisle perimeter & entrance lane
      drawFootprintDiamond(
        ctx,
        0.15,
        0.15,
        def.gridWidth - 0.3,
        def.gridHeight - 0.3,
        camera,
        'rgba(0,0,0,0)',
        hexToRgba(SHADES.hazardYellow, 0.28),
        Math.max(1, 1.6 * camera.zoom),
      );
      drawFootprintDiamond(
        ctx,
        5,
        10,
        2,
        2,
        camera,
        hexToRgba(PALETTE.compute, 0.08),
        hexToRgba(SHADES.hazardYellow, 0.5),
        Math.max(1, 1.5 * camera.zoom),
      );
    }

    // Soft wall-floor ambient occlusion along back walls
    const nw = tileTopToScreen(0, 0, camera);
    const ne = tileTopToScreen(def.gridWidth, 0, camera);
    const sw = tileTopToScreen(0, def.gridHeight, camera);
    ctx.strokeStyle = hexToRgba('#000000', 0.35);
    ctx.lineWidth = Math.max(2, 6 * camera.zoom);
    ctx.beginPath();
    ctx.moveTo(sw.x, sw.y);
    ctx.lineTo(nw.x, nw.y);
    ctx.lineTo(ne.x, ne.y);
    ctx.stroke();
  }

  private renderGarageApron(ctx: CanvasRenderingContext2D, camera: CameraState): void {
    // Small asphalt driveway apron directly in front of the garage door (3,7)-(4,7)
    drawFootprintDiamond(
      ctx,
      3,
      8,
      2,
      1.15,
      camera,
      '#2B2D36',
      '#1A1C23',
      1,
    );
    // Faint warm indoor light spilling out onto driveway
    const doorMid = tileTopToScreen(4, 8.15, camera);
    const grad = ctx.createRadialGradient(
      doorMid.x,
      doorMid.y,
      2,
      doorMid.x,
      doorMid.y + 12 * camera.zoom,
      58 * camera.zoom,
    );
    grad.addColorStop(0, hexToRgba(PALETTE.garageLamp, 0.16));
    grad.addColorStop(1, hexToRgba(PALETTE.garageLamp, 0));
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(doorMid.x, doorMid.y + 12 * camera.zoom, 58 * camera.zoom, 0, Math.PI * 2);
    ctx.fill();
  }

  private renderThermalFloorOverlay(
    ctx: CanvasRenderingContext2D,
    def: FacilityDefinition,
    facility: FacilityInstance,
    state: GameState,
    camera: CameraState,
    timeMs: number,
  ): void {
    const temp = facility.telemetry.temperatureC;
    const tNorm = Math.max(0, Math.min(1, (temp - 20) / 22));
    const roomTint =
      tNorm < 0.4
        ? mixHex(PALETTE.money, PALETTE.energy, tNorm / 0.4)
        : mixHex(PALETTE.energy, PALETTE.danger, (tNorm - 0.4) / 0.6);

    // Subtle uniform room thermal wash
    drawFootprintDiamond(
      ctx,
      0,
      0,
      def.gridWidth,
      def.gridHeight,
      camera,
      hexToRgba(roomTint, 0.16 + 0.08 * tNorm),
    );

    const pulse = 0.85 + 0.15 * Math.sin(timeMs * 0.004);
    for (const item of facility.gridItems) {
      const fp = getRotatedFootprint(item.width, item.height, item.rotation);
      const center = tileToScreen(item.gridX + fp.w * 0.5 - 0.5, item.gridY + fp.h * 0.5 - 0.5, camera);
      const isRack =
        item.objectType === 'workbench_rack' ||
        item.objectType === 'rack_12u' ||
        item.objectType === 'rack_24u';
      const isCooling =
        item.objectType === 'wall_extractor' ||
        item.objectType === 'split_ac' ||
        item.objectType === 'chiller_compact';

      if (isRack) {
        const serverCount = item.rackId
          ? state.servers.filter((s) => s.rackId === item.rackId && s.status !== 'faulted').length
          : 0;
        const radius = (42 + serverCount * 14) * camera.zoom;
        const g = ctx.createRadialGradient(center.x, center.y, 4, center.x, center.y, radius);
        const heatColor = serverCount === 0 ? PALETTE.money : temp > 32 ? PALETTE.danger : PALETTE.energy;
        g.addColorStop(0, hexToRgba(heatColor, 0.42 * pulse));
        g.addColorStop(1, hexToRgba(heatColor, 0));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(center.x, center.y, radius, 0, Math.PI * 2);
        ctx.fill();
      } else if (isCooling) {
        const radius = 92 * camera.zoom;
        const g = ctx.createRadialGradient(center.x, center.y, 4, center.x, center.y, radius);
        g.addColorStop(0, hexToRgba(PALETTE.pipeCold, 0.4));
        g.addColorStop(1, hexToRgba(PALETTE.pipeCold, 0));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(center.x, center.y, radius, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  private renderPowerCablesOverlay(
    ctx: CanvasRenderingContext2D,
    facility: FacilityInstance,
    _state: GameState,
    camera: CameraState,
    timeMs: number,
  ): void {
    const panel = facility.gridItems.find((i) => i.objectType === 'electrical_panel');
    if (!panel) return;
    const start = tileToScreen(panel.gridX, panel.gridY, camera);
    const dashOffset = -(timeMs * 0.03) % 16;

    ctx.save();
    ctx.setLineDash([6 * camera.zoom, 6 * camera.zoom]);
    ctx.lineDashOffset = dashOffset * camera.zoom;
    ctx.lineWidth = Math.max(2, 2.5 * camera.zoom);

    for (const item of facility.gridItems) {
      const isPowered =
        item.objectType === 'workbench_rack' ||
        item.objectType === 'rack_12u' ||
        item.objectType === 'rack_24u' ||
        item.objectType === 'wall_extractor' ||
        item.objectType === 'split_ac' ||
        item.objectType === 'chiller_compact';
      if (!isPowered) continue;

      const fp = getRotatedFootprint(item.width, item.height, item.rotation);
      const end = tileToScreen(item.gridX + fp.w * 0.5 - 0.5, item.gridY + fp.h * 0.5 - 0.5, camera);
      const isCooling =
        item.objectType === 'wall_extractor' ||
        item.objectType === 'split_ac' ||
        item.objectType === 'chiller_compact';

      ctx.strokeStyle = facility.telemetry.powerOverloaded
        ? PALETTE.danger
        : isCooling
          ? PALETTE.pipeCold
          : PALETTE.powerTray;

      // Orthogonal Manhattan cable run along isometric floor axes
      const elbow = tileToScreen(item.gridX + fp.w * 0.5 - 0.5, panel.gridY, camera);
      ctx.beginPath();
      ctx.moveTo(start.x, start.y);
      ctx.lineTo(elbow.x, elbow.y);
      ctx.lineTo(end.x, end.y);
      ctx.stroke();
    }
    ctx.restore();
  }

  private renderBuildPreview(
    ctx: CanvasRenderingContext2D,
    preview: BuildPreviewState,
    camera: CameraState,
    timeMs: number,
  ): void {
    const def = getPlaceableById(preview.objectType);
    if (!def) return;
    const fp = getRotatedFootprint(def.width, def.height, preview.rotation);
    const pulse = 0.25 + 0.1 * Math.sin(timeMs * 0.008);
    const color = preview.valid ? PALETTE.money : PALETTE.danger;

    drawFootprintDiamond(
      ctx,
      preview.gridX,
      preview.gridY,
      fp.w,
      fp.h,
      camera,
      hexToRgba(color, pulse),
      color,
      Math.max(2, 2.2 * camera.zoom),
    );

    const sprite = sharedSpriteCache.getObjectSprite(preview.objectType, preview.rotation);
    if (sprite) {
      const anchor = tileTopToScreen(preview.gridX, preview.gridY, camera);
      ctx.save();
      ctx.globalAlpha = preview.valid ? 0.72 : 0.45;
      ctx.drawImage(
        sprite.canvas,
        snapPixel(anchor.x - sprite.anchorX * camera.zoom),
        snapPixel(anchor.y - sprite.anchorY * camera.zoom),
        snapPixel(sprite.width * camera.zoom),
        snapPixel(sprite.height * camera.zoom),
      );
      ctx.restore();
    }

    if (!preview.valid) {
      const c = tileToScreen(preview.gridX + fp.w * 0.5 - 0.5, preview.gridY + fp.h * 0.5 - 0.5, camera);
      const r = 8 * camera.zoom;
      ctx.strokeStyle = PALETTE.danger;
      ctx.lineWidth = Math.max(2, 2.5 * camera.zoom);
      ctx.beginPath();
      ctx.moveTo(c.x - r, c.y - r * 0.6);
      ctx.lineTo(c.x + r, c.y + r * 0.6);
      ctx.moveTo(c.x + r, c.y - r * 0.6);
      ctx.lineTo(c.x - r, c.y + r * 0.6);
      ctx.stroke();
    }
  }

  private renderAmbientLighting(
    ctx: CanvasRenderingContext2D,
    def: FacilityDefinition,
    camera: CameraState,
    isGarage: boolean,
    timeMs: number,
  ): void {
    const center = tileTopToScreen(def.gridWidth * 0.5, def.gridHeight * 0.5, camera);
    const radius = Math.max(def.gridWidth, def.gridHeight) * HALF_TILE_W * camera.zoom * 1.1;
    const breath = 0.94 + 0.06 * Math.sin(timeMs * 0.0012);
    const g = ctx.createRadialGradient(center.x, center.y - HALF_TILE_H * camera.zoom, 10, center.x, center.y, radius);
    if (isGarage) {
      g.addColorStop(0, hexToRgba(PALETTE.garageLamp, 0.06 * breath));
      g.addColorStop(1, 'rgba(0,0,0,0)');
    } else {
      g.addColorStop(0, hexToRgba(PALETTE.compute, 0.05 * breath));
      g.addColorStop(1, 'rgba(0,0,0,0)');
    }
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, this.width, this.height);

    // Subtle facility perimeter crisp edge indicator
    const ne = tileTopToScreen(def.gridWidth, 0, camera);
    const se = tileTopToScreen(def.gridWidth, def.gridHeight, camera);
    const sw = tileTopToScreen(0, def.gridHeight, camera);
    ctx.strokeStyle = hexToRgba(isGarage ? '#3A3740' : '#334155', 0.6);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(sw.x, sw.y);
    ctx.lineTo(se.x, se.y);
    ctx.lineTo(ne.x, ne.y);
    ctx.stroke();

    // Small pixel corner tick at front-bottom vertex
    ctx.fillStyle = isGarage ? PALETTE.garageLamp : PALETTE.compute;
    ctx.fillRect(se.x - 2, se.y - 1, 4, 2);

    // Suppress unused TILE_H warning while keeping geometry consistent
    void TILE_H;
  }

  private drawPillLabel(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    text: string,
    accent: string,
  ): void {
    ctx.save();
    ctx.font = 'bold 11px ui-monospace, SFMono-Regular, Menlo, monospace';
    const metrics = ctx.measureText(text);
    const padX = 7;
    const h = 19;
    const w = Math.ceil(metrics.width) + padX * 2;
    const rx = snapPixel(x - w / 2);
    const ry = snapPixel(y - h / 2);

    ctx.fillStyle = hexToRgba(PALETTE.bg, 0.9);
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(rx, ry, w, h, 4);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = accent;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, snapPixel(x), snapPixel(y + 0.5));
    ctx.restore();
  }
}
