import { create, type StoreApi, type UseBoundStore } from 'zustand';
import { setLocale as setGlobalLocale } from '@/i18n';
import { autosaveGameState, exportSaveJson, importSaveJson } from '@/save/storage';
import type { SimEngineApi } from '@/sim/contracts';
import { createInitialGameState } from '@/sim/initialState';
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
  | 'staff'
  | 'research'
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
  | 'staff'
  | 'research'
  | 'event'
  | 'market'
  | 'finance'
  | 'settings'
  | 'tutorial';

export type BuildToolMode = 'select' | 'place' | 'move' | 'demolish';

export type OverlayMode = 'none' | 'thermal' | 'power';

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
  selectedGridItemId: string | null;
  movingItemId: string | null;
  selectedRackId: string | null;
  lastErrorCode: string | null;
  toasts: ToastMessage[];
  overlayMode: OverlayMode;
  activeSection: NavSectionId | null;
  lastSavedAtIso: string | null;
  selectedModelId: string | null;
  assemblyTemplateId: string | null;
  editingServerId: string | null;
  tutorialOpen: boolean;
  inspectedEventId: string | null;
  cloningRackId: string | null;
  cloneCopyInference: boolean;
}

export interface GameStoreActions {
  dispatchAction: (action: GameAction) => boolean;
  stepSimulation: (ticks?: number) => void;
  setSpeed: (speed: GameSpeed) => void;
  openModal: (modal: ModalId) => void;
  closeModal: () => void;
  openEventModal: (eventId?: string | null) => void;
  openTutorial: () => void;
  closeTutorial: (markCompleted?: boolean) => void;
  setBuildMode: (enabled: boolean) => void;
  setBuildTool: (tool: BuildToolMode) => void;
  setSelectedBuildObject: (obj: PlaceableObjectType | null) => void;
  setMovingItemId: (itemId: string | null) => void;
  setSelectedGridItemId: (itemId: string | null) => void;
  rotateBuildObject: () => void;
  selectWorldItem: (itemId: string | null, rackId: string | null) => void;
  switchFacility: (facilityId: FacilityId) => void;
  setLocale: (locale: GameLocale) => void;
  saveNow: () => boolean;
  flushAutosave: () => boolean;
  loadFromSaveState: (state: GameState) => void;
  resetGame: (companyName?: string) => void;
  dismissToast: (id: string) => void;
  setOverlayMode: (mode: OverlayMode) => void;
  setActiveSection: (section: NavSectionId | null) => void;
  setSelectedModelId: (modelId: string | null) => void;
  openServerAssembly: (templateId?: string | null) => void;
  openEditServerModal: (serverId: string | null) => void;
  pushToast: (
    code: string,
    severity: ToastMessage['severity'],
    params?: Record<string, string | number>,
  ) => void;
  startNewGame: (companyName?: string) => void;
  loadGame: (state: GameState) => void;
  dispatch: (action: GameAction) => boolean;
  tick: (ticks?: number) => void;
  selectEntity: (itemId: string | null, rackId: string | null) => void;
  exportSave: () => string;
  importSave: (rawJson: string) => { ok: true } | { ok: false; error: string };
  startCloningRack: (rackId: string) => void;
  cancelCloningRack: () => void;
  setCloneCopyInference: (v: boolean) => void;
}

export type GameStore = GameStoreState & GameStoreActions;

export const GAME_SPEED_TICK_MS: Record<GameSpeed, number> = {
  0: 0,
  1: 500,
  2: 250,
  4: 110,
};

const AUTOSAVE_EVERY_TICKS = 36; // Every 6 game hours
const MAX_TOASTS = 5;

const SECTION_TO_MODAL: Partial<Record<NavSectionId, ModalId>> = {
  facilities: 'facilities',
  hardware: 'hardware',
  ai: 'ai',
  datasets: 'datasets',
  clients: 'clients',
  staff: 'staff',
  research: 'research',
  market: 'market',
  finance: 'finance',
};

const MODAL_TO_SECTION: Partial<Record<ModalId, NavSectionId>> = {
  facilities: 'facilities',
  hardware: 'hardware',
  server_assembly: 'hardware',
  ai: 'ai',
  datasets: 'datasets',
  clients: 'clients',
  staff: 'staff',
  research: 'research',
  market: 'market',
  finance: 'finance',
};

function nextRotation(rot: GridRotation): GridRotation {
  if (rot === 0) return 90;
  if (rot === 90) return 180;
  if (rot === 180) return 270;
  return 0;
}

let toastSeq = 1;
function makeToast(
  code: string,
  severity: ToastMessage['severity'],
  params?: Record<string, string | number>,
): ToastMessage {
  return {
    id: `toast_${toastSeq++}_${Date.now()}`,
    code,
    params,
    severity,
    createdAtMs: Date.now(),
  };
}

function appendToast(list: ToastMessage[], toast: ToastMessage): ToastMessage[] {
  const next = [...list, toast];
  if (next.length > MAX_TOASTS) {
    return next.slice(next.length - MAX_TOASTS);
  }
  return next;
}

function collectNewNotificationToasts(
  prevState: GameState,
  nextState: GameState,
  existingToasts: ToastMessage[],
): ToastMessage[] {
  const prevIds = new Set(prevState.notifications.map((n) => n.id));
  const added = nextState.notifications.filter((n) => !prevIds.has(n.id));
  if (added.length === 0) return existingToasts;

  let toasts = existingToasts;
  for (const notif of added.slice(-3)) {
    toasts = appendToast(toasts, makeToast(notif.code, notif.severity, notif.params));
  }
  return toasts;
}

export interface CreateGameStoreOptions {
  initialState?: GameState;
  autosaveEnabled?: boolean;
  autosaveEveryTicks?: number;
}

export function createGameStore(
  engine: SimEngineApi,
  options: CreateGameStoreOptions = {},
): UseBoundStore<StoreApi<GameStore>> {
  const initialGame = options.initialState ?? createInitialGameState();
  const autosaveEnabled = options.autosaveEnabled ?? true;
  const autosaveEveryTicks = options.autosaveEveryTicks ?? AUTOSAVE_EVERY_TICKS;
  setGlobalLocale(initialGame.locale);

  let ticksSinceSave = 0;

  return create<GameStore>((set, get) => {
    const persistState = (state: GameState): boolean => {
      if (!autosaveEnabled) return false;
      const result = autosaveGameState(state);
      if (result.ok) {
        ticksSinceSave = 0;
        set({ lastSavedAtIso: new Date().toISOString() });
        return true;
      }
      return false;
    };

    const runAction = (action: GameAction): boolean => {
      const prev = get();
      const result = engine.applyAction(prev.game, action);
      if (!result.ok) {
        const errorCode = result.errorCode ?? 'error.invalidBuild';
        set({
          lastErrorCode: errorCode,
          toasts: appendToast(
            prev.toasts,
            makeToast(errorCode, 'danger', result.errorParams),
          ),
        });
        return false;
      }

      if (action.type === 'SET_LOCALE') {
        setGlobalLocale(action.locale);
      }

      let nextToasts = collectNewNotificationToasts(prev.game, result.state, prev.toasts);
      if (action.type === 'BUY_DATASET') {
        nextToasts = appendToast(nextToasts, makeToast('common.owned', 'success'));
      }

      const nextSelectedModelId =
        action.type === 'START_TRAINING'
          ? result.state.models[result.state.models.length - 1]?.id ?? prev.selectedModelId
          : action.type === 'PUBLISH_MODEL'
            ? action.modelId
            : action.type === 'DISCARD_MODEL' && prev.selectedModelId === action.modelId
              ? result.state.models[0]?.id ?? null
              : prev.selectedModelId;

      const clearedRemovedSelection =
        action.type === 'REMOVE_OBJECT' &&
        (prev.selectedItemId === action.itemId || prev.selectedGridItemId === action.itemId);

      set({
        game: result.state,
        lastErrorCode: null,
        toasts: nextToasts,
        selectedModelId: nextSelectedModelId,
        ...(clearedRemovedSelection
          ? { selectedItemId: null, selectedGridItemId: null, selectedRackId: null, movingItemId: null }
          : {}),
      });

      if (
        action.type === 'BUY_FACILITY' ||
        action.type === 'PUBLISH_MODEL' ||
        action.type === 'ASSEMBLE_SERVER' ||
        action.type === 'SET_LOCALE' ||
        action.type === 'MOVE_SERVER_TO_RACK' ||
        action.type === 'DISASSEMBLE_SERVER' ||
        action.type === 'MODIFY_SERVER_PARTS' ||
        action.type === 'STRIP_SERVER_PART' ||
        action.type === 'DISCARD_MODEL' ||
        action.type === 'REASSIGN_CONTRACT_MODEL' ||
        action.type === 'MOVE_OBJECT' ||
        action.type === 'ROTATE_OBJECT' ||
        action.type === 'REMOVE_OBJECT' ||
        action.type === 'TAKE_LOAN' ||
        action.type === 'REPAY_LOAN_EARLY' ||
        action.type === 'SET_TUTORIAL_COMPLETED' ||
        action.type === 'HIRE_EMPLOYEE' ||
        action.type === 'FIRE_EMPLOYEE' ||
        action.type === 'START_RESEARCH' ||
        action.type === 'RESOLVE_EVENT' ||
        action.type === 'SET_EVENTS_ENABLED' ||
        action.type === 'GENERATE_SYNTHETIC_DATASET'
      ) {
        persistState(result.state);
      }

      return true;
    };

    const runStep = (ticks: number = 1): void => {
      const safeTicks = Math.max(1, Math.floor(ticks));
      const prev = get();
      const nextGame =
        safeTicks === 1 ? engine.stepTick(prev.game) : engine.stepTicks(prev.game, safeTicks);
      ticksSinceSave += safeTicks;
      const nextToasts = collectNewNotificationToasts(prev.game, nextGame, prev.toasts);

      set({
        game: nextGame,
        toasts: nextToasts,
      });

      if (autosaveEnabled && ticksSinceSave >= autosaveEveryTicks) {
        persistState(nextGame);
      }
    };

    const applyLoadedState = (loaded: GameState): void => {
      setGlobalLocale(loaded.locale);
      ticksSinceSave = 0;
      set({
        game: loaded,
        speed: 0,
        activeModal: 'none',
        activeSection: null,
        buildMode: false,
        buildTool: 'select',
        selectedBuildObject: null,
        selectedItemId: null,
        selectedGridItemId: null,
        movingItemId: null,
        selectedRackId: null,
        lastErrorCode: null,
        selectedModelId: loaded.models[0]?.id ?? null,
        assemblyTemplateId: null,
        editingServerId: null,
        tutorialOpen: false,
        inspectedEventId: null,
        cloningRackId: null,
        cloneCopyInference: false,
      });
    };

    const runReset = (companyName?: string): void => {
      const fresh = createInitialGameState({
        companyName,
        locale: get().game.locale,
      });
      applyLoadedState(fresh);
      persistState(fresh);
    };

    return {
      game: initialGame,
      speed: 1,
      activeModal: 'none',
      buildMode: false,
      buildTool: 'select',
      selectedBuildObject: null,
      buildRotation: 0,
      selectedItemId: null,
      selectedGridItemId: null,
      movingItemId: null,
      selectedRackId: null,
      lastErrorCode: null,
      toasts: [],
      overlayMode: 'none',
      activeSection: null,
      lastSavedAtIso: null,
      selectedModelId: initialGame.models[0]?.id ?? null,
      assemblyTemplateId: null,
      editingServerId: null,
      tutorialOpen: false,
      inspectedEventId: null,
      cloningRackId: null,
      cloneCopyInference: false,

      dispatchAction: runAction,
      dispatch: runAction,
      stepSimulation: runStep,
      tick: runStep,

      setSpeed: (speed) => set({ speed }),

      openModal: (modal) =>
        set((prev) => ({
          activeModal: modal,
          activeSection: MODAL_TO_SECTION[modal] ?? prev.activeSection,
          buildMode: modal === 'none' ? prev.buildMode : false,
          movingItemId: modal === 'none' ? prev.movingItemId : null,
          editingServerId: modal === 'server_assembly' ? prev.editingServerId : null,
        })),

      closeModal: () =>
        set({
          activeModal: 'none',
          activeSection: get().buildMode ? 'build' : null,
          assemblyTemplateId: null,
          editingServerId: null,
          inspectedEventId: null,
        }),

      openEventModal: (eventId = null) =>
        set((prev) => ({
          activeModal: 'event',
          inspectedEventId:
            eventId ??
            prev.game.events.pendingModalEventId ??
            prev.game.events.activeEvents.find((e) => !e.resolved)?.id ??
            null,
          buildMode: false,
          movingItemId: null,
        })),

      openTutorial: () =>
        set({
          tutorialOpen: true,
        }),

      closeTutorial: (markCompleted = false) => {
        set({ tutorialOpen: false });
        if (markCompleted) {
          runAction({ type: 'SET_TUTORIAL_COMPLETED', completed: true });
        }
      },

      setActiveSection: (section) => {
        if (section === null) {
          set({ activeSection: null, activeModal: 'none', buildMode: false, movingItemId: null });
          return;
        }
        if (section === 'build') {
          const nextBuild = !get().buildMode;
          set({
            buildMode: nextBuild,
            activeSection: nextBuild ? 'build' : null,
            activeModal: 'none',
            buildTool: nextBuild ? 'place' : 'select',
            movingItemId: nextBuild ? get().movingItemId : null,
            selectedBuildObject: nextBuild ? get().selectedBuildObject ?? 'rack_12u' : null,
          });
          return;
        }
        const modal = SECTION_TO_MODAL[section] ?? 'none';
        const isSame = get().activeModal === modal;
        set({
          activeModal: isSame ? 'none' : modal,
          activeSection: isSame ? null : section,
          buildMode: false,
          movingItemId: null,
          editingServerId: null,
        });
      },

      setBuildMode: (enabled) =>
        set((prev) => ({
          buildMode: enabled,
          activeSection: enabled ? 'build' : prev.activeSection === 'build' ? null : prev.activeSection,
          activeModal: enabled ? 'none' : prev.activeModal,
          buildTool: enabled ? (prev.buildTool === 'select' ? 'place' : prev.buildTool) : 'select',
          movingItemId: enabled ? prev.movingItemId : null,
          selectedBuildObject: enabled ? prev.selectedBuildObject ?? 'rack_12u' : null,
        })),

      setBuildTool: (tool) =>
        set((prev) => ({
          buildTool: tool,
          buildMode: true,
          movingItemId: tool === 'move' ? prev.movingItemId : null,
          selectedBuildObject: tool === 'place' ? prev.selectedBuildObject ?? 'rack_12u' : null,
        })),

      setSelectedBuildObject: (obj) =>
        set({
          selectedBuildObject: obj,
          buildTool: obj ? 'place' : 'select',
          buildMode: true,
          movingItemId: null,
        }),

      setMovingItemId: (itemId) =>
        set((prev) => {
          if (!itemId) {
            return {
              movingItemId: null,
              buildTool: prev.buildTool === 'move' ? 'select' : prev.buildTool,
            };
          }
          const fac = prev.game.facilities[prev.game.activeFacilityId];
          const item = fac?.gridItems.find((g) => g.id === itemId);
          return {
            buildMode: true,
            activeSection: 'build',
            activeModal: 'none',
            buildTool: 'move',
            movingItemId: itemId,
            selectedItemId: itemId,
            selectedGridItemId: itemId,
            selectedRackId: item?.rackId ?? null,
            buildRotation: item ? item.rotation : prev.buildRotation,
          };
        }),

      setSelectedGridItemId: (itemId) =>
        set((prev) => {
          if (!itemId) {
            return {
              selectedItemId: null,
              selectedGridItemId: null,
              selectedRackId: null,
            };
          }
          const fac = prev.game.facilities[prev.game.activeFacilityId];
          const item = fac?.gridItems.find((g) => g.id === itemId);
          return {
            selectedItemId: itemId,
            selectedGridItemId: itemId,
            selectedRackId: item?.rackId ?? null,
          };
        }),

      rotateBuildObject: () =>
        set((prev) => ({
          buildRotation: nextRotation(prev.buildRotation),
        })),

      selectWorldItem: (itemId, rackId) =>
        set({
          selectedItemId: itemId,
          selectedGridItemId: itemId,
          selectedRackId: rackId,
        }),

      selectEntity: (itemId, rackId) =>
        set({
          selectedItemId: itemId,
          selectedGridItemId: itemId,
          selectedRackId: rackId,
        }),

      switchFacility: (facilityId) => {
        runAction({ type: 'SWITCH_FACILITY', facilityId });
      },

      setLocale: (locale) => {
        const ok = runAction({ type: 'SET_LOCALE', locale });
        if (!ok) {
          setGlobalLocale(locale);
          set((prev) => ({ game: { ...prev.game, locale } }));
        }
      },

      setOverlayMode: (mode) => set({ overlayMode: mode }),

      setSelectedModelId: (modelId) => set({ selectedModelId: modelId }),

      openServerAssembly: (templateId = null) =>
        set({
          activeModal: 'server_assembly',
          activeSection: 'hardware',
          buildMode: false,
          movingItemId: null,
          assemblyTemplateId: templateId,
          editingServerId: null,
        }),

      openEditServerModal: (serverId) =>
        set({
          activeModal: serverId ? 'server_assembly' : 'none',
          activeSection: serverId ? 'hardware' : null,
          buildMode: false,
          movingItemId: null,
          assemblyTemplateId: null,
          editingServerId: serverId,
        }),

      saveNow: () => {
        const ok = persistState(get().game);
        set((prev) => ({
          toasts: appendToast(
            prev.toasts,
            makeToast(ok ? 'settings.saveSuccess' : 'error.invalidBuild', ok ? 'success' : 'danger'),
          ),
        }));
        return ok;
      },

      flushAutosave: () => {
        if (!autosaveEnabled) return false;
        const result = autosaveGameState(get().game);
        if (result.ok) {
          ticksSinceSave = 0;
          return true;
        }
        return false;
      },

      loadFromSaveState: applyLoadedState,
      loadGame: applyLoadedState,

      resetGame: runReset,
      startNewGame: runReset,

      dismissToast: (id) =>
        set((prev) => ({
          toasts: prev.toasts.filter((item) => item.id !== id),
        })),

      pushToast: (code, severity, params) =>
        set((prev) => ({
          toasts: appendToast(prev.toasts, makeToast(code, severity, params)),
        })),

      exportSave: () => exportSaveJson(get().game, true),

      importSave: (rawJson) => {
        const res = importSaveJson(rawJson);
        if (!res.ok) {
          return { ok: false, error: res.error };
        }
        applyLoadedState(res.value.state);
        persistState(res.value.state);
        set((prev) => ({
          toasts: appendToast(prev.toasts, makeToast('settings.importSuccess', 'success')),
        }));
        return { ok: true };
      },

      startCloningRack: (rackId) =>
        set({
          cloningRackId: rackId,
          cloneCopyInference: false,
          buildMode: true,
          activeSection: 'build',
          activeModal: 'none',
          buildTool: 'place',
          movingItemId: null,
          selectedRackId: rackId,
        }),

      cancelCloningRack: () =>
        set({
          cloningRackId: null,
          cloneCopyInference: false,
        }),

      setCloneCopyInference: (v) => set({ cloneCopyInference: v }),
    };
  });
}
