import { BadRequestException } from '@nestjs/common';

export type NearbyQuery = {
  lat: number;
  lng: number;
  radiusKm: number;
};

const DEFAULT_RADIUS_KM = 10;
const MAX_RADIUS_KM = 50;

export function parseNearbyQuery(input: {
  lat?: string;
  lng?: string;
  radius_km?: string;
}): NearbyQuery | undefined {
  const hasLat = input.lat !== undefined && input.lat !== '';
  const hasLng = input.lng !== undefined && input.lng !== '';
  if (!hasLat && !hasLng) {
    return undefined;
  }
  if (!hasLat || !hasLng) {
    throw new BadRequestException('lat et lng sont requis ensemble');
  }

  const lat = Number(input.lat);
  const lng = Number(input.lng);
  if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
    throw new BadRequestException('lat doit être un nombre entre -90 et 90');
  }
  if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
    throw new BadRequestException('lng doit être un nombre entre -180 et 180');
  }

  let radiusKm = DEFAULT_RADIUS_KM;
  if (input.radius_km !== undefined && input.radius_km !== '') {
    radiusKm = Number(input.radius_km);
    if (!Number.isFinite(radiusKm) || radiusKm <= 0 || radiusKm > MAX_RADIUS_KM) {
      throw new BadRequestException('radius_km doit être supérieur à 0 et au plus 50');
    }
  }

  return { lat, lng, radiusKm };
}

export function toNearbyEvent<T extends Record<string, unknown>>(
  event: T,
  distanceKm: number | string,
): T & { distance_km: number } {
  return {
    ...event,
    distance_km: Number(distanceKm),
  };
}
