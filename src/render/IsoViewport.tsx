import { useEffect, useRef, useState, type MouseEvent, type WheelEvent } from 'react';
import { getFacilityDefById, getPlaceableById } from '@/data/facilities';
import { computeCloneRackQuote } from '@/sim/availability';
import type { GameState, GridItem, GridObjectType, GridRotation, PlaceableObjectType } from '@/sim/types';
import { CanvasRenderer } from './CanvasRenderer';
import {
  centerCameraOnFacility,
  clampCamera,
  getDevicePixelRatio,
  getRotatedFootprint,
  zoomAtPoint,
  type CameraState,
  type TileCoord,
} from './isoMath';
import type { BuildPreviewState, IsoViewportProps } from './index';

export interface ExtendedIsoViewportProps extends IsoViewportProps {
  showPowerOverlay?: boolean;
  onContextMenuTile?: (tile: TileCoord | null, screenPos: { x: number; y: number }) => void;
  onEscape?: () => void;
  onCameraChange?: (camera: CameraState) => void;
  className?: string;
}

const DRAG_THRESHOLD_PX = 5;

function checkPlacementValidLocal(
  state: GameState,
  objectType: PlaceableObjectType,
  gridX: number,
  gridY: number,
  rotation: GridRotation,
): boolean {
  const facilityId = state.activeFacilityId;
  const def = getFacilityDefById(facilityId);
  const objDef = getPlaceableById(objectType);
  if (!objDef) return false;
  if (!objDef.allowedFacilityIds.includes(facilityId)) return false;
  if (state.economy.balanceEur < objDef.priceEur) return false;

  const fp = getRotatedFootprint(objDef.width, objDef.height, rotation);
  if (
    gridX < 0 ||
    gridY < 0 ||
    gridX + fp.w > def.gridWidth ||
    gridY + fp.h > def.gridHeight
  ) {
    return false;
  }

  // Wall-mounted units must touch back walls (x === 0 or y === 0)
  if (objDef.wallMounted && gridX !== 0 && gridY !== 0) {
    return false;
  }

  const facility = state.facilities[facilityId];
  const blocked = new Set(def.blockedTiles.map((b) => `${b.x},${b.y}`));
  const occupied = new Set<string>();
  for (const item of facility.gridItems) {
    if (objDef.wallMounted && !item.wallMounted) continue;
    if (!objDef.wallMounted && item.wallMounted) continue;
    const itemFp = getRotatedFootprint(item.width, item.height, item.rotation);
    for (let dx = 0; dx < itemFp.w; dx++) {
      for (let dy = 0; dy < itemFp.h; dy++) {
        occupied.add(`${item.gridX + dx},${item.gridY + dy}`);
      }
    }
  }

  for (let dx = 0; dx < fp.w; dx++) {
    for (let dy = 0; dy < fp.h; dy++) {
      const key = `${gridX + dx},${gridY + dy}`;
      if (!objDef.wallMounted && blocked.has(key)) return false;
      if (occupied.has(key)) return false;
    }
  }

  return true;
}

function orientWallRotation(
  objectType: GridObjectType,
  gridX: number,
  gridY: number,
  rotation: GridRotation,
): GridRotation {
  const isMirrored = rotation === 180 || rotation === 270;
  if (objectType === 'wall_extractor' || objectType === 'split_ac') {
    if (gridX === 0 && gridY > 0) return isMirrored ? 270 : 90;
    if (gridY === 0 && gridX > 0) return isMirrored ? 180 : 0;
  } else if (objectType === 'electrical_panel') {
    if (gridY === 0 && gridX > 0) return isMirrored ? 270 : 90;
    if (gridX === 0 && gridY > 0) return isMirrored ? 180 : 0;
  }
  return rotation;
}

function findRackGridItem(state: GameState, rackId: string): GridItem | null {
  for (const facility of Object.values(state.facilities)) {
    const item = facility.gridItems.find((i) => i.rackId === rackId);
    if (item) return item;
  }
  return null;
}

function checkMoveValidLocal(
  state: GameState,
  item: GridItem,
  gridX: number,
  gridY: number,
  rotation: GridRotation,
): boolean {
  if (item.fixed) return false;
  const facilityId = state.activeFacilityId;
  const def = getFacilityDefById(facilityId);
  const fp = getRotatedFootprint(item.width, item.height, rotation);
  if (
    gridX < 0 ||
    gridY < 0 ||
    gridX + fp.w > def.gridWidth ||
    gridY + fp.h > def.gridHeight
  ) {
    return false;
  }
  if (item.wallMounted && gridX !== 0 && gridY !== 0) {
    return false;
  }

  const facility = state.facilities[facilityId];
  const blocked = new Set(def.blockedTiles.map((b) => `${b.x},${b.y}`));
  const occupied = new Set<string>();
  for (const other of facility.gridItems) {
    if (other.id === item.id) continue;
    if (item.wallMounted && !other.wallMounted) continue;
    if (!item.wallMounted && other.wallMounted) continue;
    const otherFp = getRotatedFootprint(other.width, other.height, other.rotation);
    for (let dx = 0; dx < otherFp.w; dx++) {
      for (let dy = 0; dy < otherFp.h; dy++) {
        occupied.add(`${other.gridX + dx},${other.gridY + dy}`);
      }
    }
  }

  for (let dx = 0; dx < fp.w; dx++) {
    for (let dy = 0; dy < fp.h; dy++) {
      const key = `${gridX + dx},${gridY + dy}`;
      if (!item.wallMounted && blocked.has(key)) return false;
      if (occupied.has(key)) return false;
    }
  }

  return true;
}

export function IsoViewport({
  state,
  overlayMode,
  selectedItemId,
  selectedGridItemId,
  movingItemId = null,
  buildObjectType,
  buildRotation,
  demolishMode,
  canPlaceObject,
  canMoveObject,
  cloningRackId = null,
  cloneBuyMissingParts = true,
  canCloneRack,
  onTileClick,
  onItemSelect,
  onHoverTileChange,
  showPowerOverlay = false,
  onContextMenuTile,
  onEscape,
  onCameraChange,
  className = '',
}: ExtendedIsoViewportProps) {
  const effectiveSelectedId = selectedGridItemId ?? selectedItemId;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<CanvasRenderer | null>(null);
  const sizeRef = useRef({ width: 1280, height: 720 });

  const cameraRef = useRef<CameraState>(
    centerCameraOnFacility(1280, 720, state.activeFacilityId),
  );
  const hoveredTileRef = useRef<TileCoord | null>(null);
  const dragRef = useRef<{
    active: boolean;
    moved: boolean;
    button: number;
    startX: number;
    startY: number;
    origOffsetX: number;
    origOffsetY: number;
  }>({
    active: false,
    moved: false,
    button: 0,
    startX: 0,
    startY: 0,
    origOffsetX: 0,
    origOffsetY: 0,
  });

  const [isDragging, setIsDragging] = useState(false);

  // Keep latest reactive props in refs for the 60fps RAF loop without re-subscribing
  const latestRef = useRef({
    state,
    overlayMode,
    selectedItemId: effectiveSelectedId,
    movingItemId,
    buildObjectType,
    buildRotation,
    demolishMode,
    showPowerOverlay,
    canPlaceObject,
    canMoveObject,
    cloningRackId,
    cloneBuyMissingParts,
    canCloneRack,
    onTileClick,
    onItemSelect,
    onHoverTileChange,
    onContextMenuTile,
    onEscape,
    onCameraChange,
  });
  latestRef.current = {
    state,
    overlayMode,
    selectedItemId: effectiveSelectedId,
    movingItemId,
    buildObjectType,
    buildRotation,
    demolishMode,
    showPowerOverlay,
    canPlaceObject,
    canMoveObject,
    cloningRackId,
    cloneBuyMissingParts,
    canCloneRack,
    onTileClick,
    onItemSelect,
    onHoverTileChange,
    onContextMenuTile,
    onEscape,
    onCameraChange,
  };

  // Re-center camera cleanly when switching facility
  const prevFacilityRef = useRef(state.activeFacilityId);
  useEffect(() => {
    if (prevFacilityRef.current !== state.activeFacilityId) {
      prevFacilityRef.current = state.activeFacilityId;
      const { width, height } = sizeRef.current;
      cameraRef.current = centerCameraOnFacility(width, height, state.activeFacilityId);
      latestRef.current.onCameraChange?.(cameraRef.current);
    }
  }, [state.activeFacilityId]);

  // Attach renderer, observe resize, run animation loop, and bind Escape handler
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const renderer = new CanvasRenderer();
    rendererRef.current = renderer;
    renderer.attach(canvas);

    const applySize = (w: number, h: number, recenter: boolean) => {
      if (w <= 0 || h <= 0) return;
      sizeRef.current = { width: w, height: h };
      renderer.resize(w, h, getDevicePixelRatio());
      const def = getFacilityDefById(latestRef.current.state.activeFacilityId);
      if (recenter) {
        cameraRef.current = centerCameraOnFacility(w, h, latestRef.current.state.activeFacilityId);
      } else {
        cameraRef.current = clampCamera(
          cameraRef.current,
          w,
          h,
          def.gridWidth,
          def.gridHeight,
        );
      }
      latestRef.current.onCameraChange?.(cameraRef.current);
    };

    const rect = container.getBoundingClientRect();
    applySize(rect.width || 1280, rect.height || 720, true);

    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      applySize(entry.contentRect.width, entry.contentRect.height, false);
    });
    ro.observe(container);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        latestRef.current.onEscape?.();
      }
    };
    window.addEventListener('keydown', onKeyDown);

    let rafId = 0;
    const loop = (timeMs: number) => {
      const latest = latestRef.current;
      const hovered = hoveredTileRef.current;
      let buildPreview: BuildPreviewState | null = null;
      const facility = latest.state.facilities[latest.state.activeFacilityId];
      const movingItem = latest.movingItemId
        ? facility.gridItems.find((i) => i.id === latest.movingItemId) ?? null
        : null;

      if (latest.cloningRackId && hovered && !latest.demolishMode) {
        const sourceItem = findRackGridItem(latest.state, latest.cloningRackId);
        const sourceRack = latest.state.racks.find((r) => r.id === latest.cloningRackId);
        const objectType = (sourceItem?.objectType ?? sourceRack?.objectType ?? 'rack_12u') as PlaceableObjectType;
        const objDef = getPlaceableById(objectType);
        const quote = computeCloneRackQuote(
          latest.state,
          latest.cloningRackId,
          latest.state.activeFacilityId,
          latest.cloneBuyMissingParts,
        );
        const affordable = latest.state.economy.balanceEur >= quote.totalCostEur;
        const previewRot = latest.buildRotation;
        const canPlace = latest.canCloneRack
          ? latest.canCloneRack(
              latest.state,
              latest.cloningRackId,
              latest.state.activeFacilityId,
              hovered.x,
              hovered.y,
              previewRot,
            ).ok
          : latest.canPlaceObject
            ? latest.canPlaceObject(
                latest.state,
                latest.state.activeFacilityId,
                objectType,
                hovered.x,
                hovered.y,
                previewRot,
              ).ok
            : checkPlacementValidLocal(
                latest.state,
                objectType,
                hovered.x,
                hovered.y,
                previewRot,
              );
        buildPreview = {
          objectType,
          gridX: hovered.x,
          gridY: hovered.y,
          rotation: previewRot,
          valid: Boolean(sourceItem || sourceRack) && quote.ok && affordable && canPlace,
          mode: 'clone_rack',
          width: sourceItem?.width ?? objDef?.width,
          height: sourceItem?.height ?? objDef?.height,
          corporate: getFacilityDefById(latest.state.activeFacilityId).theme === 'corporate',
          cloneServerCount: quote.serverCount,
        };
      } else if (movingItem && hovered && !latest.demolishMode) {
        const previewRot = orientWallRotation(
          movingItem.objectType,
          hovered.x,
          hovered.y,
          latest.buildRotation,
        );
        const canMove = latest.canMoveObject
          ? latest.canMoveObject(
              latest.state,
              latest.state.activeFacilityId,
              movingItem.id,
              hovered.x,
              hovered.y,
              previewRot,
            ).ok
          : checkMoveValidLocal(latest.state, movingItem, hovered.x, hovered.y, previewRot);
        buildPreview = {
          objectType: movingItem.objectType,
          gridX: hovered.x,
          gridY: hovered.y,
          rotation: previewRot,
          valid: canMove,
          mode: 'move',
          width: movingItem.width,
          height: movingItem.height,
          corporate: getFacilityDefById(latest.state.activeFacilityId).theme === 'corporate',
        };
      } else if (latest.buildObjectType && hovered && !latest.demolishMode) {
        const objDef = getPlaceableById(latest.buildObjectType);
        const previewRot = objDef?.wallMounted
          ? orientWallRotation(latest.buildObjectType, hovered.x, hovered.y, latest.buildRotation)
          : latest.buildRotation;
        const affordable =
          objDef !== undefined && latest.state.economy.balanceEur >= objDef.priceEur;
        const canPlace = latest.canPlaceObject
          ? affordable &&
            latest.canPlaceObject(
              latest.state,
              latest.state.activeFacilityId,
              latest.buildObjectType,
              hovered.x,
              hovered.y,
              previewRot,
            ).ok
          : checkPlacementValidLocal(
              latest.state,
              latest.buildObjectType,
              hovered.x,
              hovered.y,
              previewRot,
            );
        buildPreview = {
          objectType: latest.buildObjectType,
          gridX: hovered.x,
          gridY: hovered.y,
          rotation: previewRot,
          valid: canPlace,
          mode: 'place',
        };
      }

      renderer.render({
        state: latest.state,
        camera: cameraRef.current,
        overlayMode: latest.overlayMode,
        hoveredTile: hovered,
        selectedItemId: latest.selectedItemId,
        buildPreview,
        timeMs,
        showPowerOverlay: latest.showPowerOverlay,
        movingItemId: movingItem?.id ?? null,
      });

      rafId = window.requestAnimationFrame(loop);
    };
    rafId = window.requestAnimationFrame(loop);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', onKeyDown);
      ro.disconnect();
      renderer.detach();
      rendererRef.current = null;
    };
  }, []);

  const getLocalCoords = (e: MouseEvent<HTMLCanvasElement>): { x: number; y: number } => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const handleMouseDown = (e: MouseEvent<HTMLCanvasElement>) => {
    if (e.button === 2) return;
    dragRef.current = {
      active: true,
      moved: false,
      button: e.button,
      startX: e.clientX,
      startY: e.clientY,
      origOffsetX: cameraRef.current.offsetX,
      origOffsetY: cameraRef.current.offsetY,
    };
    setIsDragging(false);
  };

  const handleMouseMove = (e: MouseEvent<HTMLCanvasElement>) => {
    const renderer = rendererRef.current;
    if (!renderer) return;

    const drag = dragRef.current;
    if (drag.active) {
      const dx = e.clientX - drag.startX;
      const dy = e.clientY - drag.startY;
      if (!drag.moved && Math.hypot(dx, dy) >= DRAG_THRESHOLD_PX) {
        drag.moved = true;
        setIsDragging(true);
      }
      if (drag.moved) {
        const def = getFacilityDefById(latestRef.current.state.activeFacilityId);
        cameraRef.current = clampCamera(
          {
            ...cameraRef.current,
            offsetX: drag.origOffsetX + dx,
            offsetY: drag.origOffsetY + dy,
          },
          sizeRef.current.width,
          sizeRef.current.height,
          def.gridWidth,
          def.gridHeight,
        );
        latestRef.current.onCameraChange?.(cameraRef.current);
        return;
      }
    }

    const pt = getLocalCoords(e);
    const hit = renderer.screenToTile(
      pt.x,
      pt.y,
      cameraRef.current,
      latestRef.current.state.activeFacilityId,
    );
    const prev = hoveredTileRef.current;
    if (hit?.x !== prev?.x || hit?.y !== prev?.y) {
      hoveredTileRef.current = hit;
      latestRef.current.onHoverTileChange?.(hit);
    }
  };

  const handleMouseUp = (e: MouseEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    const wasClick = drag.active && !drag.moved && e.button === 0;
    drag.active = false;
    drag.moved = false;
    setIsDragging(false);

    if (!wasClick || !rendererRef.current) return;

    const pt = getLocalCoords(e);
    const latest = latestRef.current;
    const hit = rendererRef.current.hitTest(pt.x, pt.y, latest.state, cameraRef.current);

    if ((latest.movingItemId || latest.buildObjectType || latest.cloningRackId) && !latest.demolishMode) {
      if (hit.tile) {
        latest.onTileClick?.(hit.tile);
      }
      return;
    }

    if (latest.demolishMode) {
      if (hit.itemId) {
        latest.onItemSelect?.(hit.itemId, hit.rackId);
      } else if (hit.tile) {
        latest.onTileClick?.(hit.tile);
      }
      return;
    }

    if (hit.itemId) {
      latest.onItemSelect?.(hit.itemId, hit.rackId);
    } else {
      latest.onItemSelect?.(null, null);
      if (hit.tile) {
        latest.onTileClick?.(hit.tile);
      }
    }
  };

  const handleMouseLeave = () => {
    dragRef.current.active = false;
    dragRef.current.moved = false;
    setIsDragging(false);
    if (hoveredTileRef.current !== null) {
      hoveredTileRef.current = null;
      latestRef.current.onHoverTileChange?.(null);
    }
  };

  const handleWheel = (e: WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const pt = getLocalCoords(e);
    const def = getFacilityDefById(latestRef.current.state.activeFacilityId);
    const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
    const nextZoom = cameraRef.current.zoom * factor;
    cameraRef.current = zoomAtPoint(
      cameraRef.current,
      pt.x,
      pt.y,
      nextZoom,
      sizeRef.current.width,
      sizeRef.current.height,
      def.gridWidth,
      def.gridHeight,
    );
    latestRef.current.onCameraChange?.(cameraRef.current);
  };

  const handleContextMenu = (e: MouseEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    if (!rendererRef.current) return;
    const pt = getLocalCoords(e);
    const tile = rendererRef.current.screenToTile(
      pt.x,
      pt.y,
      cameraRef.current,
      latestRef.current.state.activeFacilityId,
    );
    latestRef.current.onContextMenuTile?.(tile, { x: pt.x, y: pt.y });
    latestRef.current.onEscape?.();
  };

  const cursorClass = isDragging
    ? 'cursor-grabbing'
    : demolishMode
      ? 'cursor-crosshair'
        : movingItemId
        ? 'cursor-move'
        : buildObjectType || cloningRackId
          ? 'cursor-cell'
          : 'cursor-grab';

  return (
    <div
      ref={containerRef}
      className={`relative h-full w-full overflow-hidden select-none bg-[#0B1020] ${className}`}
    >
      <canvas
        ref={canvasRef}
        className={`block h-full w-full pixelated ${cursorClass}`}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseLeave}
        onWheel={handleWheel}
        onContextMenu={handleContextMenu}
      />
    </div>
  );
}
