import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../server/app.js';
import { cacheService } from '../server/services/cacheService.js';
import { spatialStore } from '../server/services/spatialStore.js';

const app = createApp();

describe('AndalasGeo REST API integration', () => {
  beforeAll(() => {
    cacheService.clear();
    spatialStore.resetLayersForTests();
  });

  it('serves health, OpenAPI 3.1 spec, and Prometheus metrics', async () => {
    const health = await request(app).get('/health');
    expect(health.status).toBe(200);
    expect(health.body.status).toBe('ok');

    const openapi = await request(app).get('/api/v1/openapi.json');
    expect(openapi.status).toBe(200);
    expect(openapi.body.openapi).toBe('3.1.0');

    const metrics = await request(app).get('/metrics');
    expect(metrics.status).toBe(200);
    expect(metrics.text).toContain('andalasgeo_http_requests_total');
  });

  it('returns network graph and presets', async () => {
    const res = await request(app).get('/api/v1/network');
    expect(res.status).toBe(200);
    expect(res.body.nodes.length).toBeGreaterThan(40);
    expect(res.body.presets.length).toBe(3);
  });

  it('validates and updates basemap config while blocking private URLs', async () => {
    const getRes = await request(app).get('/api/v1/config/basemap');
    expect(getRes.status).toBe(200);

    const blocked = await request(app)
      .post('/api/v1/config/basemap')
      .send({ mode: 'pmtiles', pmtilesUrl: 'http://127.0.0.1/secret' });
    expect(blocked.status).toBe(400);

    const ok = await request(app)
      .post('/api/v1/config/basemap')
      .send({ mode: 'pmtiles', pmtilesUrl: 'https://cdn.example.com/indonesia.pmtiles' });
    expect(ok.status).toBe(200);
    expect(ok.body.mode).toBe('pmtiles');
    expect(typeof ok.body.localPmtilesAvailable).toBe('boolean');

    const missingTile = await request(app).get('/tiles/indonesia.pmtiles');
    expect(missingTile.status).toBe(404);
    expect(missingTile.body.error).toContain('tidak ditemukan');

    const traversal = await request(app).get('/tiles/..%2Fpackage.json');
    expect(traversal.status).toBe(404);
  });

  it('calculates route, hits cache on repeat call, and rejects invalid payload', async () => {
    const bad = await request(app).post('/api/v1/route').send({ waypoints: [{ lng: 106.8, lat: -6.2 }] });
    expect(bad.status).toBe(400);

    const payload = {
      waypoints: [
        { lng: 106.8832, lat: -6.1045 },
        { lng: 106.8091, lat: -6.2255 },
      ],
      profile: 'car',
    };
    const first = await request(app).post('/api/v1/route').send(payload);
    expect(first.status).toBe(200);
    expect(first.body.cacheHit).toBe(false);

    const second = await request(app).post('/api/v1/route').send(payload);
    expect(second.status).toBe(200);
    expect(second.body.cacheHit).toBe(true);
  });

  it('computes matrix and multi-vehicle fleet optimization with caching', async () => {
    const matPayload = {
      labels: ['Monas', 'SCBD', 'Cakung'],
      locations: [
        { lng: 106.8272, lat: -6.1754 },
        { lng: 106.8091, lat: -6.2255 },
        { lng: 106.9535, lat: -6.1825 },
      ],
      profile: 'truck',
    };
    const mat1 = await request(app).post('/api/v1/matrix').send(matPayload);
    expect(mat1.status).toBe(200);
    expect(mat1.body.distancesMeters.length).toBe(3);

    const mat2 = await request(app).post('/api/v1/matrix').send(matPayload);
    expect(mat2.body.cacheHit).toBe(true);

    const optPayload = {
      depot: { id: 'd', label: 'DC Cakung', lng: 106.9535, lat: -6.1825 },
      stops: [
        { id: '1', label: 'Thamrin', lng: 106.823, lat: -6.1944, demandKg: 100 },
        { id: '2', label: 'SCBD', lng: 106.8091, lat: -6.2255, demandKg: 120 },
        { id: '3', label: 'Grogol', lng: 106.7885, lat: -6.167, demandKg: 90 },
      ],
      vehicles: 2,
      profile: 'car',
      roundTrip: true,
    };
    const opt1 = await request(app).post('/api/v1/optimize').send(optPayload);
    expect(opt1.status).toBe(200);
    expect(opt1.body.routes.length).toBe(2);

    const opt2 = await request(app).post('/api/v1/optimize').send(optPayload);
    expect(opt2.body.cacheHit).toBe(true);
  });

  it('supports autocomplete, geocode, reverse, and POI search', async () => {
    const auto = await request(app).get('/api/v1/autocomplete?q=thamrin');
    expect(auto.status).toBe(200);
    expect(auto.body.count).toBeGreaterThan(0);

    const geoOk = await request(app).get('/api/v1/geocode?q=Monas');
    expect(geoOk.status).toBe(200);

    const geoMiss = await request(app).get('/api/v1/geocode?q=zzznonexistentzzz');
    expect(geoMiss.status).toBe(404);

    const geoBad = await request(app).get('/api/v1/geocode');
    expect(geoBad.status).toBe(400);

    const rev = await request(app).get('/api/v1/reverse?lng=106.8272&lat=-6.1754');
    expect(rev.status).toBe(200);

    const revBad = await request(app).get('/api/v1/reverse?lng=999&lat=0');
    expect(revBad.status).toBe(400);

    const pois = await request(app).get('/api/v1/pois?category=gudang&radius=40000&lng=106.8832&lat=-6.1045');
    expect(pois.status).toBe(200);
    expect(pois.body.count).toBeGreaterThan(0);
  });

  it('manages custom GeoJSON layer lifecycle (import, toggle, export, delete)', async () => {
    const listBefore = await request(app).get('/api/v1/layers');
    expect(listBefore.status).toBe(200);

    const bad = await request(app).post('/api/v1/layers/import').send({ name: 'X', data: {} });
    expect(bad.status).toBe(400);

    const created = await request(app)
      .post('/api/v1/layers/import')
      .send({
        name: 'Cabang Jakarta Selatan',
        color: '#0F766E',
        data: {
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              properties: { name: 'Cabang Kemang' },
              geometry: { type: 'Point', coordinates: [106.814, -6.261] },
            },
          ],
        },
      });
    expect(created.status).toBe(201);
    const id = created.body.layer.id;

    const toggled = await request(app).patch(`/api/v1/layers/${id}`).send({ visible: false });
    expect(toggled.status).toBe(200);
    expect(toggled.body.layer.visible).toBe(false);

    const exported = await request(app).get(`/api/v1/layers/${id}/export`);
    expect(exported.status).toBe(200);
    expect(exported.headers['content-type']).toContain('geo+json');

    const deleted = await request(app).delete(`/api/v1/layers/${id}`);
    expect(deleted.status).toBe(200);

    const missing = await request(app).get(`/api/v1/layers/${id}/export`);
    expect(missing.status).toBe(404);
  });

  it('returns analytics, monitoring snapshot, events, and flushes cache', async () => {
    const analytics = await request(app).get('/api/v1/analytics');
    expect(analytics.status).toBe(200);
    expect(analytics.body.totalPois).toBeGreaterThan(40);

    const mon = await request(app).get('/api/v1/metrics/snapshot');
    expect(mon.status).toBe(200);
    expect(mon.body.services.length).toBe(6);

    const ev = await request(app).get('/api/v1/events?limit=10');
    expect(ev.status).toBe(200);
    expect(Array.isArray(ev.body.events)).toBe(true);

    const flush = await request(app).post('/api/v1/cache/flush');
    expect(flush.status).toBe(200);
    expect(flush.body.flushed).toBe(true);
  });
});
