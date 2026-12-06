export type VehicleVisualKey = 'dzire' | 'comfort_ev' | 'peer_hatchback';

export interface VehicleMeta {
  key: VehicleVisualKey;
  modelLabel: string;
  bodyStyle: string;
  colorHint: string;
}

const VEHICLE_META_MAP: Record<VehicleVisualKey, VehicleMeta> = {
  dzire: {
    key: 'dzire',
    modelLabel: 'Toyota Fortuner',
    bodyStyle: 'Luxury SUV',
    colorHint: 'Pearl White'
  },
  comfort_ev: {
    key: 'comfort_ev',
    modelLabel: 'Mercedes-Benz E-Class',
    bodyStyle: 'Executive Sedan',
    colorHint: 'Obsidian Silver'
  },
  peer_hatchback: {
    key: 'peer_hatchback',
    modelLabel: 'Verified Hatchback',
    bodyStyle: '5-Door City Car',
    colorHint: 'Metallic Silver'
  }
};

/**
 * Resolves which bundled studio vehicle photo matches a ride tier or matched captain vehicle string.
 */
export function resolveVehicleVisualKey(input: {
  optionId?: string;
  vehicleName?: string;
}): VehicleVisualKey {
  const name = (input.vehicleName ?? '').trim().toLowerCase();

  if (/(fortuner|legender|suv|innova|dzire|amaze|aura|etios|verito)/.test(name)) {
    return 'dzire';
  }
  if (/(mercedes|benz|e-class|s-class|maybach|ev|electric|nexon|tigorev|atos|city|comfort|executive)/.test(name)) {
    return 'comfort_ev';
  }
  if (/(hatch|i20|baleno|altroz|polo|glanza|swift|peer|pool)/.test(name)) {
    return 'peer_hatchback';
  }

  if (input.optionId === 'comfort') return 'comfort_ev';
  if (input.optionId === 'peer' || input.optionId === 'pool') return 'peer_hatchback';
  return 'dzire';
}

export function getVehicleMeta(input: {
  optionId?: string;
  vehicleName?: string;
}): VehicleMeta {
  const key = resolveVehicleVisualKey(input);
  const base = VEHICLE_META_MAP[key];
  const customName = input.vehicleName?.trim();
  if (!customName) return base;
  return {
    ...base,
    modelLabel: customName
  };
}

/**
 * Normalizes spacing/casing on an Indian vehicle registration plate (e.g. "ts09ew615m" -> "TS09 EW 615M").
 */
export function formatVehiclePlate(rawPlate: string | undefined): string {
  const clean = (rawPlate ?? '').trim().toUpperCase().replace(/\s+/g, ' ');
  if (!clean) return 'TS 09 HW 2026';
  const compact = clean.replace(/\s+/g, '');
  const indianPattern = /^([A-Z]{2}\d{2})([A-Z]{1,3})(\d{3,4}[A-Z]?)$/;
  const match = indianPattern.exec(compact);
  if (match) {
    return `${match[1]} ${match[2]} ${match[3]}`;
  }
  return clean;
}
