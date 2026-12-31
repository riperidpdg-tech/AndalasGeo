import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../server/app.js';
import { AuthService, authService } from '../server/services/authService.js';
import { fetchOsrmRoute } from '../server/services/osrmService.js';
import { SpatialStore } from '../server/services/spatialStore.js';
import { classifyDatasetFilename } from '../server/services/uploadService.js';

describe('AuthService unit tests', () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it('seeds admin from env and verifies login, sessions, and clamping', async () => {
    process.env.ADMIN_EMAIL = 'EnvAdmin@Andalas.Test';
    process.env.ADMIN_PASSWORD = 'EnvPassword123!';
    process.env.SESSION_TTL_HOURS = '24';
    process.env.MAX_UPLOAD_MB = '500';

    const svc = new AuthService();
    await svc.ensureReady();
    expect(svc.isEnvAdminConfigured()).toBe(true);
    expect(svc.isSetupRequired()).toBe(false);
    expect(svc.getSessionTtlHours()).toBe(24);
    expect(svc.getMaxUploadMb()).toBe(500);
    expect(svc.getDriver()).toBe('memory');

    // Out-of-bounds env values fall back to safe defaults
    process.env.SESSION_TTL_HOURS = '999';
    process.env.MAX_UPLOAD_MB = '99999';
    expect(svc.getSessionTtlHours()).toBe(12);
    expect(svc.getMaxUploadMb()).toBe(500);

    expect(await svc.login('missing@example.com', 'pass')).toBeNull();
    expect(await svc.login('envadmin@andalas.test', 'wrong')).toBeNull();

    const session = await svc.login('envadmin@andalas.test', 'EnvPassword123!');
    expect(session).not.toBeNull();
    expect(svc.verifySession(session!.token)?.email).toBe('envadmin@andalas.test');
    expect(svc.verifySession('invalid_token')).toBeNull();
    expect(svc.verifySession('ags_missing')).toBeNull();
    expect(svc.revokeSession(session!.token)).toBe(true);
    expect(svc.revokeSession('')).toBe(false);
    expect(svc.verifySession(session!.token)).toBeNull();

    const status = await svc.getStatus(null);
    expect(status.envConfigured).toBe(true);
    expect(status.authenticated).toBe(false);
  });

  it('handles API key lifecycle, invalid/expired keys, updates, and deletion', async () => {
    delete process.env.ADMIN_EMAIL;
    delete process.env.ADMIN_PASSWORD;

    const svc = new AuthService();
    const initial = await svc.setupInitialAdmin('owner@andalas.test', 'OwnerPass123!');
    expect(initial.user.role).toBe('admin');

    await expect(svc.setupInitialAdmin('other@andalas.test', 'OtherPass123!')).rejects.toThrow();

    const created = await svc.createApiKey({
      name: 'Partner WMS',
      rateLimitPerMinute: 10,
      expiresInDays: 30,
    });
    expect(created.key.expiresAt).not.toBeNull();

    expect(svc.authenticateApiKey('bad').reason).toBe('invalid');
    expect(svc.authenticateApiKey('agk_nonexistent').reason).toBe('invalid');

    const okAuth = svc.authenticateApiKey(created.secret);
    expect(okAuth.key?.id).toBe(created.key.id);
    expect(okAuth.rateLimit?.allowed).toBe(true);

    const updated = await svc.updateApiKey(created.key.id, {
      name: 'Partner WMS v2',
      rateLimitPerMinute: 120,
      status: 'revoked',
    });
    expect(updated?.name).toBe('Partner WMS v2');
    expect(updated?.rateLimitPerMinute).toBe(120);
    expect(svc.authenticateApiKey(created.secret).reason).toBe('revoked');

    expect(await svc.updateApiKey('missing_id', { status: 'active' })).toBeNull();
    expect(await svc.deleteApiKey('missing_id')).toBe(false);
    expect(await svc.deleteApiKey(created.key.id)).toBe(true);
  });
});

describe('Upload validation and size enforcement', () => {
  const originalMax = process.env.MAX_UPLOAD_MB;

  afterEach(() => {
    if (originalMax === undefined) delete process.env.MAX_UPLOAD_MB;
    else process.env.MAX_UPLOAD_MB = originalMax;
  });

  it('classifies valid filenames and rejects unsafe or unsupported names', () => {
    expect(classifyDatasetFilename('indonesia.pmtiles')).toEqual({
      sanitized: 'indonesia.pmtiles',
      type: 'pmtiles',
    });
    expect(classifyDatasetFilename('indonesia.osm.pbf')).toEqual({
      sanitized: 'indonesia.osm.pbf',
      type: 'osm-pbf',
    });
    expect(classifyDatasetFilename('my outlets!.geojson')).toEqual({
      sanitized: 'my-outlets.geojson',
      type: 'geojson',
    });
    expect(classifyDatasetFilename('branch.json')).toEqual({
      sanitized: 'branch.json',
      type: 'geojson',
    });
    expect(classifyDatasetFilename('../evil/script.sh')).toBeNull();
    expect(classifyDatasetFilename('---.geojson')).toBeNull();
    expect(classifyDatasetFilename('')).toBeNull();
  });

  it('validates PMTiles magic bytes, OSM PBF upload, empty/invalid files, and 413 oversized limit', async () => {
    process.env.ADMIN_EMAIL = 'upload-admin@andalas.test';
    process.env.ADMIN_PASSWORD = 'UploadPassword123!';
    process.env.MAX_UPLOAD_MB = '1';
    authService.resetForTests();

    const app = createApp();
    const login = await request(app).post('/api/v1/auth/login').send({
      email: 'upload-admin@andalas.test',
      password: 'UploadPassword123!',
    });
    expect(login.status).toBe(200);
    const token = login.body.token;

    // Non-multipart request rejected
    const notMultipart = await request(app)
      .post('/api/v1/uploads')
      .set('Authorization', `Bearer ${token}`)
      .send({ hello: 'world' });
    expect(notMultipart.status).toBe(400);

    // Empty file rejected
    const emptyRes = await request(app)
      .post('/api/v1/uploads')
      .set('Authorization', `Bearer ${token}`)
      .attach('file', Buffer.alloc(0), 'empty.geojson');
    expect(emptyRes.status).toBe(400);

    // Malformed GeoJSON rejected
    const badJson = await request(app)
      .post('/api/v1/uploads')
      .set('Authorization', `Bearer ${token}`)
      .attach('file', Buffer.from('{not-json'), 'bad.geojson');
    expect(badJson.status).toBe(400);

    // Missing FeatureCollection rejected
    const badFc = await request(app)
      .post('/api/v1/uploads')
      .set('Authorization', `Bearer ${token}`)
      .attach('file', Buffer.from(JSON.stringify({ type: 'FeatureCollection', features: [] })), 'emptyfc.geojson');
    expect(badFc.status).toBe(400);

    // Valid PMTiles magic bytes accepted & deleted
    const pmtilesBuf = Buffer.concat([Buffer.from('PMTiles', 'ascii'), Buffer.alloc(32, 0)]);
    const pmRes = await request(app)
      .post('/api/v1/uploads')
      .set('Authorization', `Bearer ${token}`)
      .attach('file', pmtilesBuf, 'unit-sample.pmtiles');
    expect(pmRes.status).toBe(201);
    expect(pmRes.body.dataset.tileUrl).toBe('/tiles/unit-sample.pmtiles');

    const delPm = await request(app)
      .delete('/api/v1/uploads/unit-sample.pmtiles')
      .set('Authorization', `Bearer ${token}`);
    expect(delPm.status).toBe(200);

    // Valid OSM PBF upload accepted & deleted
    const pbfRes = await request(app)
      .post('/api/v1/uploads')
      .set('Authorization', `Bearer ${token}`)
      .attach('file', Buffer.from('OSMPBF_HEADER_STUB'), 'unit-sample.osm.pbf');
    expect(pbfRes.status).toBe(201);
    expect(pbfRes.body.dataset.type).toBe('osm-pbf');
    await request(app)
      .delete('/api/v1/uploads/unit-sample.osm.pbf')
      .set('Authorization', `Bearer ${token}`);

    // Delete missing dataset returns 404
    const delMiss = await request(app)
      .delete('/api/v1/uploads/does-not-exist.pmtiles')
      .set('Authorization', `Bearer ${token}`);
    expect(delMiss.status).toBe(404);

    // Oversized file (> 1 MB test cap) returns 413
    const oversized = Buffer.alloc(1024 * 1024 + 8192, 0x41);
    const overRes = await request(app)
      .post('/api/v1/uploads')
      .set('Authorization', `Bearer ${token}`)
      .attach('file', oversized, 'too-big.osm.pbf');
    expect(overRes.status).toBe(413);
  });
});

describe('osrmService unit tests', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('parses OSRM routes into Indonesian steps and handles profiles, toll classes, and fallback', async () => {
    const sampleResponse = {
      code: 'Ok',
      waypoints: [
        { name: 'Jl. Medan Merdeka', location: [106.8272, -6.1754], distance: 12 },
        { name: 'Jl. Asia Afrika', location: [107.6191, -6.9175], distance: 18 },
      ],
      routes: [
        {
          distance: 152000,
          duration: 7200,
          geometry: {
            type: 'LineString',
            coordinates: [
              [106.8272, -6.1754],
              [107.6191, -6.9175],
            ],
          },
          legs: [
            {
              distance: 152000,
              duration: 7200,
              steps: [
                { name: 'Jl. Thamrin', distance: 500, duration: 60, maneuver: { type: 'depart', bearing_after: 90, location: [106.82, -6.17] } },
                { name: 'Tol Cipularang', classes: ['motorway', 'toll'], distance: 100000, duration: 4000, maneuver: { type: 'on ramp', bearing_after: 120, location: [106.9, -6.2] } },
                { name: 'Bundaran Cibiru', distance: 200, duration: 30, maneuver: { type: 'roundabout', location: [107.5, -6.9] } },
                { name: 'Jl. Raya Pasteur', distance: 500, duration: 45, maneuver: { type: 'merge', location: [107.55, -6.89] } },
                { name: 'Jl. A', distance: 100, duration: 15, maneuver: { type: 'turn', modifier: 'left' } },
                { name: 'Jl. B', distance: 100, duration: 15, maneuver: { type: 'turn', modifier: 'right' } },
                { name: 'Jl. C', distance: 100, duration: 15, maneuver: { type: 'turn', modifier: 'sharp left' } },
                { name: 'Jl. D', distance: 100, duration: 15, maneuver: { type: 'turn', modifier: 'sharp right' } },
                { name: 'Jl. E', distance: 100, duration: 15, maneuver: { type: 'turn', modifier: 'slight left' } },
                { name: 'Jl. F', distance: 100, duration: 15, maneuver: { type: 'turn', modifier: 'slight right' } },
                { name: 'Jl. G', distance: 100, duration: 15, maneuver: { type: 'turn', modifier: 'uturn' } },
                { name: 'Jl. H', distance: 100, duration: 15, maneuver: { type: 'turn', modifier: 'straight' } },
                { name: 'Jl. Asia Afrika', distance: 100, duration: 15, maneuver: { type: 'arrive' } },
              ],
            },
          ],
        },
      ],
    };

    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => sampleResponse,
    });
    globalThis.fetch = mockFetch as unknown as typeof fetch;

    const waypoints = [
      { lng: 106.8272, lat: -6.1754 },
      { lng: 107.6191, lat: -6.9175 },
    ];

    const carRoute = await fetchOsrmRoute(waypoints, 'car', false);
    expect(carRoute.engine).toBe('osrm-road-graph');
    expect(carRoute.tollSegments).toBe(1);
    expect(carRoute.steps[0].instruction).toContain('Mulai perjalanan');
    expect(carRoute.steps[carRoute.steps.length - 1].instruction).toContain('Tiba di tujuan');

    const motoRoute = await fetchOsrmRoute(waypoints, 'motorcycle', false);
    expect(motoRoute.durationSeconds).toBeLessThan(carRoute.durationSeconds);

    const truckRoute = await fetchOsrmRoute(waypoints, 'truck', false);
    expect(truckRoute.durationSeconds).toBeGreaterThan(carRoute.durationSeconds);

    // Retry without exclude when avoidTolls returns NoRoute
    mockFetch
      .mockResolvedValueOnce({ ok: true, json: async () => ({ code: 'NoRoute' }) })
      .mockResolvedValueOnce({ ok: true, json: async () => sampleResponse });
    const retried = await fetchOsrmRoute(waypoints, 'car', true);
    expect(retried.engine).toBe('osrm-road-graph');

    // HTTP failure without avoidTolls throws
    mockFetch.mockResolvedValueOnce({ ok: false, status: 503 });
    await expect(fetchOsrmRoute(waypoints, 'car', false)).rejects.toThrow('OSRM HTTP 503');
  });
});

describe('SpatialStore outside Jabodetabek reverse geocode', () => {
  it('returns coordinate label when far outside Jabodetabek', () => {
    const store = new SpatialStore();
    const res = store.reverseGeocode(115.2126, -8.6705);
    expect(res.label).toContain('-8.6705');
    expect(res.distanceMeters).toBeGreaterThan(30000);
  });
});
