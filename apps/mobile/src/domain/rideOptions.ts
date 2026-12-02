import { GeoPointSchema } from '@herway/shared';
import type { GeoPoint } from '@herway/shared';

export type RideOption = {
  id: string;
  title: string;
  detail: string;
  price: number;
  eta: number;
};

export function parseRidePoint(lat: string | undefined, lon: string | undefined): GeoPoint | null {
  if (!lat?.trim() || !lon?.trim()) return null;
  const parsed = GeoPointSchema.safeParse({ lat: Number(lat), lng: Number(lon) });
  return parsed.success ? parsed.data : null;
}

export function sortRideOptions<T extends RideOption>(
  options: readonly T[],
  sort: 'recommended' | 'price' | 'arrival'
): T[] {
  const sorted = [...options];
  if (sort === 'price') return sorted.sort((a, b) => a.price - b.price);
  if (sort === 'arrival') return sorted.sort((a, b) => a.eta - b.eta);
  return sorted;
}
