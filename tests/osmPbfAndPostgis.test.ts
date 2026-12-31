import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../server/app.js';
import { authService } from '../server/services/authService.js';
import { osmPbfIndex } from '../server/services/osmPbfIndex.js';
import { postgisImportRunner } from '../server/services/postgisImportRunner.js';
import { extractPoisFromFeatureCollection, SpatialStore, spatialStore } from '../server/services/spatialStore.js';

// Minimal Protobuf encoder helpers for building a valid synthetic .osm.pbf fixture
function encodeVarint(value: bigint | number): Buffer {
  let n = typeof value === 'bigint' ? value : BigInt(value);
  const bytes: number[] = [];
  while (n >= 0x80n) {
    bytes.push(Number((n & 0x7fn) | 0x80n));
    n >>= 7n;
  }
  bytes.push(Number(n));
  return Buffer.from(bytes);
}

function encodeZigZag(value: bigint | number): bigint {
  const n = typeof value === 'bigint' ? value : BigInt(value);
  return (n << 1n) ^ (n >> 63n);
}

function encodeTag(fieldNumber: number, wireType: number): Buffer {
  return encodeVarint((fieldNumber << 3) | wireType);
}

function encodeLengthDelimited(fieldNumber: number, payload: Buffer): Buffer {
  return Buffer.concat([encodeTag(fieldNumber, 2), encodeVarint(payload.length), payload]);
}

function encodePackedZigZag(fieldNumber: number, values: bigint[]): Buffer {
  const body = Buffer.concat(values.map((v) => encodeVarint(encodeZigZag(v))));
  return encodeLengthDelimited(fieldNumber, body);
}

function encodePackedUint32(fieldNumber: number, values: number[]): Buffer {
  const body = Buffer.concat(values.map((v) => encodeVarint(v)));
  return encodeLengthDelimited(fieldNumber, body);
}

function buildBlobFrame(type: string, data: Buffer, compress = true): Buffer {
  const blobPayload = compress
    ? Buffer.concat([
        encodeTag(2, 0),
        encodeVarint(data.length),
        encodeLengthDelimited(3, zlib.deflateSync(data)),
      ])
    : encodeLengthDelimited(1, data);

  const headerPayload = Buffer.concat([
    encodeLengthDelimited(1, Buffer.from(type, 'utf8')),
    encodeTag(3, 0),
    encodeVarint(blobPayload.length),
  ]);

  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(headerPayload.length, 0);
  return Buffer.concat([lenBuf, headerPayload, blobPayload]);
}

function buildSyntheticIndonesiaOsmPbf(): Buffer {
  // StringTable: index 0 is always empty in OSM PBF
  const strings = [
    '',
    'name',
    'amenity',
    'fuel',
    'hospital',
    'SPBU Pertamina Pandeglang',
    'RSUD Berkah Pandeglang',
    'addr:city',
    'Pandeglang',
    'addr:suburb',
    'Kaduhejo',
    'addr:street',
    'Jl. Raya Labuan',
    'place',
    'town',
    'Alun-Alun Pandeglang',
    'shop',
    'supermarket',
    'Pasar Badak Pandeglang',
    'railway',
    'station',
    'Stasiun Rangkasbitung',
    'industrial',
    'warehouse',
    'Gudang Logistik Serang',
    'aeroway',
    'aerodrome',
    'Bandara Soekarno-Hatta Demo',
    'highway',
    'bus_stop',
    'Halte Menes',
  ];

  const stringTableBuf = Buffer.concat(
    strings.map((s) => encodeLengthDelimited(1, Buffer.from(s, 'utf8')))
  );

  const idx = (s: string) => strings.indexOf(s);

  // Regular Node: SPBU Pertamina Pandeglang right at -6.31734, 105.95022 (granularity = 100)
  const spbuLat = BigInt(Math.round(-6.31734 * 1e7));
  const spbuLon = BigInt(Math.round(105.95022 * 1e7));
  const regularNodeBuf = Buffer.concat([
    encodeTag(1, 0),
    encodeVarint(encodeZigZag(1001n)),
    encodePackedUint32(2, [idx('name'), idx('amenity'), idx('addr:city'), idx('addr:suburb'), idx('addr:street')]),
    encodePackedUint32(3, [idx('SPBU Pertamina Pandeglang'), idx('fuel'), idx('Pandeglang'), idx('Kaduhejo'), idx('Jl. Raya Labuan')]),
    encodeTag(8, 0),
    encodeVarint(encodeZigZag(spbuLat)),
    encodeTag(9, 0),
    encodeVarint(encodeZigZag(spbuLon)),
  ]);

  // DenseNodes covering hospital, town, supermarket, station, warehouse, bus_stop
  const denseNodesList: Array<{ id: bigint; lat: bigint; lon: bigint; kv: number[] }> = [
    {
      id: 2001n,
      lat: BigInt(Math.round(-6.312 * 1e7)),
      lon: BigInt(Math.round(105.961 * 1e7)),
      kv: [idx('name'), idx('RSUD Berkah Pandeglang'), idx('amenity'), idx('hospital'), idx('addr:city'), idx('Pandeglang')],
    },
    {
      id: 2002n,
      lat: BigInt(Math.round(-6.308 * 1e7)),
      lon: BigInt(Math.round(106.035 * 1e7)),
      kv: [idx('name'), idx('Alun-Alun Pandeglang'), idx('place'), idx('town'), idx('addr:city'), idx('Pandeglang')],
    },
    {
      id: 2003n,
      lat: BigInt(Math.round(-6.309 * 1e7)),
      lon: BigInt(Math.round(106.036 * 1e7)),
      kv: [idx('name'), idx('Pasar Badak Pandeglang'), idx('shop'), idx('supermarket'), idx('addr:city'), idx('Pandeglang')],
    },
    {
      id: 2004n,
      lat: BigInt(Math.round(-6.353 * 1e7)),
      lon: BigInt(Math.round(106.249 * 1e7)),
      kv: [idx('name'), idx('Stasiun Rangkasbitung'), idx('railway'), idx('station')],
    },
    {
      id: 2005n,
      lat: BigInt(Math.round(-6.12 * 1e7)),
      lon: BigInt(Math.round(106.15 * 1e7)),
      kv: [idx('name'), idx('Gudang Logistik Serang'), idx('industrial'), idx('warehouse')],
    },
    {
      id: 2006n,
      lat: BigInt(Math.round(-6.37 * 1e7)),
      lon: BigInt(Math.round(105.92 * 1e7)),
      kv: [idx('name'), idx('Halte Menes'), idx('highway'), idx('bus_stop')],
    },
  ];

  const idDeltas: bigint[] = [];
  const latDeltas: bigint[] = [];
  const lonDeltas: bigint[] = [];
  const keysVals: number[] = [];
  let prevId = 0n;
  let prevLat = 0n;
  let prevLon = 0n;

  for (const n of denseNodesList) {
    idDeltas.push(n.id - prevId);
    latDeltas.push(n.lat - prevLat);
    lonDeltas.push(n.lon - prevLon);
    prevId = n.id;
    prevLat = n.lat;
    prevLon = n.lon;
    keysVals.push(...n.kv, 0);
  }

  const denseBuf = Buffer.concat([
    encodePackedZigZag(1, idDeltas),
    encodePackedZigZag(8, latDeltas),
    encodePackedZigZag(9, lonDeltas),
    encodePackedUint32(10, keysVals),
  ]);

  const group1 = encodeLengthDelimited(1, regularNodeBuf);
  const group2 = encodeLengthDelimited(2, denseBuf);

  const primitiveBlock = Buffer.concat([
    encodeLengthDelimited(1, stringTableBuf),
    encodeLengthDelimited(2, group1),
    encodeLengthDelimited(2, group2),
  ]);

  const headerFrame = buildBlobFrame('OSMHeader', Buffer.alloc(0), false);
  const dataFrame = buildBlobFrame('OSMData', primitiveBlock, true);
  return Buffer.concat([headerFrame, dataFrame]);
}

describe('OSM PBF spatial grid indexer & unified PostGIS/import search', () => {
  let tmpDir = '';
  let indexDir = '';
  let pbfPath = '';
  let adminToken = '';
  const app = createApp();

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'andalasgeo-pbf-'));
    indexDir = path.join(tmpDir, '.index');
    pbfPath = path.join(tmpDir, 'indonesia.osm.pbf');
    fs.writeFileSync(pbfPath, buildSyntheticIndonesiaOsmPbf());

    osmPbfIndex.configureForTests({ dataDirs: [tmpDir], indexDir });
    spatialStore.resetLayersForTests();
    authService.resetForTests();

    const setup = await request(app).post('/api/v1/auth/setup').send({
      email: 'pbfadmin@andalasgeo.test',
      password: 'StrongPassword123!',
    });
    expect(setup.status).toBe(201);
    adminToken = setup.body.token;
  });

  afterAll(() => {
    osmPbfIndex.configureForTests(null);
    spatialStore.resetLayersForTests();
    if (tmpDir && fs.existsSync(tmpDir)) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('builds a lightweight spatial grid index from binary .osm.pbf and serves Pandeglang reverse geocode & POI search', async () => {
    const manifest = await osmPbfIndex.rebuildIndex();
    expect(manifest.indexedCount).toBe(7);
    expect(manifest.gridCells).toBeGreaterThanOrEqual(1);

    const status = osmPbfIndex.getStatus();
    expect(status.available).toBe(true);
    expect(status.indexed).toBe(true);
    expect(status.stale).toBe(false);

    // Reverse geocode at exact user screenshot coordinate (-6.31734, 105.95022)
    const revRes = await request(app)
      .get('/api/v1/reverse?lat=-6.31734&lng=105.95022')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(revRes.status).toBe(200);
    expect(revRes.body.result.source).toBe('osm-pbf');
    expect(revRes.body.result.label).toBe('SPBU Pertamina Pandeglang');
    expect(revRes.body.result.city).toBe('Pandeglang');
    expect(revRes.body.result.distanceMeters).toBeLessThan(100);

    // Forward geocode & autocomplete hit OSM PBF entries
    const geoRes = await request(app)
      .get('/api/v1/geocode?q=RSUD%20Berkah')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(geoRes.status).toBe(200);
    expect(geoRes.body.result.source).toBe('osm-pbf');
    expect(geoRes.body.result.category).toBe('rumah_sakit');

    // Radius POI search from Pandeglang coordinate
    const poisRes = await request(app)
      .get('/api/v1/pois?lat=-6.31734&lng=105.95022&radius=5000&category=spbu')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(poisRes.status).toBe(200);
    expect(poisRes.body.results.some((p: { name: string }) => p.name === 'SPBU Pertamina Pandeglang')).toBe(true);
  });

  it('extracts centroids from imported GeoJSON layers, includes them in geocode/reverse/POI search, and removes on delete', async () => {
    const store = new SpatialStore();
    const fc = {
      type: 'FeatureCollection' as const,
      features: [
        {
          type: 'Feature' as const,
          properties: { name: 'Klinik Harapan Binuangeun', category: 'klinik', city: 'Lebak', district: 'Wanasalam' },
          geometry: { type: 'Point' as const, coordinates: [105.885, -6.842] },
        },
        {
          type: 'Feature' as const,
          properties: { name: 'Zona Gudang Cilegon Barat', jenis: 'gudang', kota: 'Cilegon' },
          geometry: {
            type: 'Polygon' as const,
            coordinates: [
              [
                [106.0, -6.02],
                [106.02, -6.02],
                [106.02, -6.0],
                [106.0, -6.0],
                [106.0, -6.02],
              ],
            ],
          },
        },
      ],
    };

    const extracted = extractPoisFromFeatureCollection('layer_test', 'Banten Import', fc);
    expect(extracted.length).toBe(2);
    expect(extracted[0].category).toBe('rumah_sakit');
    expect(extracted[1].category).toBe('gudang');

    const layer = await store.importLayer({
      name: 'Banten Import',
      color: '#0369A1',
      data: fc,
    });

    const auto = await store.autocompleteAsync('Binuangeun', 5);
    expect(auto.some((p) => p.name === 'Klinik Harapan Binuangeun' && p.source === 'postgis-import')).toBe(true);

    const rev = await store.reverseGeocodeAsync(105.8851, -6.8421);
    expect(rev.source).toBe('postgis-import');
    expect(rev.label).toBe('Klinik Harapan Binuangeun');

    const pois = await store.searchPoisAsync({ query: 'Cilegon Barat', category: 'gudang' });
    expect(pois.some((p) => p.name === 'Zona Gudang Cilegon Barat')).toBe(true);

    await store.deleteLayer(layer.id);
    const afterDelete = await store.searchPoisAsync({ query: 'Binuangeun' });
    expect(afterDelete.some((p) => p.name === 'Klinik Harapan Binuangeun')).toBe(false);
  });

  it('exposes /index/status, /index/osm-pbf/rebuild, and safely guards /index/postgis-import', async () => {
    const unauth = await request(app).get('/api/v1/index/status');
    expect(unauth.status).toBe(401);

    const statusRes = await request(app)
      .get('/api/v1/index/status')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.osmPbf.indexed).toBe(true);
    expect(statusRes.body.osmPbf.indexedCount).toBe(7);
    expect(statusRes.body.postgis.driver).toBe('memory-spatial');
    expect(statusRes.body.optionalPostgisImport.enabled).toBe(false);

    const importBlocked = await request(app)
      .post('/api/v1/index/postgis-import')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ engine: 'osm2pgsql' });
    expect(importBlocked.status).toBe(409);
    expect(postgisImportRunner.getStatus().enabled).toBe(false);

    const rebuildRes = await request(app)
      .post('/api/v1/index/osm-pbf/rebuild')
      .set('Authorization', `Bearer ${adminToken}`);
    expect([202, 409]).toContain(rebuildRes.status);

    // Wait briefly for background rebuild to finish before afterAll cleans tmpDir
    await new Promise((r) => setTimeout(r, 120));
  });

  it('returns honest coord fallback when coordinate is far outside OSM PBF, imported layers, and Jabodetabek', () => {
    const store = new SpatialStore();
    const far = store.reverseGeocode(128.17, -3.69); // Ambon, outside synthetic PBF
    expect(far.source).toBe('coord');
    expect(far.label).toContain('Koordinat');
  });

  it('exercises osmPbfIndex search filters, uncompressed blobs, and edge cases', async () => {
    const noMatch = osmPbfIndex.reverseGeocode(128.17, -3.69, 5000);
    expect(noMatch).toBeNull();

    const byCity = await osmPbfIndex.search({ city: 'Pandeglang', limit: 10 });
    expect(byCity.length).toBeGreaterThanOrEqual(3);

    const byQueryNoOrigin = await osmPbfIndex.search({ query: 'Alun', limit: 5 });
    expect(byQueryNoOrigin.some((p) => p.name.includes('Alun-Alun'))).toBe(true);

    const byQueryWithOrigin = await osmPbfIndex.search({
      query: 'Pasar',
      lng: 106.03,
      lat: -6.31,
      limit: 5,
    });
    expect(byQueryWithOrigin.some((p) => p.distanceMeters !== undefined)).toBe(true);

    const emptyQ = await osmPbfIndex.search({ limit: 5 });
    expect(emptyQ.length).toBeGreaterThan(0);

    const byRadiusMiss = await osmPbfIndex.search({
      category: 'bandara',
      lng: 105.95,
      lat: -6.31,
      radiusMeters: 2000,
    });
    expect(byRadiusMiss.length).toBe(0);

    await expect(osmPbfIndex.rebuildIndex(path.join(tmpDir, 'missing.osm.pbf'))).rejects.toThrow();

    // Ensure auto-index skips when already indexed and fresh
    expect(await osmPbfIndex.ensureAutoIndexed()).toBe(false);
  });

  it('exercises postgisImportRunner guard branches safely', () => {
    const prev = process.env.ENABLE_OSM_POSTGIS_IMPORT;
    try {
      process.env.ENABLE_OSM_POSTGIS_IMPORT = 'true';
      expect(postgisImportRunner.isEnabled()).toBe(true);
      const res = postgisImportRunner.start('osm2pgsql');
      expect(res.started).toBe(false); // binary not installed in container
      const resImposm = postgisImportRunner.start('imposm');
      expect(resImposm.started).toBe(false);
    } finally {
      if (prev === undefined) delete process.env.ENABLE_OSM_POSTGIS_IMPORT;
      else process.env.ENABLE_OSM_POSTGIS_IMPORT = prev;
    }
  });

  it('executes parameterized PostGIS SQL queries on SpatialStore when a pgPool is connected', async () => {
    const executedSql: string[] = [];
    const fakeClient = {
      query: async (sql: string) => {
        executedSql.push(sql);
        return { rows: [] };
      },
      release: () => {},
    };
    const fakePool = {
      query: async (sql: string) => {
        executedSql.push(sql);
        if (sql.includes('FROM custom_layers')) {
          return {
            rows: [
              {
                id: 'layer_pg1',
                name: 'PG Layer',
                description: 'Loaded from PostGIS',
                color: '#0F766E',
                geometry_type: 'Point',
                feature_count: 1,
                visible: true,
                source: 'import',
                created_at: new Date(),
              },
            ],
          };
        }
        if (sql.includes('FROM custom_layer_features')) {
          return {
            rows: [
              {
                properties: { name: 'Toko PG' },
                geom_json: JSON.stringify({ type: 'Point', coordinates: [106.0, -6.3] }),
              },
            ],
          };
        }
        if (sql.includes('FROM pois') && sql.includes('distance_meters')) {
          return {
            rows: [
              {
                id: 'poi_pg1',
                name: 'SPBU PG Serang',
                address: 'Jl. Serang',
                district: 'Serang',
                city: 'Serang',
                category: 'spbu',
                postal_code: '42111',
                layer_id: 'layer_pg1',
                lng: 106.15,
                lat: -6.12,
                distance_meters: 120,
              },
            ],
          };
        }
        if (sql.includes('FROM pois')) {
          return {
            rows: [
              {
                id: 'poi_pg1',
                name: 'SPBU PG Serang',
                address: 'Jl. Serang',
                district: 'Serang',
                city: 'Serang',
                category: 'spbu',
                postal_code: '42111',
                source: 'import',
                layer_id: 'layer_pg1',
                lng: 106.15,
                lat: -6.12,
              },
            ],
          };
        }
        if (sql.includes('FROM uploaded_datasets')) {
          return {
            rows: [
              {
                filename: 'sample.geojson',
                type: 'geojson',
                size_bytes: '512',
                indexed_status: 'postgis-imported',
                imported_layer_id: 'layer_pg1',
                imported_feature_count: 1,
                uploaded_at: new Date(),
              },
            ],
          };
        }
        return { rows: [] };
      },
      connect: async () => fakeClient,
      end: async () => {},
    };

    const pgStore = new SpatialStore();
    (pgStore as unknown as { pgPool: unknown }).pgPool = fakePool;
    await pgStore.ensureReady();

    expect(pgStore.getDriver()).toBe('postgis');
    expect(pgStore.getPostgisStatus().connected).toBe(true);
    expect(pgStore.getUploadedDatasetMeta('sample.geojson')?.importedLayerId).toBe('layer_pg1');

    const imported = await pgStore.importLayer({
      name: 'PG Imported',
      data: {
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            properties: { name: 'Depot Serang', category: 'depot', city: 'Serang' },
            geometry: { type: 'Point', coordinates: [106.16, -6.13] },
          },
        ],
      },
    });
    expect(executedSql.some((s) => s.includes('INSERT INTO custom_layers'))).toBe(true);
    expect(executedSql.some((s) => s.includes('ST_GeomFromGeoJSON'))).toBe(true);
    expect(executedSql.some((s) => s.includes('INSERT INTO pois'))).toBe(true);

    const searchRes = await pgStore.searchPoisAsync({
      query: 'SPBU',
      category: 'spbu',
      city: 'Serang',
      lng: 106.15,
      lat: -6.12,
      radiusMeters: 5000,
    });
    expect(searchRes.some((p) => p.name === 'SPBU PG Serang')).toBe(true);

    const revPg = await pgStore.reverseGeocodeAsync(106.15, -6.12);
    expect(['osm-pbf', 'postgis-import']).toContain(revPg.source);

    await pgStore.toggleLayerVisibility(imported.id, false);
    await pgStore.recordUploadedDataset({
      filename: 'new.pmtiles',
      type: 'pmtiles',
      sizeBytes: 1024,
      uploadedAt: new Date().toISOString(),
      storagePath: '/data/new.pmtiles',
    });
    await pgStore.deleteUploadedDatasetMetadata('new.pmtiles');
    await pgStore.deleteLayer(imported.id);
    await pgStore.close();

    expect(executedSql.some((s) => s.includes('INSERT INTO uploaded_datasets'))).toBe(true);
    expect(executedSql.some((s) => s.includes('DELETE FROM uploaded_datasets'))).toBe(true);
    expect(executedSql.some((s) => s.includes('DELETE FROM pois WHERE layer_id'))).toBe(true);
  });
});
