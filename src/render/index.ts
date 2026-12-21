import type {
  GameState,
  GridRotation,
  PlaceableObjectType,
  ServerBuildSpec,
  ServerComputedStats,
} from '@/sim/types';

export const TILE_W = 64;
export const TILE_H = 32;

export const PALETTE = {
  bg: '#0B1020',
  surface: '#131B2E',
  border: '#25324D',
  active: '#1E2B48',
  money: '#22C55E',
  ai: '#A855F7',
  compute: '#06B6D4',
  energy: '#F59E0B',
  danger: '#EF4444',
  text: '#F8FAFC',
  muted: '#94A3B8',
  garageBrickLight: '#7C3F2C',
  garageBrickDark: '#5A2C1E',
  garageFloor: '#6D6A75',
  garageLamp: '#FBBF24',
  industrialWall: '#2B364E',
  industrialFloor: '#1D273B',
  pipeHot: '#DC2626',
  pipeCold: '#0EA5E9',
  powerTray: '#EAB308',
} as const;

export type RenderOverlayMode = 'none' | 'build' | 'thermal';

export interface CameraState {
  offsetX: number;
  offsetY: number;
  zoom: number;
}

export interface TileCoord {
  x: number;
  y: number;
}

export interface BuildPreviewState {
  objectType: PlaceableObjectType;
  gridX: number;
  gridY: number;
  rotation: GridRotation;
  valid: boolean;
}

export interface RenderFrameOptions {
  state: GameState;
  camera: CameraState;
  overlayMode: RenderOverlayMode;
  hoveredTile: TileCoord | null;
  selectedItemId: string | null;
  buildPreview: BuildPreviewState | null;
  timeMs: number;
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
  selectedItemId: string | null;
  buildObjectType: PlaceableObjectType | null;
  buildRotation: GridRotation;
  demolishMode: boolean;
  onTileClick?: (tile: TileCoord) => void;
  onItemSelect?: (itemId: string | null, rackId: string | null) => void;
  onHoverTileChange?: (tile: TileCoord | null) => void;
}

export interface ServerCutawayCanvasProps {
  spec: ServerBuildSpec;
  stats: ServerComputedStats;
  valid: boolean;
  activeSlot?: keyof ServerBuildSpec | null;
  className?: string;
}
