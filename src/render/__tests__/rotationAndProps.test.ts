import { afterEach, describe, expect, it } from 'vitest';
import { createInitialGameState } from '@/sim/initialState';
import type { GridItem, GridObjectType, GridRotation, RackInstance, ServerInstance } from '@/sim/types';
import { getFacilityCharacters } from '../characters';
import {
  renderHvacAnimations,
  renderPlaceableAnimations,
  renderRackServersAndLeds,
} from '../effects';
import { getRotatedFootprint } from '../isoMath';
import {
  SpriteCache,
  getObjectSpriteCacheKey,
  getPlaceableSpriteDimensions,
} from '../sprites';

const ROTATIONS: readonly GridRotation[] = [0, 90, 180, 270] as const;

interface RecordedCanvas {
  width: number;
  height: number;
  ops: string[];
  getContext: (kind: string) => Record<string, unknown>;
}

function createMockContext(ops: string[]): Record<string, unknown> {
  let fillStyle = '';
  let strokeStyle = '';
  let lineWidth = 1;
  return {
    imageSmoothingEnabled: true,
    get fillStyle() {
      return fillStyle;
    },
    set fillStyle(v: string) {
      fillStyle = String(v);
    },
    get strokeStyle() {
      return strokeStyle;
    },
    set strokeStyle(v: string) {
      strokeStyle = String(v);
    },
    get lineWidth() {
      return lineWidth;
    },
    set lineWidth(v: number) {
      lineWidth = Number(v);
    },
    setLineDash(d: number[]) {
      ops.push(`dash:${d.join(',')}`);
    },
    save() {
      ops.push('save');
    },
    restore() {
      ops.push('restore');
    },
    translate(x: number, y: number) {
      ops.push(`tr:${Math.round(x)},${Math.round(y)}`);
    },
    scale(x: number, y: number) {
      ops.push(`sc:${x.toFixed(2)},${y.toFixed(2)}`);
    },
    rotate(a: number) {
      ops.push(`rot:${a.toFixed(3)}`);
    },
    beginPath() {
      ops.push('begin');
    },
    closePath() {
      ops.push('close');
    },
    moveTo(x: number, y: number) {
      ops.push(`M:${Math.round(x)},${Math.round(y)}`);
    },
    lineTo(x: number, y: number) {
      ops.push(`L:${Math.round(x)},${Math.round(y)}`);
    },
    fill() {
      ops.push(`fill:${fillStyle}`);
    },
    stroke() {
      ops.push(`stroke:${strokeStyle}:${lineWidth}`);
    },
    fillRect(x: number, y: number, w: number, h: number) {
      ops.push(`rect:${Math.round(x)},${Math.round(y)},${Math.round(w)},${Math.round(h)}:${fillStyle}`);
    },
    arc(x: number, y: number, r: number) {
      ops.push(`arc:${Math.round(x)},${Math.round(y)},${Math.round(r)}:${fillStyle}`);
    },
    ellipse(x: number, y: number, rx: number, ry: number) {
      ops.push(`ell:${Math.round(x)},${Math.round(y)},${rx},${ry}:${fillStyle}`);
    },
    drawImage() {
      ops.push('img');
    },
  };
}

function installMockDocument(): void {
  const doc = {
    createElement(tag: string): RecordedCanvas {
      if (tag !== 'canvas') {
        throw new Error(`Unexpected tag: ${tag}`);
      }
      const ops: string[] = [];
      const ctx = createMockContext(ops);
      return {
        width: 0,
        height: 0,
        ops,
        getContext: () => ctx,
      };
    },
  };
  (globalThis as unknown as { document?: unknown }).document = doc;
}

afterEach(() => {
  delete (globalThis as unknown as { document?: unknown }).document;
});

function makeDummyServer(id: string, rackId: string, rackUnits = 0): ServerInstance {
  return {
    id,
    name: id,
    templateId: null,
    facilityId: 'garage',
    rackId,
    spec: {
      chassisId: null,
      motherboardId: null,
      cpuId: null,
      cpuCount: 1,
      ramId: null,
      ramCount: 1,
      gpuId: null,
      gpuCount: 0,
      storageId: null,
      storageCount: 1,
      psuId: null,
      psuCount: 1,
      coolingId: null,
      networkId: null,
    },
    stats: {
      computeTflops: 10,
      vramGb: 16,
      ramGb: 32,
      storageTb: 1,
      storageReadGbps: 3,
      networkGbps: 1,
      idleWatts: 80,
      loadWatts: 300,
      estimatedLoadTempC: 45,
      coolingHeadroomWatts: 100,
      psuHeadroomRatio: 1.5,
      buildCostEur: 1200,
      rackUnits,
    },
    workload: 'inference',
    assignedProjectId: null,
    inferenceAssignments: [],
    wear: 0,
    status: 'ok',
    createdAtDay: 1,
  };
}

describe('v0.3 4-way isometric rotation & movable props', () => {
  it('generates 4 distinct sprite cache keys across 0/90/180/270 for every placeable object', () => {
    const allTypes: GridObjectType[] = [
      'floor_stand',
      'workbench_rack',
      'rack_12u',
      'rack_24u',
      'rack_42u',
      'rack_48u_hd',
      'ups_basic',
      'ups_industrial',
      'ups_megawatt_bank',
      'chiller_compact',
      'liquid_cooling_unit',
      'cdu_cooling_unit',
      'wall_extractor',
      'split_ac',
      'founder_desk',
      'sofa_rug',
      'cardboard_boxes',
      'electrical_panel',
      'office_glass',
    ];

    for (const objectType of allTypes) {
      const keys = ROTATIONS.map((rot) => getObjectSpriteCacheKey(objectType, rot));
      expect(new Set(keys).size, `${objectType} keys should all be unique`).toBe(4);
      expect(keys).toEqual([
        `${objectType}:r0${objectType === 'office_glass' ? ':3x2' : ''}`,
        `${objectType}:r90${objectType === 'office_glass' ? ':3x2' : ''}`,
        `${objectType}:r180${objectType === 'office_glass' ? ':3x2' : ''}`,
        `${objectType}:r270${objectType === 'office_glass' ? ':3x2' : ''}`,
      ]);
    }
  });

  it('caches 4 distinct canvases with distinct draw commands for 1x1 and 2x1 objects', () => {
    installMockDocument();
    const cache = new SpriteCache();

    const rotatedTypes: GridObjectType[] = [
      'rack_12u',
      'rack_24u',
      'rack_42u',
      'rack_48u_hd',
      'floor_stand',
      'ups_basic',
      'ups_industrial',
      'ups_megawatt_bank',
      'workbench_rack',
      'chiller_compact',
      'liquid_cooling_unit',
      'cdu_cooling_unit',
      'wall_extractor',
      'split_ac',
      'electrical_panel',
      'founder_desk',
      'sofa_rug',
      'cardboard_boxes',
    ];

    for (const objectType of rotatedTypes) {
      const sprites = ROTATIONS.map((rot) => cache.getObjectSprite(objectType, rot));
      expect(sprites.every(Boolean), `${objectType} should produce sprites`).toBe(true);
      // Distinct cached canvas references
      const canvases = new Set(sprites.map((s) => s!.canvas));
      expect(canvases.size, `${objectType} should cache 4 distinct canvases`).toBe(4);
      // Distinct rendered draw command sequences (actually different pixels!)
      const signatures = new Set(
        sprites.map((s) => (s!.canvas as unknown as RecordedCanvas).ops.join('|')),
      );
      expect(signatures.size, `${objectType} should draw 4 distinct orientations`).toBe(4);
    }

    expect(cache.getObjectCacheSize()).toBe(rotatedTypes.length * 4);
  });

  it('swaps footprint dimensions and anchors properly for rotated founder_desk and sofa_rug', () => {
    const desk0 = getPlaceableSpriteDimensions('founder_desk', 0);
    const desk90 = getPlaceableSpriteDimensions('founder_desk', 90);
    const desk180 = getPlaceableSpriteDimensions('founder_desk', 180);
    const desk270 = getPlaceableSpriteDimensions('founder_desk', 270);

    expect(desk0.anchorX).not.toBe(desk90.anchorX);
    expect(desk180).toEqual(desk0);
    expect(desk270).toEqual(desk90);

    expect(getRotatedFootprint(2, 1, 0)).toEqual({ w: 2, h: 1 });
    expect(getRotatedFootprint(2, 1, 90)).toEqual({ w: 1, h: 2 });
    expect(getRotatedFootprint(2, 1, 180)).toEqual({ w: 2, h: 1 });
    expect(getRotatedFootprint(2, 1, 270)).toEqual({ w: 1, h: 2 });

    const sofa0 = getPlaceableSpriteDimensions('sofa_rug', 0);
    const sofa90 = getPlaceableSpriteDimensions('sofa_rug', 90);
    expect(sofa0.anchorX).not.toBe(sofa90.anchorX);
    expect(sofa0.width).toBe(sofa90.width);
    expect(sofa0.height).toBe(sofa90.height);
  });

  it('defines low-profile floor_stand dimensions distinct from rack_12u', () => {
    const floorStand = getPlaceableSpriteDimensions('floor_stand', 0);
    const rack12u = getPlaceableSpriteDimensions('rack_12u', 0);
    expect(floorStand.height).toBeLessThan(rack12u.height);
    expect(floorStand.anchorX).toBeGreaterThan(0);
    expect(floorStand.anchorY).toBeGreaterThan(0);
  });

  it('includes sofa_rug and cardboard_boxes as movable gridItems in initial garage', () => {
    const state = createInitialGameState();
    const garage = state.facilities.garage;
    const sofa = garage.gridItems.find((i) => i.objectType === 'sofa_rug');
    const boxes = garage.gridItems.find((i) => i.objectType === 'cardboard_boxes');
    const desk = garage.gridItems.find((i) => i.objectType === 'founder_desk');

    expect(sofa).toBeDefined();
    expect(sofa?.fixed).toBe(false);
    expect(sofa?.width).toBe(2);
    expect(sofa?.height).toBe(1);

    expect(boxes).toBeDefined();
    expect(boxes?.fixed).toBe(false);
    expect(boxes?.width).toBe(1);
    expect(boxes?.height).toBe(1);

    expect(desk?.fixed).toBe(false);
  });

  it('switches founder pose to idle when founder_desk is removed and inspects floor_stand', () => {
    const state = createInitialGameState();
    const garageWithoutDesk = {
      ...state.facilities.garage,
      gridItems: state.facilities.garage.gridItems.filter((i) => i.objectType !== 'founder_desk'),
    };
    const chars = getFacilityCharacters(garageWithoutDesk, false, 1000, []);
    expect(chars[0].role).toBe('founder');
    expect(chars[0].pose).toBe('idle');

    const onlyFloorStand = {
      ...garageWithoutDesk,
      gridItems: [
        {
          id: 'fs_1',
          facilityId: 'garage' as const,
          objectType: 'floor_stand' as const,
          gridX: 4,
          gridY: 4,
          width: 1,
          height: 1,
          rotation: 0 as const,
          wallMounted: false,
          fixed: false,
          rackId: 'rack_fs',
        },
      ],
    };
    const inspectChars = getFacilityCharacters(onlyFloorStand, false, 10500, []);
    expect(inspectChars[0].pose).toBe('inspecting');
    expect(inspectChars[0].posX).toBeCloseTo(4.5, 1);
    expect(inspectChars[0].posY).toBeCloseTo(5.42, 1);
  });

  it('draws distinct effect coordinates across 4 rotations for racks, floor_stand, HVAC, and UPS', () => {
    const state = createInitialGameState();
    const facility = state.facilities.garage;

    const recordEffect = (fn: (ctx: CanvasRenderingContext2D) => void): string => {
      const ops: string[] = [];
      fn(createMockContext(ops) as unknown as CanvasRenderingContext2D);
      return ops.join('|');
    };

    const rack: RackInstance = {
      id: 'r_test',
      facilityId: 'garage',
      objectType: 'rack_12u',
      label: 'Rack Test',
      gridX: 2,
      gridY: 2,
      capacityU: 12,
      serverIds: ['srv_1'],
    };
    const srv = makeDummyServer('srv_1', 'r_test', 2);

    const rackSigs = ROTATIONS.map((rotation) => {
      const item: GridItem = {
        id: 'i_r',
        facilityId: 'garage',
        objectType: 'rack_12u',
        gridX: 2,
        gridY: 2,
        width: 1,
        height: 1,
        rotation,
        wallMounted: false,
        fixed: false,
        rackId: rack.id,
      };
      return recordEffect((ctx) => renderRackServersAndLeds(ctx, item, rack, [srv], 200, 200, 1, 1000));
    });
    expect(new Set(rackSigs).size).toBe(4);

    const standRack: RackInstance = { ...rack, objectType: 'floor_stand', capacityU: 4 };
    const tower = makeDummyServer('srv_t', 'r_test', 0);
    const standSigs = ROTATIONS.map((rotation) => {
      const item: GridItem = {
        id: 'i_fs',
        facilityId: 'garage',
        objectType: 'floor_stand',
        gridX: 2,
        gridY: 2,
        width: 1,
        height: 1,
        rotation,
        wallMounted: false,
        fixed: false,
        rackId: standRack.id,
      };
      return recordEffect((ctx) =>
        renderRackServersAndLeds(ctx, item, standRack, [tower], 200, 200, 1, 1000),
      );
    });
    expect(new Set(standSigs).size).toBe(4);

    const upsSigs = ROTATIONS.map((rotation) => {
      const item: GridItem = {
        id: 'i_u',
        facilityId: 'garage',
        objectType: 'ups_basic',
        gridX: 2,
        gridY: 2,
        width: 1,
        height: 1,
        rotation,
        wallMounted: false,
        fixed: false,
      };
      return recordEffect((ctx) => renderPlaceableAnimations(ctx, item, 200, 200, 1, 1000, facility));
    });
    expect(new Set(upsSigs).size).toBe(4);

    const fanSigs = ROTATIONS.map((rotation) => {
      const item: GridItem = {
        id: 'i_f',
        facilityId: 'garage',
        objectType: 'wall_extractor',
        gridX: 0,
        gridY: 2,
        width: 1,
        height: 1,
        rotation,
        wallMounted: true,
        fixed: false,
      };
      return recordEffect((ctx) => renderHvacAnimations(ctx, item, 200, 200, 1, 1000, 0.7));
    });
    expect(new Set(fanSigs).size).toBe(4);
  });
});
