import { describe, expect, it } from 'vitest';
import {
  bearingDiff,
  computeBearing,
  computeRouteCostIdr,
  formatTurnInstruction,
  haversineMeters,
  isSafeExternalUrl,
  isValidCoord,
} from '../server/services/geoMath.js';

describe('geoMath', () => {
  it('computes accurate haversine distance between Monas and SCBD', () => {
    const monas = { lng: 106.8272, lat: -6.1754 };
    const scbd = { lng: 106.8091, lat: -6.2255 };
    const dist = haversineMeters(monas, scbd);
    expect(dist).toBeGreaterThan(5500);
    expect(dist).toBeLessThan(6400);
    expect(haversineMeters(monas, monas)).toBeCloseTo(0, 3);
  });

  it('computes compass bearings and wrapped angle differences', () => {
    const north = computeBearing({ lng: 106.8, lat: -6.2 }, { lng: 106.8, lat: -6.1 });
    expect(north).toBeCloseTo(0, 0);
    const east = computeBearing({ lng: 106.8, lat: -6.2 }, { lng: 106.9, lat: -6.2 });
    expect(east).toBeCloseTo(90, 0);
    expect(bearingDiff(350, 10)).toBeCloseTo(20, 0);
    expect(bearingDiff(10, 350)).toBeCloseTo(-20, 0);
  });

  it('formats Indonesian turn instructions', () => {
    expect(formatTurnInstruction(0, 'Jl. Sudirman', true)).toContain('Mulai perjalanan');
    expect(formatTurnInstruction(10, 'Jl. Thamrin', false)).toContain('Lurus terus');
    expect(formatTurnInstruction(40, 'Jl. Gatot Subroto', false)).toContain('Serong kanan');
    expect(formatTurnInstruction(-40, 'Jl. S. Parman', false)).toContain('Serong kiri');
    expect(formatTurnInstruction(95, 'Jl. Rasuna Said', false)).toContain('Belok kanan');
    expect(formatTurnInstruction(-95, 'Jl. Kebon Sirih', false)).toContain('Belok kiri');
    expect(formatTurnInstruction(170, 'Jl. MT Haryono', false)).toContain('Putar balik');
  });

  it('validates coordinates and blocks unsafe external URLs', () => {
    expect(isValidCoord({ lng: 106.8, lat: -6.2 })).toBe(true);
    expect(isValidCoord({ lng: 200, lat: -6.2 })).toBe(false);
    expect(isValidCoord({ lng: 106.8, lat: NaN })).toBe(false);

    expect(isSafeExternalUrl('https://cdn.example.com/indonesia.pmtiles').safe).toBe(true);
    expect(isSafeExternalUrl('/tiles/indonesia.pmtiles').safe).toBe(true);
    expect(isSafeExternalUrl('').safe).toBe(false);
    expect(isSafeExternalUrl('not-a-url').safe).toBe(false);
    expect(isSafeExternalUrl('javascript:alert(1)').safe).toBe(false);
    expect(isSafeExternalUrl('http://localhost:8080/a.pmtiles').safe).toBe(false);
    expect(isSafeExternalUrl('http://127.0.0.1/a.pmtiles').safe).toBe(false);
    expect(isSafeExternalUrl('http://169.254.169.254/latest').safe).toBe(false);
    expect(isSafeExternalUrl('http://192.168.1.5/a.pmtiles').safe).toBe(false);
  });

  it('calculates route costs per vehicle profile', () => {
    const moto = computeRouteCostIdr(10000, 2, 'motorcycle');
    const car = computeRouteCostIdr(10000, 2, 'car');
    const truck = computeRouteCostIdr(10000, 2, 'truck');
    expect(moto).toBe(4500);
    expect(car).toBe(16500 + 13000);
    expect(truck).toBe(38000 + 29000);
  });
});
