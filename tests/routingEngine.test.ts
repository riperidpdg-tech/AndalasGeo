import { describe, expect, it } from 'vitest';
import { LOGISTICS_PRESETS } from '../server/data/jabodetabekGraph.js';
import { RoutingEngine } from '../server/services/routingEngine.js';

describe('RoutingEngine', () => {
  const engine = new RoutingEngine();

  it('exposes Jabodetabek nodes and GeoJSON road network', () => {
    const nodes = engine.getNodes();
    const net = engine.getNetworkGeoJson();
    expect(nodes.length).toBeGreaterThanOrEqual(45);
    expect(net.type).toBe('FeatureCollection');
    expect(net.features.length).toBeGreaterThan(70);
  });

  it('calculates car, motorcycle, and truck routes accurately', () => {
    const origin = { lng: 106.8832, lat: -6.1045 }; // Priok
    const dest = { lng: 107.1485, lat: -6.2865 }; // Cikarang

    const carRoute = engine.calculateRoute([origin, dest], 'car', false);
    const motoRoute = engine.calculateRoute([origin, dest], 'motorcycle', false);
    const truckRoute = engine.calculateRoute([origin, dest], 'truck', false);

    expect(carRoute.distanceMeters).toBeGreaterThan(25000);
    expect(carRoute.geometry.coordinates.length).toBeGreaterThan(3);
    expect(carRoute.steps.length).toBeGreaterThan(2);
    expect(motoRoute.tollSegments).toBe(0);
    expect(truckRoute.durationSeconds).toBeGreaterThan(carRoute.durationSeconds);
  });

  it('avoids toll segments when avoidTolls is enabled', () => {
    const soetta = { lng: 106.6558, lat: -6.1256 };
    const bekasi = { lng: 106.9942, lat: -6.2385 };
    const noToll = engine.calculateRoute([soetta, bekasi], 'car', true);
    expect(noToll.distanceMeters).toBeGreaterThan(20000);
    expect(noToll.tollSegments).toBe(0);
  });

  it('adds access connector steps when waypoints are off-node', () => {
    const route = engine.calculateRoute(
      [
        { lng: 106.824, lat: -6.181 },
        { lng: 106.819, lat: -6.212 },
      ],
      'car'
    );
    expect(route.snappedWaypoints[0].snapDistanceMeters).toBeGreaterThan(100);
    expect(route.steps.length).toBeGreaterThan(0);
  });

  it('computes N×M distance and duration matrices', () => {
    const locs = [
      { lng: 106.8272, lat: -6.1754 },
      { lng: 106.8091, lat: -6.2255 },
      { lng: 106.9535, lat: -6.1825 },
    ];
    const matrix = engine.calculateMatrix(locs, ['Monas', 'SCBD', 'Cakung'], 'car');
    expect(matrix.distancesMeters.length).toBe(3);
    expect(matrix.distancesMeters[0][0]).toBe(0);
    expect(matrix.distancesMeters[0][2]).toBeGreaterThan(10000);
    expect(matrix.durationsSeconds[1][2]).toBeGreaterThan(600);
  });

  it('optimizes multi-vehicle logistics routes with round-trip and one-way modes', () => {
    const preset = LOGISTICS_PRESETS[0];
    const optRound = engine.optimizeFleet({
      depot: preset.depot,
      stops: preset.stops,
      vehicles: 2,
      profile: 'car',
      roundTrip: true,
    });
    expect(optRound.routes.length).toBe(2);
    expect(optRound.totalDistanceMeters).toBeGreaterThan(0);
    expect(optRound.routes[0].stops[0].id).toBe(preset.depot.id);
    expect(optRound.routes[0].stops[optRound.routes[0].stops.length - 1].id).toBe(preset.depot.id);

    const optOneWay = engine.optimizeFleet({
      depot: preset.depot,
      stops: preset.stops,
      vehicles: 2,
      profile: 'motorcycle',
      roundTrip: false,
    });
    expect(optOneWay.routes.length).toBe(2);
    expect(optOneWay.totalDistanceMeters).toBeLessThan(optRound.totalDistanceMeters);
  });
});
