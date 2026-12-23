import { useEffect, useMemo, useRef, type ComponentType } from 'react';
import type { StoreApi, UseBoundStore } from 'zustand';
import type { IsoViewportProps, RenderOverlayMode, ServerCutawayCanvasProps, TileCoord } from '@/render';
import { loadAutosavedGameState } from '@/save/storage';
import { computeCloneRackQuote } from '@/sim/availability';
import type {
  ClusterEngine,
  CompatibilityEngine,
  GridEngine,
  SimEngineApi,
  TrainingEngine,
} from '@/sim/contracts';
import type { GameState } from '@/sim/types';
import {
  GAME_SPEED_TICK_MS,
  createGameStore,
  type GameStore,
} from './store/useGameStore';
import {
  GameEnginesContext,
  GameStoreContext,
  getActiveGameStore,
  setActiveGameStore,
  useGameStore,
} from './store/GameStoreContext';
import { TopBar } from './components/TopBar';
import { Sidebar } from './components/Sidebar';
import { FacilityCard } from './components/FacilityCard';
import { TrainingTracker } from './components/TrainingTracker';
import { BuildToolbar } from './components/BuildToolbar';
import { ToastStack } from './components/ToastStack';
import { ServerAssemblyModal } from './components/ServerAssemblyModal';
import { HardwarePanel } from './components/HardwarePanel';
import { AIProjectsPanel } from './components/AIProjectsPanel';
import { DatasetsPanel } from './components/DatasetsPanel';
import { ClientsPanel } from './components/ClientsPanel';
import { MarketPanel } from './components/MarketPanel';
import { FinancePanel } from './components/FinancePanel';
import { FacilitiesPanel } from './components/FacilitiesPanel';
import { SettingsModal } from './components/SettingsModal';
import { StaffPanel } from './components/StaffPanel';
import { ResearchPanel } from './components/ResearchPanel';
import { EventModal } from './components/EventModal';
import { TutorialModal } from './components/TutorialModal';
import type { GridObjectType, GridRotation } from '@/sim/types';

function getNextRotation(rot: GridRotation): GridRotation {
  if (rot === 0) return 90;
  if (rot === 90) return 180;
  if (rot === 180) return 270;
  return 0;
}

function orientWallRotationLocal(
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

export interface GameShellProps {
  engine: SimEngineApi;
  IsoViewport: ComponentType<IsoViewportProps>;
  ServerCutawayCanvas: ComponentType<ServerCutawayCanvasProps>;
  compatibilityEngine?: CompatibilityEngine;
  trainingEngine?: Partial<
    Pick<
      TrainingEngine,
      'estimateModelQuality' | 'getActiveTrainingEtaTicks' | 'getPhaseForProgress'
    >
  >;
  gridEngine?: Pick<GridEngine, 'canPlaceObject' | 'canMoveObject'>;
  clusterEngine?: Pick<
    ClusterEngine,
    'buildClusterGroups' | 'getRackUsedUnits' | 'getServerRackUnits'
  >;
  store?: UseBoundStore<StoreApi<GameStore>>;
  initialState?: GameState;
  loadAutosaveOnMount?: boolean;
}

function GameShellInner({
  IsoViewport,
  ServerCutawayCanvas,
  gridEngine,
}: Pick<GameShellProps, 'IsoViewport' | 'ServerCutawayCanvas' | 'gridEngine'>) {
  const game = useGameStore((s) => s.game);
  const speed = useGameStore((s) => s.speed);
  const activeModal = useGameStore((s) => s.activeModal);
  const buildMode = useGameStore((s) => s.buildMode);
  const buildTool = useGameStore((s) => s.buildTool);
  const selectedBuildObject = useGameStore((s) => s.selectedBuildObject);
  const buildRotation = useGameStore((s) => s.buildRotation);
  const selectedItemId = useGameStore((s) => s.selectedItemId);
  const selectedGridItemId = useGameStore((s) => s.selectedGridItemId);
  const movingItemId = useGameStore((s) => s.movingItemId);
  const editingServerId = useGameStore((s) => s.editingServerId);
  const tutorialOpen = useGameStore((s) => s.tutorialOpen);
  const overlayMode = useGameStore((s) => s.overlayMode);
  const inspectedEventId = useGameStore((s) => s.inspectedEventId);
  const cloningRackId = useGameStore((s) => s.cloningRackId);
  const cloneCopyInference = useGameStore((s) => s.cloneCopyInference);

  const stepSimulation = useGameStore((s) => s.stepSimulation);
  const setSpeed = useGameStore((s) => s.setSpeed);
  const closeModal = useGameStore((s) => s.closeModal);
  const openTutorial = useGameStore((s) => s.openTutorial);
  const closeTutorial = useGameStore((s) => s.closeTutorial);
  const setBuildMode = useGameStore((s) => s.setBuildMode);
  const setMovingItemId = useGameStore((s) => s.setMovingItemId);
  const setSelectedGridItemId = useGameStore((s) => s.setSelectedGridItemId);
  const rotateBuildObject = useGameStore((s) => s.rotateBuildObject);
  const selectWorldItem = useGameStore((s) => s.selectWorldItem);
  const dispatchAction = useGameStore((s) => s.dispatchAction);
  const openServerAssembly = useGameStore((s) => s.openServerAssembly);
  const flushAutosave = useGameStore((s) => s.flushAutosave);
  const cancelCloningRack = useGameStore((s) => s.cancelCloningRack);

  const prevSpeedRef = useRef<1 | 2 | 4>(1);
  useEffect(() => {
    if (speed !== 0) {
      prevSpeedRef.current = speed;
    }
  }, [speed]);

  // Auto-open tutorial ONCE on a fresh Day 1 / tick 0 game load
  const tutorialAutoCheckedRef = useRef(false);
  useEffect(() => {
    if (tutorialAutoCheckedRef.current) return;
    tutorialAutoCheckedRef.current = true;
    if (
      !game.flags.tutorialCompleted &&
      game.clock.day === 1 &&
      game.clock.totalTicks === 0
    ) {
      openTutorial();
    }
  }, [game.flags.tutorialCompleted, game.clock.day, game.clock.totalTicks, openTutorial]);

  // Simulation tick loop (paused while tutorial overlay is open without mutating speed)
  useEffect(() => {
    if (speed === 0 || tutorialOpen) return;
    const intervalMs = GAME_SPEED_TICK_MS[speed];
    const timer = window.setInterval(() => {
      stepSimulation(1);
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [speed, tutorialOpen, stepSimulation]);

  // Autosave flush when closing or hiding the tab (essential for GitHub Pages)
  useEffect(() => {
    const onFlush = () => {
      flushAutosave();
    };
    window.addEventListener('beforeunload', onFlush);
    window.addEventListener('pagehide', onFlush);
    return () => {
      window.removeEventListener('beforeunload', onFlush);
      window.removeEventListener('pagehide', onFlush);
    };
  }, [flushAutosave]);

  const activeModalEvent = (() => {
    if (activeModal === 'event') {
      const targetId = inspectedEventId ?? game.events.pendingModalEventId;
      return (
        game.events.activeEvents.find((e) => e.id === targetId && !e.resolved) ??
        game.events.activeEvents.find((e) => !e.resolved) ??
        null
      );
    }
    if (game.events.pendingModalEventId) {
      return (
        game.events.activeEvents.find(
          (e) => e.id === game.events.pendingModalEventId && !e.resolved,
        ) ?? null
      );
    }
    return null;
  })();

  const handleDismissEventModal = () => {
    if (game.events.pendingModalEventId) {
      dispatchAction({ type: 'DISMISS_EVENT_MODAL' });
    }
    if (activeModal === 'event') {
      closeModal();
    }
  };

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      const isTyping =
        tag === 'input' ||
        tag === 'textarea' ||
        tag === 'select' ||
        Boolean(target?.isContentEditable);
      if (isTyping) return;

      if (e.code === 'Space') {
        e.preventDefault();
        setSpeed(speed === 0 ? prevSpeedRef.current : 0);
      } else if (e.key === '1') {
        setSpeed(1);
      } else if (e.key === '2') {
        setSpeed(2);
      } else if (e.key === '3') {
        setSpeed(4);
      } else if (e.key === 'r' || e.key === 'R') {
        if (movingItemId || cloningRackId || (buildMode && buildTool === 'place')) {
          e.preventDefault();
          rotateBuildObject();
        } else if (selectedGridItemId) {
          const fac = game.facilities[game.activeFacilityId];
          const selItem = fac?.gridItems.find((g) => g.id === selectedGridItemId);
          if (selItem && !selItem.fixed) {
            e.preventDefault();
            dispatchAction({
              type: 'ROTATE_OBJECT',
              facilityId: game.activeFacilityId,
              itemId: selItem.id,
              rotation: getNextRotation(selItem.rotation),
            });
          }
        }
      } else if (e.key === 'Escape') {
        if (tutorialOpen) {
          return;
        } else if (activeModalEvent) {
          if (game.events.pendingModalEventId) {
            dispatchAction({ type: 'DISMISS_EVENT_MODAL' });
          }
          if (activeModal === 'event') {
            closeModal();
          }
        } else if (activeModal !== 'none') {
          closeModal();
        } else if (cloningRackId) {
          cancelCloningRack();
        } else if (movingItemId) {
          setMovingItemId(null);
        } else if (buildMode) {
          setBuildMode(false);
        } else if (selectedGridItemId || selectedItemId) {
          setSelectedGridItemId(null);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    speed,
    setSpeed,
    buildMode,
    buildTool,
    movingItemId,
    selectedGridItemId,
    tutorialOpen,
    rotateBuildObject,
    cloningRackId,
    cancelCloningRack,
    activeModal,
    activeModalEvent,
    game.events.pendingModalEventId,
    game.activeFacilityId,
    game.facilities,
    dispatchAction,
    closeModal,
    setBuildMode,
    setMovingItemId,
    setSelectedGridItemId,
    selectedItemId,
  ]);

  const viewportOverlay: RenderOverlayMode = buildMode
    ? 'build'
    : overlayMode === 'thermal'
      ? 'thermal'
      : 'none';
  const showPowerOverlay = !buildMode && overlayMode === 'power';

  const handleTileClick = (tile: TileCoord) => {
    if (cloningRackId) {
      const ok = dispatchAction({
        type: 'CLONE_RACK',
        sourceRackId: cloningRackId,
        targetFacilityId: game.activeFacilityId,
        gridX: tile.x,
        gridY: tile.y,
        rotation: buildRotation,
        buyMissingParts: true,
        copyInferenceAssignments: cloneCopyInference,
      });
      const store = getActiveGameStore()?.getState();
      if (!ok) {
        if (store?.lastErrorCode === 'error.insufficientFunds') {
          cancelCloningRack();
        }
        return;
      }
      const nextGame = store?.game;
      if (nextGame) {
        const quote = computeCloneRackQuote(
          nextGame,
          cloningRackId,
          nextGame.activeFacilityId,
          true,
        );
        if (!quote.ok || nextGame.economy.balanceEur < quote.totalCostEur) {
          cancelCloningRack();
        }
      }
      return;
    }

    if (movingItemId) {
      const fac = game.facilities[game.activeFacilityId];
      const movingItem = fac?.gridItems.find((g) => g.id === movingItemId);
      const targetRot = movingItem?.wallMounted
        ? orientWallRotationLocal(movingItem.objectType, tile.x, tile.y, buildRotation)
        : buildRotation;
      const ok = dispatchAction({
        type: 'MOVE_OBJECT',
        facilityId: game.activeFacilityId,
        itemId: movingItemId,
        gridX: tile.x,
        gridY: tile.y,
        rotation: targetRot,
      });
      if (ok) {
        setMovingItemId(null);
      }
      return;
    }

    if (!buildMode) return;
    if (buildTool === 'place' && selectedBuildObject) {
      const targetRot =
        selectedBuildObject === 'wall_extractor' || selectedBuildObject === 'split_ac'
          ? orientWallRotationLocal(selectedBuildObject, tile.x, tile.y, buildRotation)
          : buildRotation;
      dispatchAction({
        type: 'PLACE_OBJECT',
        facilityId: game.activeFacilityId,
        objectType: selectedBuildObject,
        gridX: tile.x,
        gridY: tile.y,
        rotation: targetRot,
      });
    }
  };

  const handleItemSelect = (itemId: string | null, rackId: string | null) => {
    if (buildMode && buildTool === 'demolish' && itemId) {
      dispatchAction({
        type: 'REMOVE_OBJECT',
        facilityId: game.activeFacilityId,
        itemId,
      });
      return;
    }

    if (buildMode && buildTool === 'move' && itemId && !movingItemId) {
      const fac = game.facilities[game.activeFacilityId];
      const target = fac?.gridItems.find((g) => g.id === itemId);
      if (target && !target.fixed) {
        setMovingItemId(itemId);
        return;
      }
    }

    const wasAlreadySelected = Boolean(itemId && itemId === selectedGridItemId);
    selectWorldItem(itemId, rackId);
    if (!buildMode && rackId && wasAlreadySelected) {
      openServerAssembly(null);
    }
  };

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-dc-bg text-dc-text select-none">
      <TopBar />

      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        <Sidebar />

        {/* Main Viewport Stage */}
        <main className="relative min-w-0 flex-1 overflow-hidden bg-dc-bg">
          <div className="h-full w-full">
            <IsoViewport
              state={game}
              overlayMode={viewportOverlay}
              showPowerOverlay={showPowerOverlay}
              selectedItemId={selectedItemId}
              selectedGridItemId={selectedGridItemId}
              movingItemId={movingItemId}
              buildObjectType={
                buildMode && buildTool === 'place' && !movingItemId
                  ? selectedBuildObject
                  : null
              }
              buildRotation={buildRotation}
              demolishMode={buildMode && buildTool === 'demolish'}
              cloningRackId={cloningRackId}
              cloneBuyMissingParts={true}
              canPlaceObject={gridEngine?.canPlaceObject}
              canMoveObject={gridEngine?.canMoveObject}
              onTileClick={handleTileClick}
              onItemSelect={handleItemSelect}
            />
          </div>

          {/* Floating HUD overlays */}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex items-end justify-between gap-3 p-3">
            {buildMode ? (
              <div className="w-full">
                <BuildToolbar />
              </div>
            ) : (
              <>
                <FacilityCard />
                <TrainingTracker />
              </>
            )}
          </div>
        </main>
      </div>

      {/* Active Modal / Drawer */}
      {activeModal === 'server_assembly' && (
        <ServerAssemblyModal
          ServerCutawayCanvas={ServerCutawayCanvas}
          editingServerId={editingServerId}
        />
      )}
      {activeModal === 'hardware' && <HardwarePanel />}
      {activeModal === 'ai' && <AIProjectsPanel />}
      {activeModal === 'datasets' && <DatasetsPanel />}
      {activeModal === 'clients' && <ClientsPanel />}
      {activeModal === 'staff' && <StaffPanel />}
      {activeModal === 'research' && <ResearchPanel />}
      {activeModal === 'market' && <MarketPanel />}
      {activeModal === 'finance' && <FinancePanel />}
      {activeModal === 'facilities' && <FacilitiesPanel />}
      {activeModal === 'settings' && (
        <SettingsModal
          onReplayTutorial={() => {
            closeModal();
            openTutorial();
          }}
        />
      )}
      {activeModalEvent && (
        <EventModal event={activeModalEvent} onDismiss={handleDismissEventModal} />
      )}
      <TutorialModal open={tutorialOpen} onClose={closeTutorial} />

      <ToastStack />
    </div>
  );
}

export function GameShell({
  engine,
  IsoViewport,
  ServerCutawayCanvas,
  compatibilityEngine,
  trainingEngine,
  gridEngine,
  clusterEngine,
  store: injectedStore,
  initialState,
  loadAutosaveOnMount = true,
}: GameShellProps) {
  const store = useMemo(() => {
    if (injectedStore) return injectedStore;
    let bootState = initialState;
    if (!bootState && loadAutosaveOnMount) {
      const saved = loadAutosavedGameState();
      if (saved.ok) {
        bootState = saved.value.state;
      }
    }
    return createGameStore(engine, { initialState: bootState });
  }, [injectedStore, engine, initialState, loadAutosaveOnMount]);

  useEffect(() => {
    setActiveGameStore(store);
    return () => setActiveGameStore(null);
  }, [store]);

  const enginesBundle = useMemo(
    () => ({
      compatibility: compatibilityEngine,
      training: trainingEngine,
      grid: gridEngine,
      cluster: clusterEngine,
    }),
    [compatibilityEngine, trainingEngine, gridEngine, clusterEngine],
  );

  return (
    <GameStoreContext.Provider value={store}>
      <GameEnginesContext.Provider value={enginesBundle}>
        <GameShellInner
          IsoViewport={IsoViewport}
          ServerCutawayCanvas={ServerCutawayCanvas}
          gridEngine={gridEngine}
        />
      </GameEnginesContext.Provider>
    </GameStoreContext.Provider>
  );
}
