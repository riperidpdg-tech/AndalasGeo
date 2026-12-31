import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../server/app.js';
import { authService } from '../server/services/authService.js';
import { normalizeGeoJsonPayload, parseGeoJsonFileStream } from '../server/services/geoJsonParser.js';
import {
  extractPoisFromFeatureCollection,
  extractSinglePoiFromFeature,
  spatialStore,
} from '../server/services/spatialStore.js';
import { importExistingGeoJsonDataset } from '../server/services/uploadService.js';

describe('GeoJSON streaming parser, normalization, and upload/import pipeline', () => {
  const app = createApp();
  let adminToken = '';
  let tmpDir = '';

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'andalasgeo-gj-'));
    spatialStore.resetLayersForTests();
    authService.resetForTests();

    const setup = await request(app).post('/api/v1/auth/setup').send({
      email: 'gjadmin@andalasgeo.test',
      password: 'StrongPassword123!',
    });
    expect(setup.status).toBe(201);
    adminToken = setup.body.token;
  });

  afterAll(() => {
    spatialStore.resetLayersForTests();
    if (tmpDir && fs.existsSync(tmpDir)) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('normalizes FeatureCollection with null properties/geometries, GeometryCollection, single Feature, bare Geometry, and array', () => {
    const fc = normalizeGeoJsonPayload({
      type: 'FeatureCollection',
      features: [
        { type: 'Feature', id: 'f1', properties: null, geometry: { type: 'Point', coordinates: [105.95, -6.31] } },
        { type: 'Feature', properties: { name: 'Null Geom' }, geometry: null },
        {
          type: 'Feature',
          properties: { name: 'GC Feature' },
          geometry: {
            type: 'GeometryCollection',
            geometries: [
              { type: 'Point', coordinates: [106.0, -6.2] },
              {
                type: 'LineString',
                coordinates: [
                  [106.0, -6.2],
                  [106.1, -6.25],
                ],
              },
            ],
          },
        },
      ],
    });
    expect(fc.length).toBe(3);
    expect(fc[0].properties.id).toBe('f1');

    const single = normalizeGeoJsonPayload({
      type: 'Feature',
      properties: { name: 'Single Feature' },
      geometry: { type: 'Point', coordinates: [106.82, -6.18] },
    });
    expect(single.length).toBe(1);

    const bare = normalizeGeoJsonPayload({ type: 'Point', coordinates: [106.82, -6.18] });
    expect(bare.length).toBe(1);

    const arr = normalizeGeoJsonPayload([
      { type: 'Feature', properties: { name: 'Arr 1' }, geometry: { type: 'Point', coordinates: [106.8, -6.2] } },
    ]);
    expect(arr.length).toBe(1);
    expect(normalizeGeoJsonPayload(null)).toEqual([]);
  });

  it('streams UTF-8 BOM FeatureCollection and single Feature fallback files cleanly', async () => {
    const fcPath = path.join(tmpDir, 'bom-fc.geojson');
    const bomFc =
      '\uFEFF' +
      JSON.stringify({
        type: 'FeatureCollection',
        features: [
          { type: 'Feature', properties: null, geometry: { type: 'Point', coordinates: [105.95, -6.31] } },
          { type: 'Feature', properties: { name: 'NoGeom' }, geometry: null },
          { type: 'Feature', properties: { name: 'SPBU Escaped "Quote"' }, geometry: { type: 'Point', coordinates: [105.96, -6.32] } },
        ],
      });
    fs.writeFileSync(fcPath, bomFc, 'utf8');

    const summary = await parseGeoJsonFileStream(fcPath, { previewLimit: 1 });
    expect(summary.totalFeatures).toBe(3);
    expect(summary.validFeatures).toBe(2);
    expect(summary.skippedInvalid).toBe(1);
    expect(summary.previewTruncated).toBe(true);
    expect(summary.previewFeatures.length).toBe(1);
    expect(summary.center).toEqual({ lng: 105.95, lat: -6.31 });

    // Single Feature fallback (no "features" array)
    const singlePath = path.join(tmpDir, 'single.geojson');
    fs.writeFileSync(
      singlePath,
      '\uFEFF' + JSON.stringify({ type: 'Feature', properties: { name: 'Titik Tunggal' }, geometry: { type: 'Point', coordinates: [107.61, -6.91] } }),
      'utf8'
    );
    const singleSummary = await parseGeoJsonFileStream(singlePath);
    expect(singleSummary.validFeatures).toBe(1);
    expect(singleSummary.center).toEqual({ lng: 107.61, lat: -6.91 });
  });

  it('accepts >500 features, BOM, and null properties on /layers/import and auto-imports via /uploads', async () => {
    const manyFeatures = Array.from({ length: 650 }, (_, i) => ({
      type: 'Feature',
      properties: i % 2 === 0 ? null : { name: `Titik ${i}`, city: 'Serang' },
      geometry: { type: 'Point', coordinates: [106.1 + i * 0.0001, -6.12] },
    }));

    const importRes = await request(app)
      .post('/api/v1/layers/import')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Batch 650 Titik',
        data: { type: 'FeatureCollection', features: manyFeatures },
      });
    expect(importRes.status).toBe(201);
    expect(importRes.body.layer.featureCount).toBe(650);

    // Reject empty geometry collection on /layers/import
    const badImport = await request(app)
      .post('/api/v1/layers/import')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Kosong',
        data: { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: null }] },
      });
    expect(badImport.status).toBe(400);

    // Streaming upload with BOM + single Feature auto-imports cleanly
    const bomSingle =
      '\uFEFF' +
      JSON.stringify({
        type: 'Feature',
        properties: { name: 'SPBU Upload BOM', category: 'spbu', city: 'Pandeglang' },
        geometry: { type: 'Point', coordinates: [105.95022, -6.31734] },
      });
    const upRes = await request(app)
      .post('/api/v1/uploads')
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('file', Buffer.from(bomSingle, 'utf8'), 'bom-single-test.geojson');
    expect(upRes.status).toBe(201);
    expect(upRes.body.dataset.importedLayerId).toBeTruthy();
    expect(upRes.body.dataset.importedFeatureCount).toBe(1);

    // Verify imported feature is immediately searchable via reverse geocode & POI search
    const revRes = await request(app)
      .get('/api/v1/reverse?lat=-6.31734&lng=105.95022')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(revRes.status).toBe(200);
    expect(revRes.body.result.label).toBe('SPBU Upload BOM');

    // Also test re-import endpoint for already-stored file on disk
    const reimport = await request(app)
      .post(`/api/v1/uploads/${upRes.body.dataset.filename}/import`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ layerName: 'Reimported Layer' });
    expect(reimport.status).toBe(201);
    expect(reimport.body.dataset.importedFeatureCount).toBe(1);

    // Clean up uploaded test file & layers
    await request(app)
      .delete(`/api/v1/uploads/${upRes.body.dataset.filename}`)
      .set('Authorization', `Bearer ${adminToken}`);
    await request(app)
      .delete(`/api/v1/layers/${importRes.body.layer.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    await request(app)
      .delete(`/api/v1/layers/${upRes.body.dataset.importedLayerId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    await request(app)
      .delete(`/api/v1/layers/${reimport.body.dataset.importedLayerId}`)
      .set('Authorization', `Bearer ${adminToken}`);
  });

  it('rejects GeoJSON uploads with zero valid geometries and handles missing re-import file', async () => {
    const emptyGeo = JSON.stringify({
      type: 'FeatureCollection',
      features: [{ type: 'Feature', properties: { name: 'Empty' }, geometry: null }],
    });
    const badUp = await request(app)
      .post('/api/v1/uploads')
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('file', Buffer.from(emptyGeo, 'utf8'), 'no-geom.geojson');
    expect(badUp.status).toBe(400);

    await expect(importExistingGeoJsonDataset('missing.geojson', [tmpDir])).rejects.toThrow();
    await expect(importExistingGeoJsonDataset('tiles.pmtiles', [tmpDir])).rejects.toThrow();
  });

  it('maps Indonesian admin boundary properties (province/district/sub_district/village) and imports >25,000 features without truncation', async () => {
    const samplePolygonFeature = {
      type: 'Feature' as const,
      properties: {
        province: 'PAPUA BARAT',
        district: 'TELUK WONDAMA',
        sub_district: 'RASIEI',
        village: 'SENDERAWOY',
      },
      geometry: {
        type: 'Polygon' as const,
        coordinates: [
          [
            [134.5599, -2.9078],
            [134.5093, -2.8958],
            [134.4711, -2.9408],
            [134.6544, -2.9391],
            [134.6503, -2.9058],
            [134.5599, -2.9078],
          ],
        ],
      },
    };

    const poi = extractSinglePoiFromFeature('layer_admin', 'Batas Wilayah', samplePolygonFeature, 0);
    expect(poi).not.toBeNull();
    expect(poi!.name).toBe('SENDERAWOY');
    expect(poi!.district).toBe('RASIEI');
    expect(poi!.city).toBe('TELUK WONDAMA');
    expect(poi!.address).toBe('SENDERAWOY, RASIEI, TELUK WONDAMA, PAPUA BARAT');

    // Verify extraction does NOT stop at the old 25,000 cap
    const totalCount = 26500;
    const bulkFeatures = Array.from({ length: totalCount }, (_, i) => ({
      type: 'Feature' as const,
      properties: {
        province: 'PAPUA BARAT',
        district: 'TELUK WONDAMA',
        sub_district: 'RASIEI',
        village: `DESA_${i}`,
      },
      geometry: {
        type: 'Point' as const,
        coordinates: [134.4 + (i % 200) * 0.001, -2.9 - Math.floor(i / 200) * 0.001],
      },
    }));

    const extracted = extractPoisFromFeatureCollection('layer_bulk', 'Batas RI', {
      type: 'FeatureCollection',
      features: bulkFeatures,
    });
    expect(extracted.length).toBe(totalCount);
    expect(extracted[totalCount - 1].name).toBe(`DESA_${totalCount - 1}`);

    // Verify upload streaming path preserves all features above 25,000 and supports search
    const adminGeoPath = path.join(tmpDir, 'batas-admin-test.geojson');
    fs.writeFileSync(
      adminGeoPath,
      JSON.stringify({
        type: 'FeatureCollection',
        features: [samplePolygonFeature, ...bulkFeatures.slice(0, 25500)],
      }),
      'utf8'
    );
    const imp = await importExistingGeoJsonDataset('batas-admin-test.geojson', [tmpDir]);
    expect(imp.dataset.importedFeatureCount).toBe(25501);
    expect(spatialStore.getPostgisStatus().importedPoisCount).toBeGreaterThanOrEqual(25501);

    const search = await request(app)
      .get('/api/v1/pois?q=SENDERAWOY')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(search.status).toBe(200);
    expect(search.body.results.some((item: { name: string }) => item.name === 'SENDERAWOY')).toBe(true);

    const rev = await request(app)
      .get('/api/v1/reverse?lat=-2.9162&lng=134.5675')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(rev.status).toBe(200);
    expect(rev.body.result.label).toBe('SENDERAWOY');

    if (imp.dataset.importedLayerId) {
      await spatialStore.deleteLayer(imp.dataset.importedLayerId);
    }
  });
});
