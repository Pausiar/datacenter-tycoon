import { describe, expect, it } from 'vitest';
import { getFacilityDefById } from '@/data/facilities';
import { createInitialGameState } from '@/sim/initialState';
import type { ActiveGameEvent } from '@/sim/types';
import { getFacilityCharacters } from '../characters';
import { getFacilityEventVisuals } from '../effects';
import { getPlaceableSpriteDimensions } from '../sprites';

describe('etapa 2 render features', () => {
  it('computes valid dimensions for new Etapa 2 placeable sprites', () => {
    const rack12 = getPlaceableSpriteDimensions('rack_12u', 0);
    const rack24 = getPlaceableSpriteDimensions('rack_24u', 0);
    const rack42 = getPlaceableSpriteDimensions('rack_42u', 0);
    expect(rack42.height).toBeGreaterThan(rack24.height);
    expect(rack24.height).toBeGreaterThan(rack12.height);
    expect(rack42.anchorX).toBeGreaterThan(0);
    expect(rack42.anchorY).toBeGreaterThan(0);

    const upsBasic = getPlaceableSpriteDimensions('ups_basic', 0);
    expect(upsBasic.width).toBeGreaterThan(60);
    expect(upsBasic.height).toBeGreaterThan(80);
    expect(upsBasic.height).toBeLessThan(rack24.height);

    const upsInd0 = getPlaceableSpriteDimensions('ups_industrial', 0);
    const upsInd90 = getPlaceableSpriteDimensions('ups_industrial', 90);
    expect(upsInd0.width).toBeGreaterThan(upsBasic.width);
    expect(upsInd0.height).toBeGreaterThan(upsBasic.height);
    expect(upsInd90.anchorX).not.toBe(upsInd0.anchorX);

    const lcu0 = getPlaceableSpriteDimensions('liquid_cooling_unit', 0);
    const lcu90 = getPlaceableSpriteDimensions('liquid_cooling_unit', 90);
    expect(lcu0.width).toBeGreaterThan(upsBasic.width);
    expect(lcu0.height).toBeGreaterThan(upsInd0.height);
    expect(lcu90.anchorX).not.toBe(lcu0.anchorX);
  });

  it('has corporate office-c facility ready with valid preview characters', () => {
    const state = createInitialGameState();
    const officeDef = getFacilityDefById('office-c');
    expect(officeDef.theme).toBe('corporate');
    expect(officeDef.areaSqm).toBe(180);
    expect(officeDef.baseMaxPowerKw).toBe(120);

    const preview = getFacilityCharacters(state.facilities['office-c'], false, 1500);
    expect(preview.length).toBeGreaterThanOrEqual(2);
    expect(preview.some((c) => c.role === 'founder')).toBe(true);
    expect(preview.some((c) => c.role === 'researcher')).toBe(true);
  });

  it('resolves event visual flags for power outage (UPS vs unprotected), heatwave, and cyber attack', () => {
    const state = createInitialGameState();
    const garage = state.facilities.garage;

    const makeEvent = (
      kind: ActiveGameEvent['kind'],
      targetFacilityId?: ActiveGameEvent['targetFacilityId'],
    ): ActiveGameEvent => ({
      id: `evt_${kind}`,
      kind,
      severity: 'danger',
      titleKey: `event.${kind}.title`,
      descriptionKey: `event.${kind}.desc`,
      targetFacilityId,
      startedAtDay: 6,
      remainingTicks: 72,
      resolved: false,
      chosenOptionId: null,
      choices: [],
    });

    // Clear state
    expect(getFacilityEventVisuals([], garage)).toEqual({
      hasPowerOutage: false,
      upsBacked: false,
      hasHeatwave: false,
      hasCyberAttack: false,
    });

    // Unprotected power outage
    garage.telemetry.totalPowerKw = 8;
    garage.telemetry.upsBackupKw = 0;
    const unprotected = getFacilityEventVisuals([makeEvent('power_outage', 'garage')], garage);
    expect(unprotected.hasPowerOutage).toBe(true);
    expect(unprotected.upsBacked).toBe(false);

    // UPS-backed outage
    garage.telemetry.upsBackupKw = 15;
    const backed = getFacilityEventVisuals([makeEvent('power_outage', 'garage')], garage);
    expect(backed.hasPowerOutage).toBe(true);
    expect(backed.upsBacked).toBe(true);

    // Outage scoped to another facility does not dim garage
    const otherRoom = getFacilityEventVisuals([makeEvent('power_outage', 'office-c')], garage);
    expect(otherRoom.hasPowerOutage).toBe(false);

    // Heatwave and cyber attack active simultaneously
    const multi = getFacilityEventVisuals(
      [makeEvent('heatwave'), makeEvent('cyber_attack')],
      garage,
    );
    expect(multi.hasHeatwave).toBe(true);
    expect(multi.hasCyberAttack).toBe(true);
  });
});
