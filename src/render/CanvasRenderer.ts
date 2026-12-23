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
  getFacilityCharacters,
  isItemInFrontOfPoint,
  renderCharacter,
} from './characters';
import {
  renderEventEffects,
  renderHvacAnimations,
  renderPlaceableAnimations,
  renderRackServersAndLeds,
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
const WALL_HEIGHT_CORPORATE = 102;
const WALL_HEIGHT_COLOCATION = 108;
const WALL_HEIGHT_HYPERSCALE = 114;

function wallHeightForTheme(theme: FacilityDefinition['theme']): number {
  switch (theme) {
    case 'garage':
      return WALL_HEIGHT_GARAGE;
    case 'corporate':
      return WALL_HEIGHT_CORPORATE;
    case 'colocation':
      return WALL_HEIGHT_COLOCATION;
    case 'hyperscale':
      return WALL_HEIGHT_HYPERSCALE;
    default:
      return WALL_HEIGHT_INDUSTRIAL;
  }
}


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
      movingItemId = null,
    } = options;

    const facility = state.facilities[state.activeFacilityId];
    const def = getFacilityDefById(state.activeFacilityId);
    const theme = def.theme;
    const isGarage = theme === 'garage';
    const isCorp = theme === 'corporate';
    const wallHeight = wallHeightForTheme(theme);
    const powerMode = Boolean(showPowerOverlay) || (overlayMode as string) === 'power';
    const thermalMode = overlayMode === 'thermal';
    const buildMode = overlayMode === 'build';

    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.imageSmoothingEnabled = false;

    // 1. Backdrop vignette & subtle blueprint dot grid
    this.renderBackdrop(ctx, theme);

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
      facility.telemetry.powerOutageActive ||
      state.servers.some((s) => s.facilityId === facility.id && s.status !== 'ok');

    // 9. Depth-sorted objects + animated characters from state.employees
    const sortedItems = [...facility.gridItems].sort(
      (a, b) => this.getItemDepth(a) - this.getItemDepth(b),
    );
    const characters = getFacilityCharacters(
      facility,
      hasAnyFacilityAlert,
      timeMs,
      state.employees,
    ).sort((a, b) => a.posX + a.posY - (b.posX + b.posY));
    const charInsertAt = characters.map((char) => {
      const idx = sortedItems.findIndex((item) => isItemInFrontOfPoint(item, char.posX, char.posY));
      return idx === -1 ? sortedItems.length : idx;
    });

    const powerBadges: Array<{ x: number; y: number; text: string; color: string }> = [];

    for (let idx = 0; idx < sortedItems.length; idx++) {
      for (let c = 0; c < characters.length; c++) {
        if (charInsertAt[c] === idx) {
          renderCharacter(ctx, characters[c], camera, timeMs);
        }
      }

      const item = sortedItems[idx];

      const isMoving = movingItemId === item.id;
      const isSelected = selectedItemId === item.id;
      const fp = getRotatedFootprint(item.width, item.height, item.rotation);

      // Selected / moving item glow underneath
      if (isMoving) {
        ctx.save();
        ctx.setLineDash([5 * camera.zoom, 4 * camera.zoom]);
        drawFootprintDiamond(
          ctx,
          item.gridX,
          item.gridY,
          fp.w,
          fp.h,
          camera,
          hexToRgba(PALETTE.energy, 0.14),
          PALETTE.energy,
          Math.max(2, 2.2 * camera.zoom),
        );
        ctx.restore();
      } else if (isSelected) {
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
          hexToRgba('#000000', isMoving ? 0.1 : 0.28),
        );
      }

      const anchor = tileTopToScreen(item.gridX, item.gridY, camera);
      const sprite = sharedSpriteCache.getObjectSprite(
        item.objectType,
        item.rotation,
        item.width,
        item.height,
        isCorp,
      );
      if (sprite) {
        const dx = snapPixel(anchor.x - sprite.anchorX * camera.zoom);
        const dy = snapPixel(anchor.y - sprite.anchorY * camera.zoom);
        const dw = snapPixel(sprite.width * camera.zoom);
        const dh = snapPixel(sprite.height * camera.zoom);
        if (isMoving) {
          ctx.save();
          ctx.globalAlpha = 0.3;
          ctx.drawImage(sprite.canvas, dx, dy, dw, dh);
          ctx.restore();
        } else {
          ctx.drawImage(sprite.canvas, dx, dy, dw, dh);
        }
      }

      // Dynamic mounted servers & LEDs for racks/workbenches
      const rack = item.rackId ? rackById.get(item.rackId) : undefined;
      const rackServers = rack ? (serversByRack.get(rack.id) ?? []) : [];
      const ledItem =
        item.objectType === 'rack_48u_hd' ? { ...item, objectType: 'rack_42u' as const } : item;
      const { hasHotWarning, hasFault } = renderRackServersAndLeds(
        ctx,
        ledItem,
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

      // Live LEDs, gauges & coolant flow on UPS / Liquid Cooling Unit
      if (
        item.objectType === 'ups_basic' ||
        item.objectType === 'ups_industrial' ||
        item.objectType === 'liquid_cooling_unit' ||
        item.objectType === 'cdu_cooling_unit' ||
        item.objectType === 'ups_megawatt_bank'
      ) {
        renderPlaceableAnimations(
          ctx,
          item,
          anchor.x,
          anchor.y,
          camera.zoom,
          timeMs,
          facility,
        );
      }

      // Subtle heat shimmer particles and warning badges
      const roomTemp = facility.telemetry.temperatureC;
      if (rack && rackServers.length > 0) {
        const heightOffset =
          item.objectType === 'rack_48u_hd'
            ? 100
            : item.objectType === 'rack_42u'
              ? 92
              : item.objectType === 'rack_24u'
                ? 70
                : item.objectType === 'rack_12u'
                  ? 48
                  : item.objectType === 'floor_stand'
                    ? 28
                    : 42;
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
            y: labelPt.y - (item.objectType === 'rack_48u_hd' ? 84 : item.objectType === 'rack_42u' ? 76 : 54) * camera.zoom,
            text: watts >= 1000 ? `${(watts / 1000).toFixed(1)} kW` : `${Math.round(watts)} W`,
            color: facility.telemetry.powerOverloaded ? PALETTE.danger : PALETTE.energy,
          });
        } else if (
          item.objectType === 'wall_extractor' ||
          item.objectType === 'split_ac' ||
          item.objectType === 'chiller_compact' ||
          item.objectType === 'liquid_cooling_unit' ||
          item.objectType === 'cdu_cooling_unit'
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
        } else if (
          item.objectType === 'ups_basic' ||
          item.objectType === 'ups_industrial' ||
          item.objectType === 'ups_megawatt_bank'
        ) {
          const pDef = getPlaceableById(item.objectType);
          const labelPt = tileToScreen(item.gridX + fp.w * 0.5 - 0.5, item.gridY + fp.h * 0.5 - 0.5, camera);
          powerBadges.push({
            x: labelPt.x,
            y: labelPt.y - 54 * camera.zoom,
            text: `UPS ${pDef?.upsCapacityKw ?? 0} kW`,
            color: SHADES.upsCyan,
          });
        }
      }
    }

    for (let c = 0; c < characters.length; c++) {
      if (charInsertAt[c] === sortedItems.length) {
        renderCharacter(ctx, characters[c], camera, timeMs);
      }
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
        bannerPt.y - wallHeight * camera.zoom - 18,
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
        bannerPt.y - wallHeight * camera.zoom - 18,
        `${tempC.toFixed(1)} °C · PUE ${facility.telemetry.pue.toFixed(2)}`,
        tempColor,
      );
    }

    // 12. Subtle ambient lighting wash across room edges
    this.renderAmbientLighting(ctx, def, camera, theme, timeMs);

    // 13. Subtle dynamic event visual effects (power outage / heatwave / cyber attack)
    renderEventEffects(
      ctx,
      state.events?.activeEvents,
      facility,
      this.width,
      this.height,
      camera,
      timeMs,
    );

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
      case 'rack_48u_hd':
        return 100;
      case 'rack_42u':
        return 92;
      case 'rack_24u':
        return 70;
      case 'office_glass':
        return 64;
      case 'cdu_cooling_unit':
        return 72;
      case 'liquid_cooling_unit':
        return 64;
      case 'ups_megawatt_bank':
        return 66;
      case 'electrical_panel':
      case 'split_ac':
      case 'wall_extractor':
        return 66;
      case 'ups_industrial':
        return 58;
      case 'rack_12u':
      case 'chiller_compact':
        return 48;
      case 'founder_desk':
        return 44;
      case 'workbench_rack':
        return 40;
      case 'ups_basic':
        return 38;
      case 'cardboard_boxes':
        return 32;
      case 'sofa_rug':
        return 28;
      case 'floor_stand':
        return 26;
      case 'garage_door':
      default:
        return 24;
    }
  }

  private renderBackdrop(
    ctx: CanvasRenderingContext2D,
    theme: FacilityDefinition['theme'],
  ): void {
    const grad = ctx.createRadialGradient(
      this.width * 0.52,
      this.height * 0.48,
      Math.min(this.width, this.height) * 0.1,
      this.width * 0.52,
      this.height * 0.5,
      Math.max(this.width, this.height) * 0.72,
    );
    if (theme === 'garage') {
      grad.addColorStop(0, '#1B1A26');
      grad.addColorStop(0.55, '#101424');
      grad.addColorStop(1, PALETTE.bg);
    } else if (theme === 'corporate') {
      grad.addColorStop(0, '#15233B');
      grad.addColorStop(0.58, '#0C1526');
      grad.addColorStop(1, '#060B15');
    } else if (theme === 'colocation') {
      grad.addColorStop(0, '#12243C');
      grad.addColorStop(0.58, '#0B1628');
      grad.addColorStop(1, '#060B14');
    } else if (theme === 'hyperscale') {
      grad.addColorStop(0, '#1A2A3C');
      grad.addColorStop(0.58, '#101C2A');
      grad.addColorStop(1, '#0A121C');
    } else {
      grad.addColorStop(0, '#121E36');
      grad.addColorStop(0.6, '#0D1426');
      grad.addColorStop(1, '#070B16');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, this.width, this.height);

    // Faint pixel blueprint dot matrix in background
    const dotColor =
      theme === 'garage'
        ? PALETTE.garageLamp
        : theme === 'corporate'
          ? SHADES.corpAccent
          : theme === 'colocation'
            ? SHADES.coloAccent
            : theme === 'hyperscale'
              ? SHADES.hyperAccent
              : PALETTE.compute;
    ctx.fillStyle = hexToRgba(dotColor, theme === 'corporate' || theme === 'hyperscale' ? 0.05 : 0.06);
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
    const isCorp = def.theme === 'corporate';
    const isColo = def.theme === 'colocation';
    const isHyper = def.theme === 'hyperscale';
    const wallH = wallHeightForTheme(def.theme) * camera.zoom;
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
    ctx.fillStyle = isGarage
      ? PALETTE.garageBrickDark
      : isCorp
        ? SHADES.corpWallDark
        : isColo
          ? SHADES.coloWallDark
          : isHyper
            ? SHADES.hyperWallDark
            : SHADES.indWallDark;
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
    ctx.fillStyle = isGarage
      ? PALETTE.garageBrickLight
      : isCorp
        ? SHADES.corpWallLight
        : isColo
          ? SHADES.coloWallLight
          : isHyper
            ? SHADES.hyperWallLight
            : PALETTE.industrialWall;
    ctx.fill();
    ctx.strokeStyle = SHADES.outline;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Wall thickness cap along top edges
    ctx.fillStyle = isGarage
      ? '#3A231C'
      : isCorp
        ? '#475569'
        : isColo
          ? SHADES.coloTrim
          : isHyper
            ? '#B7C9DA'
            : '#334155';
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

      // Subtle warm brick accent patches for hand-crafted lived-in look
      ctx.fillStyle = hexToRgba(SHADES.garageBrickHighlight, 0.22);
      for (const [bx, rIdx] of [
        [0.14, 2],
        [0.42, 4],
        [0.66, 3],
        [0.84, 5],
      ]) {
        const px = nwTop.x + (neTop.x - nwTop.x) * bx;
        const py = nwTop.y + (neTop.y - nwTop.y) * bx - (wallH * rIdx) / rows;
        ctx.fillRect(snapPixel(px), snapPixel(py), snapPixel(14 * camera.zoom), snapPixel(6 * camera.zoom));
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

      // Wall-mounted whiteboard with neural network sketch above founder area
      const whiteboard = sharedSpriteCache.getPropSprite('wall_whiteboard');
      if (whiteboard) {
        const wbAnchor = tileTopToScreen(4.1, 0.04, camera);
        ctx.drawImage(
          whiteboard.canvas,
          snapPixel(wbAnchor.x - whiteboard.anchorX * camera.zoom * 0.88),
          snapPixel(wbAnchor.y - whiteboard.anchorY * camera.zoom * 0.88 - 44 * camera.zoom),
          snapPixel(whiteboard.width * camera.zoom * 0.88),
          snapPixel(whiteboard.height * camera.zoom * 0.88),
        );
      }

      // Retro neural-network poster taped on left-back brick wall
      const poster = sharedSpriteCache.getPropSprite('wall_poster');
      if (poster) {
        const pAnchor = tileTopToScreen(0.04, 5.2, camera);
        ctx.drawImage(
          poster.canvas,
          snapPixel(pAnchor.x - poster.anchorX * camera.zoom * 0.85),
          snapPixel(pAnchor.y - poster.anchorY * camera.zoom * 0.85 - 48 * camera.zoom),
          snapPixel(poster.width * camera.zoom * 0.85),
          snapPixel(poster.height * camera.zoom * 0.85),
        );
      }

      // Galvanized metal electrical conduits & junction box running along back walls
      const condY = wallH * 0.82;
      ctx.strokeStyle = '#64748B';
      ctx.lineWidth = Math.max(1.8, 3 * camera.zoom);
      ctx.beginPath();
      ctx.moveTo(swTop.x, swTop.y - condY);
      ctx.lineTo(nwTop.x, nwTop.y - condY);
      ctx.lineTo(neTop.x, neTop.y - condY);
      ctx.stroke();

      // Tiny conduit mounting brackets & junction box near corner
      const jBox = tileTopToScreen(0.04, 0.45, camera);
      ctx.fillStyle = '#475569';
      ctx.fillRect(snapPixel(jBox.x - 4 * camera.zoom), snapPixel(jBox.y - condY - 4 * camera.zoom), snapPixel(8 * camera.zoom), snapPixel(8 * camera.zoom));
      ctx.strokeStyle = '#1E293B';
      ctx.lineWidth = 1;
      ctx.strokeRect(snapPixel(jBox.x - 4 * camera.zoom), snapPixel(jBox.y - condY - 4 * camera.zoom), snapPixel(8 * camera.zoom), snapPixel(8 * camera.zoom));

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

      ctx.strokeStyle = hexToRgba(PALETTE.compute, 0.5);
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

      // Secondary amber power cable drape near founder corner
      const dA = tileTopToScreen(4.8, 0, camera);
      const dB = tileTopToScreen(6.6, 0, camera);
      ctx.strokeStyle = hexToRgba('#F59E0B', 0.48);
      ctx.lineWidth = Math.max(1, 1.5 * camera.zoom);
      ctx.beginPath();
      ctx.moveTo(dA.x, dA.y - wallH * 0.81);
      ctx.quadraticCurveTo(
        (dA.x + dB.x) / 2,
        (dA.y + dB.y) / 2 - wallH * 0.64,
        dB.x,
        dB.y - wallH * 0.81,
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
    } else if (isColo) {
      ctx.strokeStyle = hexToRgba(SHADES.coloWallSeam, 0.85);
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

      const ribBot = wallH * 0.54;
      const ribTop = wallH * 0.6;
      ctx.fillStyle = hexToRgba(SHADES.coloLed, 0.28);
      tracePoly(ctx, [
        { x: swTop.x, y: swTop.y - ribTop },
        { x: nwTop.x, y: nwTop.y - ribTop },
        { x: nwTop.x, y: nwTop.y - ribBot },
        { x: swTop.x, y: swTop.y - ribBot },
      ]);
      ctx.fill();
      tracePoly(ctx, [
        { x: nwTop.x, y: nwTop.y - ribTop },
        { x: neTop.x, y: neTop.y - ribTop },
        { x: neTop.x, y: neTop.y - ribBot },
        { x: nwTop.x, y: nwTop.y - ribBot },
      ]);
      ctx.fill();

      const trayY = wallH * 0.86;
      ctx.strokeStyle = '#64748B';
      ctx.lineWidth = Math.max(2, 4 * camera.zoom);
      ctx.beginPath();
      ctx.moveTo(swTop.x, swTop.y - trayY);
      ctx.lineTo(nwTop.x, nwTop.y - trayY);
      ctx.lineTo(neTop.x, neTop.y - trayY);
      ctx.stroke();

      const coldY = wallH * 0.76;
      ctx.strokeStyle = SHADES.coloAccent;
      ctx.lineWidth = Math.max(1.8, 3 * camera.zoom);
      ctx.beginPath();
      ctx.moveTo(swTop.x, swTop.y - coldY);
      ctx.lineTo(nwTop.x, nwTop.y - coldY);
      ctx.lineTo(neTop.x, neTop.y - coldY);
      ctx.stroke();

      const signPt = tileTopToScreen(def.gridWidth * 0.42, 0.02, camera);
      const signY = signPt.y - wallH * 0.7;
      ctx.save();
      ctx.font = `bold ${Math.max(8, Math.round(10 * camera.zoom))}px ui-monospace, SFMono-Regular, Menlo, monospace`;
      ctx.fillStyle = hexToRgba('#0B1628', 0.88);
      ctx.strokeStyle = hexToRgba(SHADES.coloAccent, 0.7);
      ctx.lineWidth = 1;
      const label = 'METRO DC · COLO';
      const sw = ctx.measureText(label).width + 10 * camera.zoom;
      const sh = 16 * camera.zoom;
      ctx.beginPath();
      ctx.roundRect(snapPixel(signPt.x - sw / 2), snapPixel(signY - sh / 2), snapPixel(sw), snapPixel(sh), 3);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = SHADES.coloLed;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, snapPixel(signPt.x), snapPixel(signY + 0.5));
      ctx.restore();

      for (const lx of [2.5, 6.5, 10.5, 14]) {
        const p = tileTopToScreen(lx, 0, camera);
        const ly = p.y - wallH * 0.93;
        ctx.fillStyle = '#E0F2FE';
        ctx.fillRect(
          snapPixel(p.x - 22 * camera.zoom),
          snapPixel(ly),
          snapPixel(44 * camera.zoom),
          Math.max(2, snapPixel(2.8 * camera.zoom)),
        );
        const wash = ctx.createRadialGradient(p.x, ly + 8 * camera.zoom, 2, p.x, ly + 28 * camera.zoom, 64 * camera.zoom);
        wash.addColorStop(0, hexToRgba(SHADES.coloLed, 0.16));
        wash.addColorStop(1, hexToRgba(SHADES.coloLed, 0));
        ctx.fillStyle = wash;
        ctx.beginPath();
        ctx.arc(p.x, ly + 28 * camera.zoom, 64 * camera.zoom, 0, Math.PI * 2);
        ctx.fill();
      }

      const dadoH = 10 * camera.zoom;
      ctx.fillStyle = '#12243C';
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

      if (facility.telemetry.powerOverloaded) {
        const pulse = 0.4 + 0.5 * Math.sin(timeMs * 0.01);
        ctx.strokeStyle = hexToRgba(PALETTE.danger, pulse);
        ctx.lineWidth = Math.max(3, 6 * camera.zoom);
        ctx.beginPath();
        ctx.moveTo(swTop.x, swTop.y - trayY);
        ctx.lineTo(nwTop.x, nwTop.y - trayY);
        ctx.lineTo(neTop.x, neTop.y - trayY);
        ctx.stroke();
      }
    } else if (isHyper) {
      ctx.strokeStyle = hexToRgba(SHADES.hyperWallSeam, 0.7);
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

      const ribBot = wallH * 0.52;
      const ribTop = wallH * 0.58;
      ctx.fillStyle = hexToRgba(SHADES.hyperAccent, 0.22);
      tracePoly(ctx, [
        { x: swTop.x, y: swTop.y - ribTop },
        { x: nwTop.x, y: nwTop.y - ribTop },
        { x: nwTop.x, y: nwTop.y - ribBot },
        { x: swTop.x, y: swTop.y - ribBot },
      ]);
      ctx.fill();
      tracePoly(ctx, [
        { x: nwTop.x, y: nwTop.y - ribTop },
        { x: neTop.x, y: neTop.y - ribTop },
        { x: neTop.x, y: neTop.y - ribBot },
        { x: nwTop.x, y: nwTop.y - ribBot },
      ]);
      ctx.fill();

      const trayY = wallH * 0.88;
      ctx.strokeStyle = '#94A3B8';
      ctx.lineWidth = Math.max(2, 4 * camera.zoom);
      ctx.beginPath();
      ctx.moveTo(swTop.x, swTop.y - trayY);
      ctx.lineTo(nwTop.x, nwTop.y - trayY);
      ctx.lineTo(neTop.x, neTop.y - trayY);
      ctx.stroke();

      const chillY = wallH * 0.78;
      ctx.strokeStyle = SHADES.hyperChill;
      ctx.lineWidth = Math.max(2, 3.4 * camera.zoom);
      ctx.beginPath();
      ctx.moveTo(swTop.x, swTop.y - chillY);
      ctx.lineTo(nwTop.x, nwTop.y - chillY);
      ctx.lineTo(neTop.x, neTop.y - chillY);
      ctx.stroke();

      const signPt = tileTopToScreen(def.gridWidth * 0.4, 0.02, camera);
      const signY = signPt.y - wallH * 0.7;
      ctx.save();
      ctx.font = `bold ${Math.max(8, Math.round(10 * camera.zoom))}px ui-monospace, SFMono-Regular, Menlo, monospace`;
      ctx.fillStyle = hexToRgba('#0F2740', 0.82);
      ctx.strokeStyle = hexToRgba(SHADES.hyperAccent, 0.75);
      ctx.lineWidth = 1;
      const label = 'CAMPUS HQ · HYPERSCALE';
      const sw = ctx.measureText(label).width + 10 * camera.zoom;
      const sh = 16 * camera.zoom;
      ctx.beginPath();
      ctx.roundRect(snapPixel(signPt.x - sw / 2), snapPixel(signY - sh / 2), snapPixel(sw), snapPixel(sh), 3);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = SHADES.hyperChill;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, snapPixel(signPt.x), snapPixel(signY + 0.5));
      ctx.restore();

      for (const lx of [3, 7, 11, 15]) {
        const p = tileTopToScreen(lx, 0, camera);
        const ly = p.y - wallH * 0.94;
        ctx.fillStyle = '#F8FAFC';
        ctx.fillRect(
          snapPixel(p.x - 24 * camera.zoom),
          snapPixel(ly),
          snapPixel(48 * camera.zoom),
          Math.max(2, snapPixel(3 * camera.zoom)),
        );
        const wash = ctx.createRadialGradient(p.x, ly + 8 * camera.zoom, 2, p.x, ly + 30 * camera.zoom, 68 * camera.zoom);
        wash.addColorStop(0, hexToRgba(SHADES.hyperAccent, 0.14));
        wash.addColorStop(1, hexToRgba(SHADES.hyperAccent, 0));
        ctx.fillStyle = wash;
        ctx.beginPath();
        ctx.arc(p.x, ly + 30 * camera.zoom, 68 * camera.zoom, 0, Math.PI * 2);
        ctx.fill();
      }

      const dadoH = 12 * camera.zoom;
      ctx.fillStyle = '#C5D6E8';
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

      if (facility.telemetry.powerOverloaded) {
        const pulse = 0.4 + 0.5 * Math.sin(timeMs * 0.01);
        ctx.strokeStyle = hexToRgba(PALETTE.danger, pulse);
        ctx.lineWidth = Math.max(3, 6 * camera.zoom);
        ctx.beginPath();
        ctx.moveTo(swTop.x, swTop.y - trayY);
        ctx.lineTo(nwTop.x, nwTop.y - trayY);
        ctx.lineTo(neTop.x, neTop.y - trayY);
        ctx.stroke();
      }
    } else if (isCorp) {
      // Corporate Office & Lab C architectural acoustic panels & vertical aluminum reveals
      ctx.strokeStyle = hexToRgba(SHADES.corpWallSeam, 0.85);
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

      // Horizontal sleek frosted glass & cyan accent ribbon along both walls
      const ribBot = wallH * 0.56;
      const ribTop = wallH * 0.61;
      ctx.fillStyle = hexToRgba(SHADES.corpAccent, 0.2);
      tracePoly(ctx, [
        { x: swTop.x, y: swTop.y - ribTop },
        { x: nwTop.x, y: nwTop.y - ribTop },
        { x: nwTop.x, y: nwTop.y - ribBot },
        { x: swTop.x, y: swTop.y - ribBot },
      ]);
      ctx.fill();
      tracePoly(ctx, [
        { x: nwTop.x, y: nwTop.y - ribTop },
        { x: neTop.x, y: neTop.y - ribTop },
        { x: neTop.x, y: neTop.y - ribBot },
        { x: nwTop.x, y: nwTop.y - ribBot },
      ]);
      ctx.fill();

      // Overhead brushed cable busbar & chilled coolant header
      const trayY = wallH * 0.86;
      ctx.strokeStyle = '#94A3B8';
      ctx.lineWidth = Math.max(2, 4 * camera.zoom);
      ctx.beginPath();
      ctx.moveTo(swTop.x, swTop.y - trayY);
      ctx.lineTo(nwTop.x, nwTop.y - trayY);
      ctx.lineTo(neTop.x, neTop.y - trayY);
      ctx.stroke();

      const coldY = wallH * 0.78;
      ctx.strokeStyle = SHADES.upsCyan;
      ctx.lineWidth = Math.max(1.8, 3 * camera.zoom);
      ctx.beginPath();
      ctx.moveTo(swTop.x, swTop.y - coldY);
      ctx.lineTo(nwTop.x, nwTop.y - coldY);
      ctx.lineTo(neTop.x, neTop.y - coldY);
      ctx.stroke();

      // Corporate glass whiteboard on left-back wall
      const poster = sharedSpriteCache.getPropSprite('wall_poster');
      if (poster) {
        const pAnchor = tileTopToScreen(0.05, 8.2, camera);
        ctx.drawImage(
          poster.canvas,
          snapPixel(pAnchor.x - poster.anchorX * camera.zoom * 0.9),
          snapPixel(pAnchor.y - poster.anchorY * camera.zoom * 0.9 - 46 * camera.zoom),
          snapPixel(poster.width * camera.zoom * 0.9),
          snapPixel(poster.height * camera.zoom * 0.9),
        );
      }

      // Corporate signage & neural-lab whiteboard on right-back wall
      const wb = sharedSpriteCache.getPropSprite('wall_whiteboard');
      if (wb) {
        const wbAnchor = tileTopToScreen(3.4, 0.05, camera);
        ctx.drawImage(
          wb.canvas,
          snapPixel(wbAnchor.x - wb.anchorX * camera.zoom * 1.0),
          snapPixel(wbAnchor.y - wb.anchorY * camera.zoom * 1.0 - 44 * camera.zoom),
          snapPixel(wb.width * camera.zoom * 1.0),
          snapPixel(wb.height * camera.zoom * 1.0),
        );
      }

      // Crisp illuminated "LAB C" corporate plaque near executive glass bay
      const signPt = tileTopToScreen(6.2, 0.02, camera);
      const signY = signPt.y - wallH * 0.7;
      ctx.save();
      ctx.font = `bold ${Math.max(8, Math.round(10 * camera.zoom))}px ui-monospace, SFMono-Regular, Menlo, monospace`;
      ctx.fillStyle = hexToRgba('#0F172A', 0.85);
      ctx.strokeStyle = hexToRgba(SHADES.corpAccent, 0.65);
      ctx.lineWidth = 1;
      const label = 'NEUROBYTE · LAB C';
      const sw = ctx.measureText(label).width + 10 * camera.zoom;
      const sh = 16 * camera.zoom;
      ctx.beginPath();
      ctx.roundRect(snapPixel(signPt.x - sw / 2), snapPixel(signY - sh / 2), snapPixel(sw), snapPixel(sh), 3);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = SHADES.corpAccent;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, snapPixel(signPt.x), snapPixel(signY + 0.5));
      ctx.restore();

      // Clean ceiling daylight-cool LED strip fixtures with soft downward wash
      for (const lx of [2, 5.5, 9]) {
        const p = tileTopToScreen(lx, 0, camera);
        const ly = p.y - wallH * 0.93;
        ctx.fillStyle = '#E0F2FE';
        ctx.fillRect(
          snapPixel(p.x - 20 * camera.zoom),
          snapPixel(ly),
          snapPixel(40 * camera.zoom),
          Math.max(2, snapPixel(2.8 * camera.zoom)),
        );
        const wash = ctx.createRadialGradient(p.x, ly + 8 * camera.zoom, 2, p.x, ly + 28 * camera.zoom, 62 * camera.zoom);
        wash.addColorStop(0, hexToRgba(SHADES.corpAccent, 0.14));
        wash.addColorStop(1, hexToRgba(SHADES.corpAccent, 0));
        ctx.fillStyle = wash;
        ctx.beginPath();
        ctx.arc(p.x, ly + 28 * camera.zoom, 62 * camera.zoom, 0, Math.PI * 2);
        ctx.fill();
      }

      // Brushed stainless steel baseboard
      const dadoH = 10 * camera.zoom;
      ctx.fillStyle = '#1E293B';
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

      if (facility.telemetry.powerOverloaded) {
        const pulse = 0.4 + 0.5 * Math.sin(timeMs * 0.01);
        ctx.strokeStyle = hexToRgba(PALETTE.danger, pulse);
        ctx.lineWidth = Math.max(3, 6 * camera.zoom);
        ctx.beginPath();
        ctx.moveTo(swTop.x, swTop.y - trayY);
        ctx.lineTo(nwTop.x, nwTop.y - trayY);
        ctx.lineTo(neTop.x, neTop.y - trayY);
        ctx.stroke();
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
    const isCorp = def.theme === 'corporate';
    const isColo = def.theme === 'colocation';
    const isHyper = def.theme === 'hyperscale';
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
        } else if (isCorp) {
          // Corporate raised slate tiles with clean cold-aisle vent corridors
          const isVentRow = (y === 4 || y === 7) && x >= 3 && x <= 10;
          key = isVentRow ? 'corp_vent' : (x + y) % 2 === 0 ? 'corp_a' : 'corp_b';
        } else if (isColo) {
          const isVentRow = (y === 5 || y === 9) && x >= 2 && x <= 13;
          key = isVentRow ? 'colo_vent' : (x + y) % 2 === 0 ? 'colo_a' : 'colo_b';
        } else if (isHyper) {
          const isVentRow = (y === 6 || y === 10) && x >= 2 && x <= 15;
          key = isVentRow ? 'hyper_vent' : (x + y) % 2 === 0 ? 'hyper_a' : 'hyper_b';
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
      // Warm crimson patterned accent rug under founder coding desk (rotates with desk footprint!)
      const desk = facility.gridItems.find((i) => i.objectType === 'founder_desk');
      if (desk) {
        const deskFp = getRotatedFootprint(desk.width, desk.height, desk.rotation);
        const rugPadX = deskFp.w === 1 ? 0.52 : -0.08;
        const rugPadY = deskFp.h === 1 ? 0.52 : -0.08;
        drawFootprintDiamond(
          ctx,
          desk.gridX + 0.04,
          desk.gridY + 0.04,
          deskFp.w + rugPadX,
          deskFp.h + rugPadY,
          camera,
          hexToRgba(SHADES.rugCrimson, 0.62),
          hexToRgba(SHADES.rugGold, 0.72),
          Math.max(1, 1.6 * camera.zoom),
        );
        drawFootprintDiamond(
          ctx,
          desk.gridX + 0.2,
          desk.gridY + 0.2,
          deskFp.w + rugPadX - 0.32,
          deskFp.h + rugPadY - 0.32,
          camera,
          hexToRgba(SHADES.garageRugAccent, 0.28),
          hexToRgba('#FDE68A', 0.35),
          Math.max(0.8, 1 * camera.zoom),
        );
      }
    } else if (isColo) {
      drawFootprintDiamond(
        ctx,
        0.18,
        1.15,
        2.7,
        6.4,
        camera,
        hexToRgba(SHADES.coloAccent, 0.06),
        hexToRgba(SHADES.coloLed, 0.42),
        Math.max(1, 1.5 * camera.zoom),
      );
      drawFootprintDiamond(
        ctx,
        0.15,
        0.15,
        def.gridWidth - 0.3,
        def.gridHeight - 0.3,
        camera,
        'rgba(0,0,0,0)',
        hexToRgba(SHADES.coloAccent, 0.26),
        Math.max(1, 1.5 * camera.zoom),
      );
      drawFootprintDiamond(
        ctx,
        7,
        12,
        2,
        2,
        camera,
        hexToRgba(SHADES.coloLed, 0.1),
        hexToRgba(SHADES.coloAccent, 0.52),
        Math.max(1, 1.5 * camera.zoom),
      );
    } else if (isHyper) {
      drawFootprintDiamond(
        ctx,
        0.18,
        1.2,
        3.1,
        7.2,
        camera,
        hexToRgba(SHADES.hyperChill, 0.08),
        hexToRgba(SHADES.hyperAccent, 0.4),
        Math.max(1, 1.5 * camera.zoom),
      );
      drawFootprintDiamond(
        ctx,
        0.15,
        0.15,
        def.gridWidth - 0.3,
        def.gridHeight - 0.3,
        camera,
        'rgba(0,0,0,0)',
        hexToRgba(SHADES.hyperAccent, 0.28),
        Math.max(1, 1.5 * camera.zoom),
      );
      drawFootprintDiamond(
        ctx,
        8,
        14,
        2,
        2,
        camera,
        hexToRgba(SHADES.hyperChill, 0.12),
        hexToRgba(SHADES.hyperAccent, 0.55),
        Math.max(1, 1.5 * camera.zoom),
      );
    } else if (isCorp) {
      // Dedicated cooling & UPS utility zone on left side of Lab C
      drawFootprintDiamond(
        ctx,
        0.18,
        1.15,
        2.65,
        5.7,
        camera,
        hexToRgba(SHADES.upsCyan, 0.05),
        hexToRgba(SHADES.upsCyan, 0.42),
        Math.max(1, 1.5 * camera.zoom),
      );
      // Subtle cyan perimeter stripe
      drawFootprintDiamond(
        ctx,
        0.15,
        0.15,
        def.gridWidth - 0.3,
        def.gridHeight - 0.3,
        camera,
        'rgba(0,0,0,0)',
        hexToRgba(SHADES.corpAccent, 0.24),
        Math.max(1, 1.5 * camera.zoom),
      );
      // Sleek lobby entrance zone at (5,10)-(6,11)
      drawFootprintDiamond(
        ctx,
        5,
        10,
        2,
        2,
        camera,
        hexToRgba(SHADES.corpAccent, 0.1),
        hexToRgba(SHADES.corpAccent, 0.52),
        Math.max(1, 1.5 * camera.zoom),
      );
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
        item.objectType === 'floor_stand' ||
        item.objectType === 'workbench_rack' ||
        item.objectType === 'rack_12u' ||
        item.objectType === 'rack_24u' ||
        item.objectType === 'rack_42u';
      const isCooling =
        item.objectType === 'wall_extractor' ||
        item.objectType === 'split_ac' ||
        item.objectType === 'chiller_compact' ||
        item.objectType === 'liquid_cooling_unit';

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
        item.objectType === 'floor_stand' ||
        item.objectType === 'workbench_rack' ||
        item.objectType === 'rack_12u' ||
        item.objectType === 'rack_24u' ||
        item.objectType === 'rack_42u' ||
        item.objectType === 'rack_48u_hd' ||
        item.objectType === 'ups_basic' ||
        item.objectType === 'ups_industrial' ||
        item.objectType === 'ups_megawatt_bank' ||
        item.objectType === 'wall_extractor' ||
        item.objectType === 'split_ac' ||
        item.objectType === 'chiller_compact' ||
        item.objectType === 'liquid_cooling_unit' ||
        item.objectType === 'cdu_cooling_unit';
      if (!isPowered) continue;

      const fp = getRotatedFootprint(item.width, item.height, item.rotation);
      const end = tileToScreen(item.gridX + fp.w * 0.5 - 0.5, item.gridY + fp.h * 0.5 - 0.5, camera);
      const isCooling =
        item.objectType === 'wall_extractor' ||
        item.objectType === 'split_ac' ||
        item.objectType === 'chiller_compact' ||
        item.objectType === 'liquid_cooling_unit' ||
        item.objectType === 'cdu_cooling_unit';
      const isUps =
        item.objectType === 'ups_basic' ||
        item.objectType === 'ups_industrial' ||
        item.objectType === 'ups_megawatt_bank';

      ctx.strokeStyle = facility.telemetry.powerOverloaded
        ? PALETTE.danger
        : isUps
          ? SHADES.upsCyan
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
    const def = getPlaceableById(preview.objectType as Parameters<typeof getPlaceableById>[0]);
    const baseW = preview.width ?? def?.width;
    const baseH = preview.height ?? def?.height;
    if (baseW === undefined || baseH === undefined) return;
    const fp = getRotatedFootprint(baseW, baseH, preview.rotation);
    const pulse = 0.24 + 0.1 * Math.sin(timeMs * 0.008);
    const isClone = preview.mode === 'clone_rack';
    const validColor = isClone ? PALETTE.compute : preview.mode === 'move' ? PALETTE.energy : PALETTE.money;
    const color = preview.valid ? validColor : PALETTE.danger;

    if (isClone) {
      drawFootprintDiamond(
        ctx,
        preview.gridX - 0.08,
        preview.gridY - 0.08,
        fp.w + 0.16,
        fp.h + 0.16,
        camera,
        hexToRgba(preview.valid ? PALETTE.money : PALETTE.danger, 0.1 + pulse * 0.35),
        preview.valid ? PALETTE.money : PALETTE.danger,
        Math.max(1.6, 1.8 * camera.zoom),
      );
    }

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

    const sprite = sharedSpriteCache.getObjectSprite(
      preview.objectType,
      preview.rotation,
      baseW,
      baseH,
      preview.corporate,
    );
    if (sprite) {
      const anchor = tileTopToScreen(preview.gridX, preview.gridY, camera);
      ctx.save();
      ctx.globalAlpha = preview.valid ? (isClone ? 0.8 : preview.mode === 'move' ? 0.78 : 0.72) : 0.42;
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

    if (isClone) {
      const badgePt = tileToScreen(
        preview.gridX + fp.w * 0.5 - 0.5,
        preview.gridY + fp.h * 0.5 - 0.5,
        camera,
      );
      const count = preview.cloneServerCount ?? 0;
      this.drawPillLabel(
        ctx,
        badgePt.x,
        badgePt.y - 58 * camera.zoom,
        `×${count} SRV`,
        preview.valid ? PALETTE.money : PALETTE.danger,
      );
    }
  }

  private renderAmbientLighting(
    ctx: CanvasRenderingContext2D,
    def: FacilityDefinition,
    camera: CameraState,
    theme: FacilityDefinition['theme'],
    timeMs: number,
  ): void {
    const center = tileTopToScreen(def.gridWidth * 0.5, def.gridHeight * 0.5, camera);
    const radius = Math.max(def.gridWidth, def.gridHeight) * HALF_TILE_W * camera.zoom * 1.1;
    const breath = 0.94 + 0.06 * Math.sin(timeMs * 0.0012);
    const g = ctx.createRadialGradient(center.x, center.y - HALF_TILE_H * camera.zoom, 10, center.x, center.y, radius);
    if (theme === 'garage') {
      g.addColorStop(0, hexToRgba(PALETTE.garageLamp, 0.06 * breath));
      g.addColorStop(1, 'rgba(0,0,0,0)');
    } else if (theme === 'corporate') {
      g.addColorStop(0, hexToRgba(SHADES.corpAccent, 0.06 * breath));
      g.addColorStop(1, 'rgba(0,0,0,0)');
    } else if (theme === 'colocation') {
      g.addColorStop(0, hexToRgba(SHADES.coloLed, 0.07 * breath));
      g.addColorStop(1, 'rgba(0,0,0,0)');
    } else if (theme === 'hyperscale') {
      g.addColorStop(0, hexToRgba(SHADES.hyperAccent, 0.07 * breath));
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
    ctx.strokeStyle = hexToRgba(
      theme === 'garage'
        ? '#3A3740'
        : theme === 'corporate'
          ? '#475569'
          : theme === 'colocation'
            ? SHADES.coloTrim
            : theme === 'hyperscale'
              ? '#8AA4BC'
              : '#334155',
      0.6,
    );
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(sw.x, sw.y);
    ctx.lineTo(se.x, se.y);
    ctx.lineTo(ne.x, ne.y);
    ctx.stroke();

    // Small pixel corner tick at front-bottom vertex
    ctx.fillStyle =
      theme === 'garage'
        ? PALETTE.garageLamp
        : theme === 'corporate'
          ? SHADES.corpAccent
          : theme === 'colocation'
            ? SHADES.coloLed
            : theme === 'hyperscale'
              ? SHADES.hyperAccent
              : PALETTE.compute;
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
