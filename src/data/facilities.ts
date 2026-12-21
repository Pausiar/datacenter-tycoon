import type {
  FacilityDefinition,
  FacilityId,
  PlaceableObjectDef,
  PlaceableObjectType,
} from '@/sim/types';

export const FACILITY_DEFINITIONS: readonly FacilityDefinition[] = [
  {
    id: 'garage',
    nameKey: 'facility.garage.name',
    descriptionKey: 'facility.garage.desc',
    areaSqm: 60,
    gridWidth: 8,
    gridHeight: 8,
    purchaseCostEur: 0,
    monthlyRentEur: 1200,
    connectivityGbps: 1,
    monthlyConnectivityEur: 120,
    baseMaxPowerKw: 10,
    powerUpgrades: [
      {
        id: 'garage_power_15kw',
        nameKey: 'facility.upgrade.garage15kw',
        targetMaxPowerKw: 15,
        costEur: 1800,
      },
    ],
    basePue: 1.42,
    passiveCoolingKw: 2.5,
    baseOverheadKw: 0.4,
    ambientTempC: 21,
    theme: 'garage',
    // Garage door entry zone kept clear at bottom-right front edge
    blockedTiles: [
      { x: 3, y: 7 },
      { x: 4, y: 7 },
    ],
  },
  {
    id: 'nave-b1',
    nameKey: 'facility.naveB1.name',
    descriptionKey: 'facility.naveB1.desc',
    areaSqm: 140,
    gridWidth: 12,
    gridHeight: 12,
    purchaseCostEur: 12000,
    monthlyRentEur: 3600,
    connectivityGbps: 10,
    monthlyConnectivityEur: 500,
    baseMaxPowerKw: 60,
    powerUpgrades: [
      {
        id: 'nave_b1_power_90kw',
        nameKey: 'facility.upgrade.naveB190kw',
        targetMaxPowerKw: 90,
        costEur: 7500,
      },
    ],
    basePue: 1.28,
    passiveCoolingKw: 6.0,
    baseOverheadKw: 1.8,
    ambientTempC: 21,
    theme: 'industrial',
    // Entrance corridor kept clear
    blockedTiles: [
      { x: 5, y: 11 },
      { x: 6, y: 11 },
    ],
  },
] as const;

export const PLACEABLE_OBJECTS: readonly PlaceableObjectDef[] = [
  {
    id: 'workbench_rack',
    nameKey: 'object.workbench_rack.name',
    descriptionKey: 'object.workbench_rack.desc',
    category: 'rack',
    priceEur: 400,
    width: 2,
    height: 1,
    wallMounted: false,
    capacityU: 4,
    allowedFacilityIds: ['garage', 'nave-b1'],
    spriteKey: 'workbench_rack',
  },
  {
    id: 'rack_12u',
    nameKey: 'object.rack_12u.name',
    descriptionKey: 'object.rack_12u.desc',
    category: 'rack',
    priceEur: 900,
    width: 1,
    height: 1,
    wallMounted: false,
    capacityU: 12,
    allowedFacilityIds: ['garage', 'nave-b1'],
    spriteKey: 'rack_12u',
  },
  {
    id: 'rack_24u',
    nameKey: 'object.rack_24u.name',
    descriptionKey: 'object.rack_24u.desc',
    category: 'rack',
    priceEur: 1800,
    width: 1,
    height: 1,
    wallMounted: false,
    capacityU: 24,
    allowedFacilityIds: ['garage', 'nave-b1'],
    spriteKey: 'rack_24u',
  },
  {
    id: 'wall_extractor',
    nameKey: 'object.wall_extractor.name',
    descriptionKey: 'object.wall_extractor.desc',
    category: 'cooling',
    priceEur: 450,
    width: 1,
    height: 1,
    wallMounted: true,
    coolingCapacityKw: 2.5,
    powerDrawKw: 0.25,
    allowedFacilityIds: ['garage', 'nave-b1'],
    spriteKey: 'wall_extractor',
  },
  {
    id: 'split_ac',
    nameKey: 'object.split_ac.name',
    descriptionKey: 'object.split_ac.desc',
    category: 'cooling',
    priceEur: 2400,
    width: 1,
    height: 1,
    wallMounted: true,
    coolingCapacityKw: 8.0,
    powerDrawKw: 2.2,
    allowedFacilityIds: ['garage', 'nave-b1'],
    spriteKey: 'split_ac',
  },
  {
    id: 'chiller_compact',
    nameKey: 'object.chiller_compact.name',
    descriptionKey: 'object.chiller_compact.desc',
    category: 'cooling',
    priceEur: 6800,
    width: 2,
    height: 1,
    wallMounted: false,
    coolingCapacityKw: 25.0,
    powerDrawKw: 5.5,
    allowedFacilityIds: ['nave-b1'],
    spriteKey: 'chiller_compact',
  },
] as const;

const FACILITY_MAP = new Map<FacilityId, FacilityDefinition>(
  FACILITY_DEFINITIONS.map((f) => [f.id, f]),
);

const PLACEABLE_MAP = new Map<PlaceableObjectType, PlaceableObjectDef>(
  PLACEABLE_OBJECTS.map((p) => [p.id, p]),
);

export function getFacilityDefById(id: FacilityId): FacilityDefinition {
  const def = FACILITY_MAP.get(id);
  if (!def) {
    throw new Error(`Unknown facility id: ${id}`);
  }
  return def;
}

export function getPlaceableById(id: PlaceableObjectType): PlaceableObjectDef | undefined {
  return PLACEABLE_MAP.get(id);
}
