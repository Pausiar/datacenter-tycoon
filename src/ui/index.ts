import type {
  FacilityId,
  GameAction,
  GameLocale,
  GameState,
  GridRotation,
  PlaceableObjectType,
} from '@/sim/types';

export type GameSpeed = 0 | 1 | 2 | 4;

export type NavSectionId =
  | 'facilities'
  | 'build'
  | 'hardware'
  | 'ai'
  | 'datasets'
  | 'clients'
  | 'market'
  | 'finance';

export type ModalId =
  | 'none'
  | 'facilities'
  | 'hardware'
  | 'server_assembly'
  | 'ai'
  | 'datasets'
  | 'clients'
  | 'market'
  | 'finance'
  | 'settings';

export type BuildToolMode = 'select' | 'place' | 'demolish';

export interface ToastMessage {
  id: string;
  code: string;
  params?: Record<string, string | number>;
  severity: 'info' | 'success' | 'warning' | 'danger';
  createdAtMs: number;
}

export interface GameStoreState {
  game: GameState;
  speed: GameSpeed;
  activeModal: ModalId;
  buildMode: boolean;
  buildTool: BuildToolMode;
  selectedBuildObject: PlaceableObjectType | null;
  buildRotation: GridRotation;
  selectedItemId: string | null;
  selectedRackId: string | null;
  lastErrorCode: string | null;
  toasts: ToastMessage[];
}

export interface GameStoreActions {
  dispatchAction: (action: GameAction) => boolean;
  stepSimulation: (ticks?: number) => void;
  setSpeed: (speed: GameSpeed) => void;
  openModal: (modal: ModalId) => void;
  closeModal: () => void;
  setBuildMode: (enabled: boolean) => void;
  setBuildTool: (tool: BuildToolMode) => void;
  setSelectedBuildObject: (obj: PlaceableObjectType | null) => void;
  rotateBuildObject: () => void;
  selectWorldItem: (itemId: string | null, rackId: string | null) => void;
  switchFacility: (facilityId: FacilityId) => void;
  setLocale: (locale: GameLocale) => void;
  saveNow: () => boolean;
  loadFromSaveState: (state: GameState) => void;
  resetGame: (companyName?: string) => void;
  dismissToast: (id: string) => void;
}

export type GameStore = GameStoreState & GameStoreActions;

export const GAME_SPEED_TICK_MS: Record<Exclude<GameSpeed, 0>, number> = {
  1: 200,
  2: 100,
  4: 50,
};
