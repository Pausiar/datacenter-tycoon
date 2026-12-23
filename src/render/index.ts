import type {
  ComponentSlot,
  FacilityId,
  GameState,
  GridObjectType,
  GridRotation,
  PlaceableObjectType,
  ServerBuildSpec,
  ServerComputedStats,
} from '@/sim/types';
import {
  AUTO_FIT_MIN_ZOOM,
  DEFAULT_ZOOM,
  MAX_ZOOM,
  MIN_ZOOM,
  TILE_H,
  TILE_W,
  centerCameraOnFacility,
  clampCamera,
  clampZoom,
  getDevicePixelRatio,
  getFacilityWorldBounds,
  getRotatedFootprint,
  getTileDiamond,
  isInFacilityBounds,
  screenToTile,
  snapPixel,
  tileToScreen,
  tileTopToScreen,
  zoomAtPoint,
  type CameraState,
  type ScreenPoint,
  type TileCoord,
  type TileDiamond,
} from './isoMath';
import { PALETTE, SHADES, hexToRgba, mixHex } from './palette';

export {
  TILE_W,
  TILE_H,
  MIN_ZOOM,
  MAX_ZOOM,
  DEFAULT_ZOOM,
  AUTO_FIT_MIN_ZOOM,
  PALETTE,
  SHADES,
  hexToRgba,
  mixHex,
  snapPixel,
  getDevicePixelRatio,
  clampZoom,
  tileTopToScreen,
  tileToScreen,
  screenToTile,
  getTileDiamond,
  getRotatedFootprint,
  getFacilityWorldBounds,
  isInFacilityBounds,
  clampCamera,
  zoomAtPoint,
  centerCameraOnFacility,
};

export type { CameraState, TileCoord, ScreenPoint, TileDiamond };

export type RenderOverlayMode = 'none' | 'build' | 'thermal';

export interface BuildPreviewState {
  objectType: GridObjectType;
  gridX: number;
  gridY: number;
  rotation: GridRotation;
  valid: boolean;
  mode?: 'place' | 'move' | 'clone_rack';
  width?: number;
  height?: number;
  corporate?: boolean;
  /** Server count stamped on the clone ghost badge, e.g. `"×4 SRV"`. */
  cloneServerCount?: number;
}

export interface RenderFrameOptions {
  state: GameState;
  camera: CameraState;
  overlayMode: RenderOverlayMode;
  hoveredTile: TileCoord | null;
  selectedItemId: string | null;
  buildPreview: BuildPreviewState | null;
  timeMs: number;
  movingItemId?: string | null;
}

export interface IsoHitTestResult {
  tile: TileCoord | null;
  itemId: string | null;
  rackId: string | null;
}

/**
 * Backend-agnostic isometric renderer contract (HTML5 Canvas 2D native in MVP v0.1).
 * Always configures `ctx.imageSmoothingEnabled = false` for crisp pixel art.
 */
export interface IsoRenderer {
  attach(canvas: HTMLCanvasElement): void;
  detach(): void;
  resize(width: number, height: number, dpr?: number): void;
  render(options: RenderFrameOptions): void;
  screenToTile(
    screenX: number,
    screenY: number,
    camera: CameraState,
    facilityId: GameState['activeFacilityId'],
  ): TileCoord | null;
  tileToScreen(tileX: number, tileY: number, camera: CameraState): { x: number; y: number };
  hitTest(
    screenX: number,
    screenY: number,
    state: GameState,
    camera: CameraState,
  ): IsoHitTestResult;
}

export interface IsoViewportProps {
  state: GameState;
  overlayMode: RenderOverlayMode;
  showPowerOverlay?: boolean;
  selectedItemId: string | null;
  selectedGridItemId?: string | null;
  movingItemId?: string | null;
  buildObjectType: PlaceableObjectType | null;
  buildRotation: GridRotation;
  demolishMode: boolean;
  canPlaceObject?: (
    state: GameState,
    facilityId: FacilityId,
    objectType: PlaceableObjectType,
    gridX: number,
    gridY: number,
    rotation?: GridRotation,
  ) => { ok: boolean; reasonCode?: string };
  canMoveObject?: (
    state: GameState,
    facilityId: FacilityId,
    itemId: string,
    gridX: number,
    gridY: number,
    rotation?: GridRotation,
  ) => { ok: boolean; reasonCode?: string };
  /** Slice 0 store field: when set, IsoViewport stamps a `clone_rack` ghost. */
  cloningRackId?: string | null;
  cloneBuyMissingParts?: boolean;
  canCloneRack?: (
    state: GameState,
    sourceRackId: string,
    facilityId: FacilityId,
    gridX: number,
    gridY: number,
    rotation?: GridRotation,
  ) => { ok: boolean; reasonCode?: string };
  onTileClick?: (tile: TileCoord) => void;
  onItemSelect?: (itemId: string | null, rackId: string | null) => void;
  onHoverTileChange?: (tile: TileCoord | null) => void;
}

export interface ServerCutawayCanvasProps {
  spec: ServerBuildSpec;
  stats: ServerComputedStats;
  valid: boolean;
  activeSlot?: keyof ServerBuildSpec | null;
  onSlotSelect?: (slot: ComponentSlot) => void;
  temperatureC?: number;
  faulted?: boolean;
  className?: string;
}

export { CanvasRenderer, type ExtendedRenderFrameOptions } from './CanvasRenderer';
export { IsoViewport, type ExtendedIsoViewportProps } from './IsoViewport';
export {
  ServerCutawayCanvas,
  type ExtendedServerCutawayCanvasProps,
} from './ServerCutawayCanvas';
export {
  SpriteCache,
  sharedSpriteCache,
  getPlaceableSpriteDimensions,
  getObjectSpriteCacheKey,
  type CachedSprite,
  type FloorTileKey,
  type PropSpriteKey,
  type SpriteDimensions,
} from './sprites';
export {
  renderRackServersAndLeds,
  renderHvacAnimations,
  renderPlaceableAnimations,
  renderThermalParticles,
  renderWarningBadge,
  renderTechnicianCharacter,
  renderEventEffects,
  getFacilityEventVisuals,
  type EventVisualSummary,
} from './effects';
export {
  CHARACTER_METRICS,
  ALL_EMPLOYEE_CHARACTER_ROLES,
  MAX_VISIBLE_STAFF_BY_THEME,
  getCharacterRolePalette,
  getFacilityCharacters,
  getCharacterSprite,
  clearCharacterSpriteCache,
  isItemInFrontOfPoint,
  renderCharacter,
  type CharacterRole,
  type CharacterPose,
  type CharacterRenderState,
} from './characters';
