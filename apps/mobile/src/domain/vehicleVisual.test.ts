import { describe, expect, it } from 'vitest';
import {
  formatVehiclePlate,
  getVehicleMeta,
  resolveVehicleVisualKey
} from './vehicleVisual';

describe('vehicleVisual domain helpers', () => {
  it('maps White Swift Dzire EV to dzire photo', () => {
    expect(resolveVehicleVisualKey({ vehicleName: 'White Swift Dzire EV' })).toBe('dzire');
    expect(resolveVehicleVisualKey({ optionId: 'calm' })).toBe('dzire');
  });

  it('maps executive luxury models and comfort tier to comfort_ev', () => {
    expect(resolveVehicleVisualKey({ optionId: 'comfort' })).toBe('comfort_ev');
    expect(resolveVehicleVisualKey({ vehicleName: 'Mercedes-Benz E-Class' })).toBe('comfort_ev');
    expect(resolveVehicleVisualKey({ vehicleName: 'Tata Nexon EV' })).toBe('comfort_ev');
  });

  it('maps Fortuner SUV and calm tier to mid-tier showcase', () => {
    expect(resolveVehicleVisualKey({ optionId: 'calm' })).toBe('dzire');
    expect(resolveVehicleVisualKey({ vehicleName: 'Toyota Fortuner Legender' })).toBe('dzire');
    expect(getVehicleMeta({ optionId: 'calm' }).modelLabel).toBe('Toyota Fortuner');
    expect(getVehicleMeta({ optionId: 'comfort' }).modelLabel).toBe('Mercedes-Benz E-Class');
  });

  it('maps peer lift and hatchback models to peer_hatchback', () => {
    expect(resolveVehicleVisualKey({ optionId: 'peer' })).toBe('peer_hatchback');
    expect(resolveVehicleVisualKey({ vehicleName: 'Hyundai i20 Sportz' })).toBe('peer_hatchback');
  });

  it('formats license plates clearly and preserves custom model names', () => {
    expect(formatVehiclePlate('ts09ew615m')).toBe('TS09 EW 615M');
    expect(formatVehiclePlate('TS 09 EW 615M')).toBe('TS09 EW 615M');
    const meta = getVehicleMeta({ vehicleName: 'White Swift Dzire EV' });
    expect(meta.modelLabel).toBe('White Swift Dzire EV');
    expect(meta.key).toBe('dzire');
  });
});
