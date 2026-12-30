import { Coord } from '../../src/shared/types.js';

const EARTH_RADIUS_M = 6371000;

export function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function toDeg(rad: number): number {
  return (rad * 180) / Math.PI;
}

export function haversineMeters(a: Coord, b: Coord): number {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);

  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h = sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLng * sinDLng;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function computeBearing(from: Coord, to: Coord): number {
  const lat1 = toRad(from.lat);
  const lat2 = toRad(to.lat);
  const dLng = toRad(to.lng - from.lng);

  const y = Math.sin(dLng) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

export function bearingDiff(prevBearing: number, nextBearing: number): number {
  let diff = nextBearing - prevBearing;
  while (diff > 180) diff -= 360;
  while (diff < -180) diff += 360;
  return diff;
}

export function formatTurnInstruction(diffDeg: number, roadName: string, isFirst: boolean): string {
  if (isFirst) {
    return `Mulai perjalanan melalui ${roadName}`;
  }
  const abs = Math.abs(diffDeg);
  if (abs < 22) {
    return `Lurus terus mengikuti ${roadName}`;
  }
  if (abs < 65) {
    return diffDeg > 0 ? `Serong kanan ke ${roadName}` : `Serong kiri ke ${roadName}`;
  }
  if (abs < 140) {
    return diffDeg > 0 ? `Belok kanan ke ${roadName}` : `Belok kiri ke ${roadName}`;
  }
  return `Putar balik menuju ${roadName}`;
}

export function isValidCoord(coord: Coord): boolean {
  return (
    Number.isFinite(coord.lng) &&
    Number.isFinite(coord.lat) &&
    coord.lng >= -180 &&
    coord.lng <= 180 &&
    coord.lat >= -90 &&
    coord.lat <= 90
  );
}

/**
 * Validates external basemap URLs to prevent SSRF or dangerous schemes.
 */
export function isSafeExternalUrl(rawUrl: string): { safe: boolean; reason?: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { safe: false, reason: 'URL tidak boleh kosong' };
  }
  if (trimmed.startsWith('/')) {
    return { safe: true };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { safe: false, reason: 'Format URL tidak valid' };
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { safe: false, reason: 'Hanya skema http/https yang diizinkan' };
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host === '0.0.0.0' ||
    host === '169.254.169.254' ||
    host.endsWith('.local') ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
  ) {
    return { safe: false, reason: 'Alamat host privat atau loopback tidak diizinkan' };
  }
  return { safe: true };
}

export function computeRouteCostIdr(
  distanceMeters: number,
  tollSegments: number,
  profile: 'car' | 'motorcycle' | 'truck'
): number {
  const km = distanceMeters / 1000;
  const fuelRatePerKm = profile === 'motorcycle' ? 450 : profile === 'car' ? 1650 : 3800;
  const tollRatePerSegment = profile === 'motorcycle' ? 0 : profile === 'car' ? 6500 : 14500;
  return Math.round(km * fuelRatePerKm + tollSegments * tollRatePerSegment);
}
