import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../server/app.js';
import { authService } from '../server/services/authService.js';
import { cacheService } from '../server/services/cacheService.js';
import { spatialStore } from '../server/services/spatialStore.js';

const app = createApp();

describe('AndalasGeo REST API integration', () => {
  let adminToken = '';

  beforeAll(async () => {
    cacheService.clear();
    spatialStore.resetLayersForTests();
    authService.resetForTests();

    const setup = await request(app).post('/api/v1/auth/setup').send({
      email: 'admin@andalasgeo.test',
      password: 'StrongPassword123!',
    });
    expect(setup.status).toBe(201);
    adminToken = setup.body.token;
  });

  it('serves health, OpenAPI 3.1 spec, and Prometheus metrics publicly', async () => {
    const health = await request(app).get('/health');
    expect(health.status).toBe(200);
    expect(health.body.status).toBe('ok');

    const openapi = await request(app).get('/api/v1/openapi.json');
    expect(openapi.status).toBe(200);
    expect(openapi.body.openapi).toBe('3.1.0');
    expect(openapi.body.components.securitySchemes.ApiKeyAuth).toBeDefined();

    const metrics = await request(app).get('/metrics');
    expect(metrics.status).toBe(200);
    expect(metrics.text).toContain('andalasgeo_http_requests_total');
  });

  it('blocks unauthenticated requests, locks setup after first claim, and handles login/logout', async () => {
    const unauth = await request(app).get('/api/v1/network');
    expect(unauth.status).toBe(401);

    const status = await request(app).get('/api/v1/auth/status');
    expect(status.status).toBe(200);
    expect(status.body.setupRequired).toBe(false);
    expect(status.body.maxUploadMb).toBe(500);

    const secondSetup = await request(app).post('/api/v1/auth/setup').send({
      email: 'attacker@example.com',
      password: 'AnotherPassword123!',
    });
    expect(secondSetup.status).toBe(409);

    const badLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'admin@andalasgeo.test',
      password: 'WrongPassword',
    });
    expect(badLogin.status).toBe(401);

    const loginRes = await request(app).post('/api/v1/auth/login').send({
      email: 'admin@andalasgeo.test',
      password: 'StrongPassword123!',
    });
    expect(loginRes.status).toBe(200);
    const tempToken = loginRes.body.token;

    const me = await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${tempToken}`);
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe('admin@andalasgeo.test');

    const logout = await request(app)
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${tempToken}`);
    expect(logout.status).toBe(200);

    const afterLogout = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${tempToken}`);
    expect(afterLogout.status).toBe(401);
  });

  it('manages API keys, enforces X-API-Key access, and triggers 429 rate limiting', async () => {
    // External API keys cannot manage keys (admin session required)
    const created = await request(app)
      .post('/api/v1/keys')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Kurir Android Test', rateLimitPerMinute: 5 });
    expect(created.status).toBe(201);
    expect(created.body.secret).toMatch(/^agk_live_/);
    const keyId = created.body.key.id;
    const secret = created.body.secret;

    const list = await request(app)
      .get('/api/v1/keys')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(list.status).toBe(200);
    expect(list.body.keys.length).toBeGreaterThan(0);
    expect(list.body.keys[0].keyHash).toBeUndefined();

    // API key cannot call admin-only endpoints
    const forbiddenAdmin = await request(app).get('/api/v1/keys').set('X-API-Key', secret);
    expect(forbiddenAdmin.status).toBe(401);

    // Exhaust 5 req/min limit
    for (let i = 0; i < 5; i += 1) {
      const ok = await request(app).get('/api/v1/autocomplete?q=monas').set('X-API-Key', secret);
      expect(ok.status).toBe(200);
      expect(ok.headers['x-ratelimit-limit']).toBe('5');
    }
    const limited = await request(app).get('/api/v1/autocomplete?q=monas').set('X-API-Key', secret);
    expect(limited.status).toBe(429);

    // Revoke key -> 401
    const revoked = await request(app)
      .patch(`/api/v1/keys/${keyId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'revoked' });
    expect(revoked.status).toBe(200);
    const afterRevoke = await request(app).get('/api/v1/network').set('X-API-Key', secret);
    expect(afterRevoke.status).toBe(401);

    // Delete key
    const del = await request(app)
      .delete(`/api/v1/keys/${keyId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(del.status).toBe(200);
  });

  it('handles streaming dataset upload validation, GeoJSON auto-import, PMTiles magic check, and delete', async () => {
    const listBefore = await request(app)
      .get('/api/v1/uploads')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(listBefore.status).toBe(200);
    expect(listBefore.body.maxUploadMb).toBe(500);

    // Reject unsupported extension
    const badExt = await request(app)
      .post('/api/v1/uploads')
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('file', Buffer.from('hello'), 'notes.txt');
    expect(badExt.status).toBe(400);

    // Reject fake PMTiles magic bytes
    const badPmtiles = await request(app)
      .post('/api/v1/uploads')
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('file', Buffer.from('NOTPMTILES12345'), 'fake.pmtiles');
    expect(badPmtiles.status).toBe(400);

    // Upload valid GeoJSON and confirm auto-import + cleanup
    const geoJson = JSON.stringify({
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: { name: 'Outlet Test' },
          geometry: { type: 'Point', coordinates: [106.82, -6.18] },
        },
      ],
    });
    const uploaded = await request(app)
      .post('/api/v1/uploads')
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('file', Buffer.from(geoJson), 'test-upload-outlets.geojson');
    expect(uploaded.status).toBe(201);
    expect(uploaded.body.dataset.type).toBe('geojson');
    expect(uploaded.body.dataset.importedFeatureCount).toBe(1);

    const delDataset = await request(app)
      .delete(`/api/v1/uploads/${uploaded.body.dataset.filename}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(delDataset.status).toBe(200);

    if (uploaded.body.dataset.importedLayerId) {
      await request(app)
        .delete(`/api/v1/layers/${uploaded.body.dataset.importedLayerId}`)
        .set('Authorization', `Bearer ${adminToken}`);
    }
  });

  it('returns network graph and presets', async () => {
    const res = await request(app).get('/api/v1/network').set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(res.body.nodes.length).toBeGreaterThan(40);
    expect(res.body.presets.length).toBe(3);
  });

  it('validates and updates basemap config while blocking private URLs', async () => {
    const getRes = await request(app)
      .get('/api/v1/config/basemap')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(getRes.status).toBe(200);

    const blocked = await request(app)
      .post('/api/v1/config/basemap')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ mode: 'pmtiles', pmtilesUrl: 'http://127.0.0.1/secret' });
    expect(blocked.status).toBe(400);

    const ok = await request(app)
      .post('/api/v1/config/basemap')
      .set('Authorization', `Bearer ${adminToken}`)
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
    const bad = await request(app)
      .post('/api/v1/route')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ waypoints: [{ lng: 106.8, lat: -6.2 }] });
    expect(bad.status).toBe(400);

    const payload = {
      waypoints: [
        { lng: 106.8832, lat: -6.1045 },
        { lng: 106.8091, lat: -6.2255 },
      ],
      profile: 'car',
    };
    const first = await request(app)
      .post('/api/v1/route')
      .set('Authorization', `Bearer ${adminToken}`)
      .send(payload);
    expect(first.status).toBe(200);
    expect(first.body.cacheHit).toBe(false);

    const second = await request(app)
      .post('/api/v1/route')
      .set('Authorization', `Bearer ${adminToken}`)
      .send(payload);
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
    const mat1 = await request(app)
      .post('/api/v1/matrix')
      .set('Authorization', `Bearer ${adminToken}`)
      .send(matPayload);
    expect(mat1.status).toBe(200);
    expect(mat1.body.distancesMeters.length).toBe(3);

    const mat2 = await request(app)
      .post('/api/v1/matrix')
      .set('Authorization', `Bearer ${adminToken}`)
      .send(matPayload);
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
    const opt1 = await request(app)
      .post('/api/v1/optimize')
      .set('Authorization', `Bearer ${adminToken}`)
      .send(optPayload);
    expect(opt1.status).toBe(200);
    expect(opt1.body.routes.length).toBe(2);

    const opt2 = await request(app)
      .post('/api/v1/optimize')
      .set('Authorization', `Bearer ${adminToken}`)
      .send(optPayload);
    expect(opt2.body.cacheHit).toBe(true);
  });

  it('supports autocomplete, geocode, reverse, and POI search', async () => {
    const auto = await request(app)
      .get('/api/v1/autocomplete?q=thamrin')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(auto.status).toBe(200);
    expect(auto.body.count).toBeGreaterThan(0);

    const geoOk = await request(app)
      .get('/api/v1/geocode?q=Monas')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(geoOk.status).toBe(200);

    const geoMiss = await request(app)
      .get('/api/v1/geocode?q=zzznonexistentzzz')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(geoMiss.status).toBe(404);

    const geoBad = await request(app)
      .get('/api/v1/geocode')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(geoBad.status).toBe(400);

    const rev = await request(app)
      .get('/api/v1/reverse?lng=106.8272&lat=-6.1754')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(rev.status).toBe(200);

    const revBad = await request(app)
      .get('/api/v1/reverse?lng=999&lat=0')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(revBad.status).toBe(400);

    const pois = await request(app)
      .get('/api/v1/pois?category=gudang&radius=40000&lng=106.8832&lat=-6.1045')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(pois.status).toBe(200);
    expect(pois.body.count).toBeGreaterThan(0);
  });

  it('manages custom GeoJSON layer lifecycle (import, toggle, export, delete)', async () => {
    const listBefore = await request(app)
      .get('/api/v1/layers')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(listBefore.status).toBe(200);

    const bad = await request(app)
      .post('/api/v1/layers/import')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'X', data: {} });
    expect(bad.status).toBe(400);

    const created = await request(app)
      .post('/api/v1/layers/import')
      .set('Authorization', `Bearer ${adminToken}`)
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

    const toggled = await request(app)
      .patch(`/api/v1/layers/${id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ visible: false });
    expect(toggled.status).toBe(200);
    expect(toggled.body.layer.visible).toBe(false);

    const exported = await request(app)
      .get(`/api/v1/layers/${id}/export`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(exported.status).toBe(200);
    expect(exported.headers['content-type']).toContain('geo+json');

    const deleted = await request(app)
      .delete(`/api/v1/layers/${id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(deleted.status).toBe(200);

    const missing = await request(app)
      .get(`/api/v1/layers/${id}/export`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(missing.status).toBe(404);
  });

  it('returns analytics, monitoring snapshot, events, and flushes cache', async () => {
    const analytics = await request(app)
      .get('/api/v1/analytics')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(analytics.status).toBe(200);
    expect(analytics.body.totalPois).toBeGreaterThan(40);

    const mon = await request(app)
      .get('/api/v1/metrics/snapshot')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(mon.status).toBe(200);
    expect(mon.body.services.length).toBe(6);

    const ev = await request(app)
      .get('/api/v1/events?limit=10')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(ev.status).toBe(200);
    expect(Array.isArray(ev.body.events)).toBe(true);

    const flush = await request(app)
      .post('/api/v1/cache/flush')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(flush.status).toBe(200);
    expect(flush.body.flushed).toBe(true);
  });
});
