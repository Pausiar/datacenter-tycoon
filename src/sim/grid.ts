import { getFacilityDefById, getPlaceableById } from '@/data/facilities';
import { computeCloneRackQuote, getModelInferenceVramGb } from './availability';
import { getRackUsedUnits, getServerRackUnits } from './cluster';
import {
  createServerInstanceRecord,
  evaluateServerBuild,
  getSpecPartList,
} from './compatibility';
import type { GridEngine, GridPlacementCheck } from './contracts';
import { roundTo } from './notifications';
import { stepFacilityPhysics } from './physics';
import { hasResearch } from './research';
import type {
  ActionResult,
  FacilityId,
  GameState,
  GridItem,
  GridRotation,
  PlaceableObjectType,
  RackInstance,
  RackObjectType,
  ServerInferenceAssignment,
  ServerInstance,
} from './types';

export function getEffectiveFootprint(
  width: number,
  height: number,
  rotation: GridRotation = 0,
): { width: number; height: number } {
  if (rotation === 90 || rotation === 270) {
    return { width: height, height: width };
  }
  return { width, height };
}

export function isWallAdjacent(
  x: number,
  y: number,
  width: number,
  height: number,
  gridWidth: number,
  gridHeight: number,
): boolean {
  return x === 0 || y === 0 || x + width === gridWidth || y + height === gridHeight;
}

function rectsOverlap(
  ax: number,
  ay: number,
  aw: number,
  ah: number,
  bx: number,
  by: number,
  bw: number,
  bh: number,
): boolean {
  return ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;
}

function checkTileFootprint(
  state: GameState,
  facilityId: FacilityId,
  gridX: number,
  gridY: number,
  width: number,
  height: number,
  rotation: GridRotation,
  wallMounted: boolean,
  ignoreItemId?: string,
): GridPlacementCheck {
  const facility = state.facilities[facilityId];
  if (!facility || !facility.unlocked) {
    return { ok: false, reasonCode: 'error.facilityLocked' };
  }

  if (!Number.isInteger(gridX) || !Number.isInteger(gridY)) {
    return { ok: false, reasonCode: 'error.outOfBounds' };
  }

  const facDef = getFacilityDefById(facilityId);
  const fp = getEffectiveFootprint(width, height, rotation);

  if (
    gridX < 0 ||
    gridY < 0 ||
    gridX + fp.width > facDef.gridWidth ||
    gridY + fp.height > facDef.gridHeight
  ) {
    return { ok: false, reasonCode: 'error.outOfBounds' };
  }

  if (
    wallMounted &&
    !isWallAdjacent(gridX, gridY, fp.width, fp.height, facDef.gridWidth, facDef.gridHeight)
  ) {
    return { ok: false, reasonCode: 'error.wallRequired' };
  }

  for (const blocked of facDef.blockedTiles) {
    if (rectsOverlap(gridX, gridY, fp.width, fp.height, blocked.x, blocked.y, 1, 1)) {
      return { ok: false, reasonCode: 'error.tileBlocked' };
    }
  }

  for (const existing of facility.gridItems) {
    if (ignoreItemId && existing.id === ignoreItemId) continue;
    const efp = getEffectiveFootprint(existing.width, existing.height, existing.rotation);
    if (rectsOverlap(gridX, gridY, fp.width, fp.height, existing.gridX, existing.gridY, efp.width, efp.height)) {
      return { ok: false, reasonCode: 'error.tileOccupied' };
    }
  }

  return { ok: true };
}

export function canPlaceObject(
  state: GameState,
  facilityId: FacilityId,
  objectType: PlaceableObjectType,
  gridX: number,
  gridY: number,
  rotation: GridRotation = 0,
): GridPlacementCheck {
  const facility = state.facilities[facilityId];
  if (!facility || !facility.unlocked) {
    return { ok: false, reasonCode: 'error.facilityLocked' };
  }

  const def = getPlaceableById(objectType);
  if (!def || !def.allowedFacilityIds.includes(facilityId)) {
    return { ok: false, reasonCode: 'error.objectNotAllowed' };
  }

  if (def.requiresResearchId && !hasResearch(state, def.requiresResearchId)) {
    return { ok: false, reasonCode: 'error.researchLocked' };
  }

  return checkTileFootprint(
    state,
    facilityId,
    gridX,
    gridY,
    def.width,
    def.height,
    rotation,
    def.wallMounted,
  );
}

export function placeObject(
  state: GameState,
  facilityId: FacilityId,
  objectType: PlaceableObjectType,
  gridX: number,
  gridY: number,
  rotation: GridRotation = 0,
): ActionResult {
  const check = canPlaceObject(state, facilityId, objectType, gridX, gridY, rotation);
  if (!check.ok) {
    return { state, ok: false, errorCode: check.reasonCode ?? 'error.objectNotAllowed' };
  }

  const def = getPlaceableById(objectType)!;
  if (def.priceEur > 0 && state.economy.balanceEur < def.priceEur) {
    return { state, ok: false, errorCode: 'error.insufficientFunds' };
  }

  const itemId = `item_${state.nextIds.gridItem}`;
  let rackId: string | undefined;
  let nextRackCounter = state.nextIds.rack;
  let nextRacks = state.racks;

  if (def.category === 'rack') {
    rackId = `rack_${state.nextIds.rack}`;
    const rackLabelPrefix = getRackLabelPrefix(objectType);
    const newRack: RackInstance = {
      id: rackId,
      facilityId,
      objectType: objectType as RackObjectType,
      label: `${rackLabelPrefix} #${state.nextIds.rack}`,
      gridX,
      gridY,
      capacityU: def.capacityU ?? 12,
      serverIds: [],
    };
    nextRacks = [...state.racks, newRack];
    nextRackCounter += 1;
  }

  const newItem: GridItem = {
    id: itemId,
    facilityId,
    objectType,
    gridX,
    gridY,
    width: def.width,
    height: def.height,
    rotation,
    wallMounted: def.wallMounted,
    fixed: false,
    ...(rackId ? { rackId } : {}),
  };

  const facility = state.facilities[facilityId];
  const nextState: GameState = {
    ...state,
    facilities: {
      ...state.facilities,
      [facilityId]: {
        ...facility,
        gridItems: [...facility.gridItems, newItem],
      },
    },
    racks: nextRacks,
    economy: {
      ...state.economy,
      balanceEur: roundTo(state.economy.balanceEur - def.priceEur, 2),
      dayAccumulator: {
        ...state.economy.dayAccumulator,
        capexEur: roundTo(state.economy.dayAccumulator.capexEur + def.priceEur, 2),
      },
      lifetimeExpensesEur: roundTo(state.economy.lifetimeExpensesEur + def.priceEur, 2),
    },
    nextIds: {
      ...state.nextIds,
      gridItem: state.nextIds.gridItem + 1,
      rack: nextRackCounter,
    },
  };

  return { state: nextState, ok: true };
}

export function removeObject(
  state: GameState,
  facilityId: FacilityId,
  itemId: string,
): ActionResult {
  const facility = state.facilities[facilityId];
  if (!facility || !facility.unlocked) {
    return { state, ok: false, errorCode: 'error.facilityLocked' };
  }

  const item = facility.gridItems.find((g) => g.id === itemId);
  if (!item) {
    return { state, ok: false, errorCode: 'error.objectNotAllowed' };
  }

  if (item.fixed) {
    return { state, ok: false, errorCode: 'error.objectFixed' };
  }

  let nextRacks = state.racks;
  if (item.rackId) {
    const rack = state.racks.find((r) => r.id === item.rackId);
    if (rack && rack.serverIds.length > 0) {
      return { state, ok: false, errorCode: 'error.rackNotEmpty' };
    }
    nextRacks = state.racks.filter((r) => r.id !== item.rackId);
  }

  const def = getPlaceableById(item.objectType as PlaceableObjectType);
  const refundEur = def
    ? roundTo(def.priceEur * state.economy.hardwareResaleFactor, 2)
    : 0;

  const nextState: GameState = {
    ...state,
    facilities: {
      ...state.facilities,
      [facilityId]: {
        ...facility,
        gridItems: facility.gridItems.filter((g) => g.id !== itemId),
      },
    },
    racks: nextRacks,
    economy: {
      ...state.economy,
      balanceEur: roundTo(state.economy.balanceEur + refundEur, 2),
      dayAccumulator: {
        ...state.economy.dayAccumulator,
        hardwareSalesEur: roundTo(state.economy.dayAccumulator.hardwareSalesEur + refundEur, 2),
      },
      lifetimeRevenueEur: roundTo(state.economy.lifetimeRevenueEur + refundEur, 2),
    },
  };

  return { state: nextState, ok: true };
}

export function rotateObject(
  state: GameState,
  facilityId: FacilityId,
  itemId: string,
  rotation: GridRotation,
): ActionResult {
  const facility = state.facilities[facilityId];
  if (!facility || !facility.unlocked) {
    return { state, ok: false, errorCode: 'error.facilityLocked' };
  }

  const item = facility.gridItems.find((g) => g.id === itemId);
  if (!item) {
    return { state, ok: false, errorCode: 'error.objectNotAllowed' };
  }

  if (item.fixed) {
    return { state, ok: false, errorCode: 'error.objectFixed' };
  }

  const check = checkTileFootprint(
    state,
    facilityId,
    item.gridX,
    item.gridY,
    item.width,
    item.height,
    rotation,
    item.wallMounted,
    item.id,
  );
  if (!check.ok) {
    return { state, ok: false, errorCode: check.reasonCode ?? 'error.tileOccupied' };
  }

  const nextState: GameState = {
    ...state,
    facilities: {
      ...state.facilities,
      [facilityId]: {
        ...facility,
        gridItems: facility.gridItems.map((g) =>
          g.id === itemId ? { ...g, rotation } : g,
        ),
      },
    },
  };

  return { state: nextState, ok: true };
}

export function canMoveObject(
  state: GameState,
  facilityId: FacilityId,
  itemId: string,
  gridX: number,
  gridY: number,
  rotation?: GridRotation,
): GridPlacementCheck {
  const facility = state.facilities[facilityId];
  if (!facility || !facility.unlocked) {
    return { ok: false, reasonCode: 'error.facilityLocked' };
  }

  const item = facility.gridItems.find((g) => g.id === itemId);
  if (!item) {
    return { ok: false, reasonCode: 'error.objectNotAllowed' };
  }

  if (item.fixed) {
    return { ok: false, reasonCode: 'error.objectFixed' };
  }

  const targetRotation = rotation ?? item.rotation;
  return checkTileFootprint(
    state,
    facilityId,
    gridX,
    gridY,
    item.width,
    item.height,
    targetRotation,
    item.wallMounted,
    item.id,
  );
}

export function moveObject(
  state: GameState,
  facilityId: FacilityId,
  itemId: string,
  gridX: number,
  gridY: number,
  rotation?: GridRotation,
): ActionResult {
  const check = canMoveObject(state, facilityId, itemId, gridX, gridY, rotation);
  if (!check.ok) {
    return { state, ok: false, errorCode: check.reasonCode ?? 'error.tileOccupied' };
  }

  const facility = state.facilities[facilityId];
  const item = facility.gridItems.find((g) => g.id === itemId)!;
  const targetRotation = rotation ?? item.rotation;

  const nextRacks = item.rackId
    ? state.racks.map((r) => (r.id === item.rackId ? { ...r, gridX, gridY } : r))
    : state.racks;

  const nextState: GameState = {
    ...state,
    facilities: {
      ...state.facilities,
      [facilityId]: {
        ...facility,
        gridItems: facility.gridItems.map((g) =>
          g.id === itemId ? { ...g, gridX, gridY, rotation: targetRotation } : g,
        ),
      },
    },
    racks: nextRacks,
  };

  return { state: nextState, ok: true };
}

export function findFreeFloorTile(
  state: GameState,
  facilityId: FacilityId,
  width: number = 1,
  height: number = 1,
): { x: number; y: number } | null {
  const facility = state.facilities[facilityId];
  if (!facility || !facility.unlocked) return null;

  const facDef = getFacilityDefById(facilityId);
  for (let y = 0; y <= facDef.gridHeight - height; y++) {
    for (let x = 0; x <= facDef.gridWidth - width; x++) {
      const check = checkTileFootprint(state, facilityId, x, y, width, height, 0, false);
      if (check.ok) {
        return { x, y };
      }
    }
  }
  return null;
}

export function ensureFloorStandForServer(
  state: GameState,
  facilityId: FacilityId,
  requiredUnits: number = 2,
  excludeRackId?: string,
): { state: GameState; rackId: string | null; ok: boolean; errorCode?: string } {
  const facility = state.facilities[facilityId];
  if (!facility || !facility.unlocked) {
    return { state, rackId: null, ok: false, errorCode: 'error.facilityLocked' };
  }

  const freeTile = findFreeFloorTile(state, facilityId, 1, 1);
  if (freeTile) {
    const rackId = `rack_${state.nextIds.rack}`;
    const placed = placeObject(state, facilityId, 'floor_stand', freeTile.x, freeTile.y, 0);
    if (placed.ok) {
      return { state: placed.state, rackId, ok: true };
    }
  }

  const existingStand = state.racks.find(
    (r) =>
      r.facilityId === facilityId &&
      r.objectType === 'floor_stand' &&
      r.id !== excludeRackId &&
      canRackFitServer(state, r.id, facilityId, requiredUnits),
  );
  if (existingStand) {
    return { state, rackId: existingStand.id, ok: true };
  }

  return { state, rackId: null, ok: false, errorCode: 'error.noFreeFloorTile' };
}

export function canRackFitServer(
  state: GameState,
  rackId: string,
  facilityId: FacilityId,
  requiredUnits: number,
): boolean {
  const facility = state.facilities[facilityId];
  if (!facility || !facility.unlocked) return false;
  const rack = state.racks.find((r) => r.id === rackId && r.facilityId === facilityId);
  if (!rack) return false;
  return getRackUsedUnits(state, rackId) + requiredUnits <= rack.capacityU;
}

export function mountServerToRack(
  state: GameState,
  serverId: string,
  rackId: string,
): ActionResult {
  const server = state.servers.find((s) => s.id === serverId);
  const rack = state.racks.find((r) => r.id === rackId);
  if (!server || !rack) {
    return { state, ok: false, errorCode: 'error.invalidRack' };
  }

  if (server.rackId === rackId) {
    return { state, ok: true };
  }

  const requiredUnits = getServerRackUnits(server.spec);
  if (!canRackFitServer(state, rackId, rack.facilityId, requiredUnits)) {
    return { state, ok: false, errorCode: 'error.invalidRack' };
  }

  const oldRackId = server.rackId;
  const nextRacks = state.racks.map((r) => {
    if (r.id === oldRackId) {
      return { ...r, serverIds: r.serverIds.filter((id) => id !== serverId) };
    }
    if (r.id === rackId) {
      return { ...r, serverIds: [...r.serverIds, serverId] };
    }
    return r;
  });

  const nextServers = state.servers.map((s) =>
    s.id === serverId ? { ...s, rackId, facilityId: rack.facilityId } : s,
  );

  return {
    state: {
      ...state,
      racks: nextRacks,
      servers: nextServers,
    },
    ok: true,
  };
}

function getRackLabelPrefix(objectType: PlaceableObjectType): string {
  switch (objectType) {
    case 'floor_stand':
      return 'Suelo';
    case 'workbench_rack':
      return 'Banco';
    case 'rack_12u':
      return 'Rack 12U';
    case 'rack_24u':
      return 'Rack 24U';
    case 'rack_42u':
      return 'Rack 42U';
    case 'rack_48u_hd':
      return 'Rack 48U HD';
    default:
      return 'Rack';
  }
}

function consumeInventoryParts(
  inventory: Record<string, number>,
  needed: Record<string, number>,
): Record<string, number> {
  const nextInventory = { ...inventory };
  for (const [componentId, quantity] of Object.entries(needed)) {
    const owned = nextInventory[componentId] ?? 0;
    const left = owned - quantity;
    if (left > 0) {
      nextInventory[componentId] = left;
    } else {
      delete nextInventory[componentId];
    }
  }
  return nextInventory;
}

function copyPublishedInferenceAssignments(
  state: GameState,
  sourceAssignments: ServerInferenceAssignment[],
  serverVramGb: number,
): ServerInferenceAssignment[] {
  const copied: ServerInferenceAssignment[] = [];
  let usedVramGb = 0;

  for (const assignment of sourceAssignments) {
    const model = state.models.find((m) => m.id === assignment.modelId);
    if (!model || model.status !== 'published') continue;

    const vramGb = getModelInferenceVramGb(state, model.size);
    if (usedVramGb + vramGb > serverVramGb) continue;

    copied.push({
      modelId: model.id,
      vramGb,
      weightPct: assignment.weightPct,
    });
    usedVramGb += vramGb;
  }

  return copied;
}

export function cloneRack(
  state: GameState,
  sourceRackId: string,
  targetFacilityId: FacilityId,
  gridX: number,
  gridY: number,
  rotation: GridRotation,
  buyMissingParts: boolean,
  copyInferenceAssignments: boolean = false,
): ActionResult {
  const sourceRack = state.racks.find((r) => r.id === sourceRackId);
  if (!sourceRack) {
    return { state, ok: false, errorCode: 'error.invalidRack' };
  }

  const quote = computeCloneRackQuote(state, sourceRackId, targetFacilityId, buyMissingParts);
  if (!quote.ok) {
    return {
      state,
      ok: false,
      errorCode: quote.blockingReasonCode ?? 'error.invalidRack',
    };
  }

  const rackObjectType = sourceRack.objectType as PlaceableObjectType;
  const placement = canPlaceObject(
    state,
    targetFacilityId,
    rackObjectType,
    gridX,
    gridY,
    rotation,
  );
  if (!placement.ok) {
    return { state, ok: false, errorCode: placement.reasonCode ?? 'error.objectNotAllowed' };
  }

  const def = getPlaceableById(rackObjectType);
  if (!def || def.category !== 'rack') {
    return { state, ok: false, errorCode: 'error.objectNotAllowed' };
  }

  const sourceServers = sourceRack.serverIds
    .map((id) => state.servers.find((s) => s.id === id))
    .filter((s): s is NonNullable<typeof s> => Boolean(s));

  const needed: Record<string, number> = {};
  for (const server of sourceServers) {
    for (const entry of getSpecPartList(server.spec)) {
      needed[entry.componentId] = (needed[entry.componentId] ?? 0) + entry.quantity;
    }
  }

  const nextInventory = consumeInventoryParts(state.inventory, needed);
  const itemId = `item_${state.nextIds.gridItem}`;
  const rackId = `rack_${state.nextIds.rack}`;
  const rackLabel = `${getRackLabelPrefix(rackObjectType)} #${state.nextIds.rack}`;

  const newRack: RackInstance = {
    id: rackId,
    facilityId: targetFacilityId,
    objectType: sourceRack.objectType,
    label: rackLabel,
    gridX,
    gridY,
    capacityU: def.capacityU ?? sourceRack.capacityU,
    serverIds: [],
  };

  const newItem: GridItem = {
    id: itemId,
    facilityId: targetFacilityId,
    objectType: rackObjectType,
    gridX,
    gridY,
    width: def.width,
    height: def.height,
    rotation,
    wallMounted: def.wallMounted,
    fixed: false,
    rackId,
  };

  let nextServerCounter = state.nextIds.server;
  const clonedServers: ServerInstance[] = [];
  const clonedServerIds: string[] = [];
  let nextModels = state.models;

  for (const source of sourceServers) {
    const evalResult = evaluateServerBuild(source.spec);
    if (!evalResult.valid) {
      return { state, ok: false, errorCode: 'error.invalidBuild' };
    }

    const serverId = `srv_${nextServerCounter}`;
    nextServerCounter += 1;
    const cloned = createServerInstanceRecord({
      id: serverId,
      name: `${source.name} copy`,
      templateId: source.templateId,
      facilityId: targetFacilityId,
      rackId,
      spec: source.spec,
      stats: evalResult.stats,
      createdAtDay: state.clock.day,
    });

    if (copyInferenceAssignments) {
      const copied = copyPublishedInferenceAssignments(
        state,
        source.inferenceAssignments ?? [],
        cloned.stats.vramGb,
      );
      if (copied.length > 0) {
        cloned.workload = 'inference';
        cloned.inferenceAssignments = copied;
        cloned.assignedProjectId = copied[0]?.modelId ?? null;
        nextModels = nextModels.map((model) =>
          copied.some((a) => a.modelId === model.id)
            ? {
                ...model,
                assignedInferenceServerIds: model.assignedInferenceServerIds.includes(serverId)
                  ? model.assignedInferenceServerIds
                  : [...model.assignedInferenceServerIds, serverId],
              }
            : model,
        );
      }
    }

    clonedServers.push(cloned);
    clonedServerIds.push(serverId);
  }

  newRack.serverIds = clonedServerIds;

  const targetFacility = state.facilities[targetFacilityId];
  let nextState: GameState = {
    ...state,
    facilities: {
      ...state.facilities,
      [targetFacilityId]: {
        ...targetFacility,
        gridItems: [...targetFacility.gridItems, newItem],
      },
    },
    racks: [...state.racks, newRack],
    servers: [...state.servers, ...clonedServers],
    models: nextModels,
    inventory: nextInventory,
    economy: {
      ...state.economy,
      balanceEur: roundTo(state.economy.balanceEur - quote.totalCostEur, 2),
      dayAccumulator: {
        ...state.economy.dayAccumulator,
        capexEur: roundTo(state.economy.dayAccumulator.capexEur + quote.totalCostEur, 2),
      },
      lifetimeExpensesEur: roundTo(state.economy.lifetimeExpensesEur + quote.totalCostEur, 2),
    },
    nextIds: {
      ...state.nextIds,
      gridItem: state.nextIds.gridItem + 1,
      rack: state.nextIds.rack + 1,
      server: nextServerCounter,
    },
    flags: {
      ...state.flags,
      firstServerBuilt: clonedServers.length > 0 ? true : state.flags.firstServerBuilt,
    },
  };

  nextState = stepFacilityPhysics(nextState, targetFacilityId).state;
  return { state: nextState, ok: true };
}

export function unmountServerFromRack(state: GameState, serverId: string): ActionResult {
  const server = state.servers.find((s) => s.id === serverId);
  if (!server) {
    return { state, ok: false, errorCode: 'error.invalidRack' };
  }

  const nextRacks = state.racks.map((r) =>
    r.id === server.rackId
      ? { ...r, serverIds: r.serverIds.filter((id) => id !== serverId) }
      : r,
  );

  return {
    state: {
      ...state,
      racks: nextRacks,
    },
    ok: true,
  };
}

export const gridEngine: GridEngine = {
  canPlaceObject,
  placeObject,
  removeObject,
  rotateObject,
  canMoveObject,
};
