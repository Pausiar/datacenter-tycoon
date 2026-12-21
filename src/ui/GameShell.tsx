import { useEffect, useMemo, useRef, type ComponentType } from 'react';
import type { StoreApi, UseBoundStore } from 'zustand';
import type { IsoViewportProps, RenderOverlayMode, ServerCutawayCanvasProps, TileCoord } from '@/render';
import { loadAutosavedGameState } from '@/save/storage';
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
  gridEngine?: Pick<GridEngine, 'canPlaceObject'>;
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
  const overlayMode = useGameStore((s) => s.overlayMode);

  const stepSimulation = useGameStore((s) => s.stepSimulation);
  const setSpeed = useGameStore((s) => s.setSpeed);
  const closeModal = useGameStore((s) => s.closeModal);
  const setBuildMode = useGameStore((s) => s.setBuildMode);
  const rotateBuildObject = useGameStore((s) => s.rotateBuildObject);
  const selectWorldItem = useGameStore((s) => s.selectWorldItem);
  const dispatchAction = useGameStore((s) => s.dispatchAction);
  const openServerAssembly = useGameStore((s) => s.openServerAssembly);

  const prevSpeedRef = useRef<1 | 2 | 4>(1);
  useEffect(() => {
    if (speed !== 0) {
      prevSpeedRef.current = speed;
    }
  }, [speed]);

  // Simulation tick loop
  useEffect(() => {
    if (speed === 0) return;
    const intervalMs = GAME_SPEED_TICK_MS[speed];
    const timer = window.setInterval(() => {
      stepSimulation(1);
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [speed, stepSimulation]);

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
        if (buildMode) {
          e.preventDefault();
          rotateBuildObject();
        }
      } else if (e.key === 'Escape') {
        if (activeModal !== 'none') {
          closeModal();
        } else if (buildMode) {
          setBuildMode(false);
        } else if (selectedItemId) {
          selectWorldItem(null, null);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    speed,
    setSpeed,
    buildMode,
    rotateBuildObject,
    activeModal,
    closeModal,
    setBuildMode,
    selectedItemId,
    selectWorldItem,
  ]);

  const viewportOverlay: RenderOverlayMode = buildMode
    ? 'build'
    : overlayMode === 'thermal'
      ? 'thermal'
      : 'none';
  const showPowerOverlay = !buildMode && overlayMode === 'power';

  const handleTileClick = (tile: TileCoord) => {
    if (!buildMode) return;
    if (buildTool === 'place' && selectedBuildObject) {
      dispatchAction({
        type: 'PLACE_OBJECT',
        facilityId: game.activeFacilityId,
        objectType: selectedBuildObject,
        gridX: tile.x,
        gridY: tile.y,
        rotation: buildRotation,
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

    selectWorldItem(itemId, rackId);
    if (!buildMode && rackId) {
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
              buildObjectType={buildMode && buildTool === 'place' ? selectedBuildObject : null}
              buildRotation={buildRotation}
              demolishMode={buildMode && buildTool === 'demolish'}
              canPlaceObject={gridEngine?.canPlaceObject}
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
        <ServerAssemblyModal ServerCutawayCanvas={ServerCutawayCanvas} />
      )}
      {activeModal === 'hardware' && <HardwarePanel />}
      {activeModal === 'ai' && <AIProjectsPanel />}
      {activeModal === 'datasets' && <DatasetsPanel />}
      {activeModal === 'clients' && <ClientsPanel />}
      {activeModal === 'market' && <MarketPanel />}
      {activeModal === 'finance' && <FinancePanel />}
      {activeModal === 'facilities' && <FacilitiesPanel />}
      {activeModal === 'settings' && <SettingsModal />}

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
