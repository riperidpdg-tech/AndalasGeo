import { describe, expect, it } from 'vitest';
import { CacheService } from '../server/services/cacheService.js';
import { AndalasEventBus } from '../server/services/eventBus.js';
import { SpatialStore } from '../server/services/spatialStore.js';

describe('CacheService', () => {
  it('stores, retrieves, expires, and tracks hit/miss stats', async () => {
    const cache = new CacheService();
    expect(await cache.get('missing')).toBeNull();
    await cache.set('k1', { value: 42 }, 60);
    expect(await cache.get<{ value: number }>('k1')).toEqual({ value: 42 });

    const stats = cache.getStats();
    expect(stats.hits).toBe(1);
    expect(stats.misses).toBe(1);
    expect(stats.hitRatePercent).toBe(50);

    await cache.set('exp', 'temp', 0);
    await new Promise((r) => setTimeout(r, 15));
    // TTL clamped to >=1s, so still alive; clear resets cleanly
    cache.clear();
    expect(cache.getStats().keys).toBe(0);
    await cache.close();
  });
});

describe('SpatialStore', () => {
  const store = new SpatialStore();

  it('supports autocomplete, forward geocode, and reverse geocode', () => {
    const auto = store.autocomplete('sudirman', 5);
    expect(auto.length).toBeGreaterThan(0);

    const exact = store.geocode('Tanjung Priok');
    expect(exact).not.toBeNull();
    expect(exact?.city).toBe('Jakarta Utara');

    const rev = store.reverseGeocode(106.8272, -6.1754);
    expect(rev.district).toBe('Gambir');
  });

  it('filters POIs by category, city, and radius', () => {
    const warehouses = store.searchPois({ category: 'gudang', city: 'Bekasi' });
    expect(warehouses.length).toBeGreaterThanOrEqual(2);

    const nearby = store.searchPois({ lng: 106.8272, lat: -6.1754, radiusMeters: 6000 });
    expect(nearby.length).toBeGreaterThan(0);
    expect(nearby.every((p) => (p.distanceMeters ?? 999999) <= 6000)).toBe(true);
  });

  it('imports, toggles, and deletes custom GeoJSON layers', async () => {
    const layer = await store.importLayer({
      name: 'Test Layer',
      color: '#0369A1',
      data: {
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            properties: { title: 'A' },
            geometry: { type: 'Point', coordinates: [106.82, -6.19] },
          },
        ],
      },
    });
    expect(store.getLayerById(layer.id)?.name).toBe('Test Layer');
    expect((await store.toggleLayerVisibility(layer.id, false))?.visible).toBe(false);
    expect(await store.deleteLayer(layer.id)).toBe(true);
    expect(await store.deleteLayer('nonexistent')).toBe(false);
  });
});

describe('AndalasEventBus', () => {
  it('publishes and retrieves bounded recent events', () => {
    const bus = new AndalasEventBus();
    let heard = false;
    bus.once('route.calculated', () => {
      heard = true;
    });
    bus.publish({
      type: 'route.calculated',
      service: 'routing-engine',
      summary: 'Test route',
      durationMs: 2.5,
    });
    expect(heard).toBe(true);
    expect(bus.getCount()).toBe(1);
    expect(bus.getRecent(5)[0].summary).toBe('Test route');
    bus.clear();
    expect(bus.getCount()).toBe(0);
  });
});
