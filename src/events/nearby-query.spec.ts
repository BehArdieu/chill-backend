import { BadRequestException } from '@nestjs/common';
import { parseNearbyQuery, toNearbyEvent } from './nearby-query';

describe('recherche à proximité', () => {
  it('laisse la liste inchangée sans lat ni lng', () => {
    expect(parseNearbyQuery({})).toBeUndefined();
    expect(parseNearbyQuery({ radius_km: '3' })).toBeUndefined();
  });

  it('prend un rayon de 10 km par défaut et accepte 50', () => {
    expect(parseNearbyQuery({ lat: '48.8566', lng: '2.3522' })).toEqual({
      lat: 48.8566,
      lng: 2.3522,
      radiusKm: 10,
    });
    expect(parseNearbyQuery({ lat: '0', lng: '0', radius_km: '50' })).toEqual({
      lat: 0,
      lng: 0,
      radiusKm: 50,
    });
  });

  it('refuse une coordonnée seule, un rayon trop grand ou une latitude hors bornes', () => {
    expect(() => parseNearbyQuery({ lat: '48.8' })).toThrow(BadRequestException);
    expect(() => parseNearbyQuery({ lat: '48.8', lng: '2.3', radius_km: '51' })).toThrow(BadRequestException);
    expect(() => parseNearbyQuery({ lat: '48.8', lng: '2.3', radius_km: '0' })).toThrow(BadRequestException);
    expect(() => parseNearbyQuery({ lat: '91', lng: '2.3' })).toThrow(BadRequestException);
  });

  it('ajoute distance_km comme nombre', () => {
    expect(toNearbyEvent({ id: 'evt' }, '1.25')).toEqual({ id: 'evt', distance_km: 1.25 });
  });
});