import { describe, expect, it } from 'vitest';
import { createInitialGameState } from '@/sim/initialState';
import type { GridItem } from '@/sim/types';
import {
  CHARACTER_METRICS,
  getFacilityCharacters,
  isItemInFrontOfPoint,
} from '../characters';

describe('characters', () => {
  it('uses adult pixel heights proportioned against furniture and racks', () => {
    const deskHeightPx = 28; // founder_desk desktop z=28
    const workbenchTopPx = 32; // workbench_rack anti-static mat z=32
    const rack12uPx = 44;
    const rack24uBodyPx = 68;
    const panelTopPx = 66;

    const founderRatioDesk = CHARACTER_METRICS.founderHeightPx / deskHeightPx;
    expect(founderRatioDesk).toBeGreaterThanOrEqual(1.4);
    expect(founderRatioDesk).toBeLessThanOrEqual(1.7);

    expect(CHARACTER_METRICS.founderHeightPx).toBeGreaterThanOrEqual(36);
    expect(CHARACTER_METRICS.founderHeightPx).toBeLessThanOrEqual(46);
    expect(CHARACTER_METRICS.technicianHeightPx).toBeGreaterThanOrEqual(36);
    expect(CHARACTER_METRICS.technicianHeightPx).toBeLessThanOrEqual(46);

    expect(CHARACTER_METRICS.founderHeightPx / workbenchTopPx).toBeGreaterThanOrEqual(1.35);
    expect(CHARACTER_METRICS.founderHeightPx / rack12uPx).toBeCloseTo(1.02, 1);
    expect(CHARACTER_METRICS.technicianHeightPx / rack24uBodyPx).toBeGreaterThanOrEqual(0.65);
    expect(CHARACTER_METRICS.technicianHeightPx / panelTopPx).toBeGreaterThanOrEqual(0.68);
  });

  it('cycles founder through desk work, walking, and rack inspection in garage', () => {
    const state = createInitialGameState();
    const garage = state.facilities.garage;

    const atDesk = getFacilityCharacters(garage, false, 1000);
    expect(atDesk).toHaveLength(1);
    expect(atDesk[0].role).toBe('founder');
    expect(atDesk[0].pose).toBe('working_desk');
    expect(atDesk[0].backFacing).toBe(true);

    const walkingToRack = getFacilityCharacters(garage, false, 6800);
    expect(walkingToRack[0].pose).toBe('walking');
    expect(walkingToRack[0].flipX).toBe(true);

    const inspecting = getFacilityCharacters(garage, true, 10500);
    expect(inspecting[0].pose).toBe('inspecting');
    expect(inspecting[0].hasAlert).toBe(true);

    const walkingBack = getFacilityCharacters(garage, false, 14500);
    expect(walkingBack[0].pose).toBe('walking');
    expect(walkingBack[0].flipX).toBe(false);
  });

  it('spawns both founder and hard-hat technician inside nave-b1', () => {
    const state = createInitialGameState();
    const nave = state.facilities['nave-b1'];

    const chars = getFacilityCharacters(nave, false, 1000);
    expect(chars).toHaveLength(2);
    expect(chars.map((c) => c.role)).toEqual(['founder', 'technician']);

    for (const c of chars) {
      expect(c.posX).toBeGreaterThanOrEqual(0);
      expect(c.posX).toBeLessThan(12);
      expect(c.posY).toBeGreaterThanOrEqual(0);
      expect(c.posY).toBeLessThan(12);
    }
  });

  it('depth-sorts characters in front of back furniture and behind foreground racks', () => {
    const desk: GridItem = {
      id: 'desk',
      facilityId: 'garage',
      objectType: 'founder_desk',
      gridX: 5,
      gridY: 1,
      width: 2,
      height: 1,
      rotation: 0,
      wallMounted: false,
      fixed: true,
    };
    const fgRack: GridItem = {
      id: 'fg_rack',
      facilityId: 'garage',
      objectType: 'rack_24u',
      gridX: 3,
      gridY: 3,
      width: 1,
      height: 1,
      rotation: 0,
      wallMounted: false,
      fixed: false,
    };
    const office: GridItem = {
      id: 'office',
      facilityId: 'nave-b1',
      objectType: 'office_glass',
      gridX: 9,
      gridY: 0,
      width: 3,
      height: 2,
      rotation: 0,
      wallMounted: false,
      fixed: true,
    };
    const panel: GridItem = {
      id: 'panel',
      facilityId: 'garage',
      objectType: 'electrical_panel',
      gridX: 0,
      gridY: 3,
      width: 1,
      height: 1,
      rotation: 0,
      wallMounted: true,
      fixed: true,
    };

    // Standing in front of desk on rug -> NOT occluded by desk
    expect(isItemInFrontOfPoint(desk, 5.92, 2.36)).toBe(false);
    // Standing behind desk -> occluded by desk
    expect(isItemInFrontOfPoint(desk, 5.92, 0.8)).toBe(true);
    // Walking along aisle behind foreground rack -> occluded by foreground rack
    expect(isItemInFrontOfPoint(fgRack, 3.5, 2.4)).toBe(true);
    // Standing outside glass office door -> NOT occluded by office_glass
    expect(isItemInFrontOfPoint(office, 9.85, 2.45)).toBe(false);
    // Wall-mounted panel never occludes floor characters
    expect(isItemInFrontOfPoint(panel, 0.5, 3.5)).toBe(false);
  });
});
