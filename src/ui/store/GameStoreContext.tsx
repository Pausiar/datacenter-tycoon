import { createContext, useContext } from 'react';
import { useStore, type StoreApi, type UseBoundStore } from 'zustand';
import type {
  ClusterEngine,
  CompatibilityEngine,
  GridEngine,
  TrainingEngine,
} from '@/sim/contracts';
import type { GameStore } from './useGameStore';

export interface GameEnginesBundle {
  compatibility?: CompatibilityEngine;
  training?: Partial<
    Pick<
      TrainingEngine,
      'estimateModelQuality' | 'getActiveTrainingEtaTicks' | 'getPhaseForProgress'
    >
  >;
  grid?: Pick<GridEngine, 'canPlaceObject'>;
  cluster?: Pick<
    ClusterEngine,
    'buildClusterGroups' | 'getRackUsedUnits' | 'getServerRackUnits'
  >;
}

let activeStoreSingleton: UseBoundStore<StoreApi<GameStore>> | null = null;

export function setActiveGameStore(store: UseBoundStore<StoreApi<GameStore>> | null): void {
  activeStoreSingleton = store;
}

export function getActiveGameStore(): UseBoundStore<StoreApi<GameStore>> | null {
  return activeStoreSingleton;
}

export const GameStoreContext = createContext<UseBoundStore<StoreApi<GameStore>> | null>(null);
export const GameEnginesContext = createContext<GameEnginesBundle>({});

export function useGameStore<T = GameStore>(
  selector?: (state: GameStore) => T,
): T {
  const ctxStore = useContext(GameStoreContext);
  const store = ctxStore ?? activeStoreSingleton;
  if (!store) {
    throw new Error('useGameStore must be used inside <GameShell /> or after setActiveGameStore().');
  }
  const effectiveSelector = selector ?? ((state: GameStore) => state as unknown as T);
  return useStore(store, effectiveSelector);
}

export function useGameEngines(): GameEnginesBundle {
  return useContext(GameEnginesContext);
}
