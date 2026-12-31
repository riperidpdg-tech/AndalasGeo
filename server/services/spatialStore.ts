import crypto from 'node:crypto';
import { Pool } from 'pg';
import {
  CustomLayer,
  GeoDataSource,
  GeoJsonFeatureCollection,
  PoiCategory,
  PoiItem,
  ReverseGeocodeResult,
  UploadedDatasetRecord,
} from '../../src/shared/types.js';
import { SEED_LAYERS, SEED_POIS } from '../data/jabodetabekGraph.js';
import { haversineMeters } from './geoMath.js';
import { osmPbfIndex } from './osmPbfIndex.js';

const VALID_CATEGORIES = new Set<PoiCategory>([
  'gudang',
  'pelabuhan',
  'bandara',
  'ritel',
  'spbu',
  'rumah_sakit',
  'stasiun',
  'kantor',
]);

function inferFeatureCategory(props: Record<string, unknown>): PoiCategory {
  const raw = String(props.category || props.kategori || props.amenity || props.type || props.jenis || '')
    .trim()
    .toLowerCase();
  if (VALID_CATEGORIES.has(raw as PoiCategory)) return raw as PoiCategory;
  if (raw.includes('spbu') || raw.includes('fuel') || raw.includes('pertamina')) return 'spbu';
  if (raw.includes('rs') || raw.includes('rumah sakit') || raw.includes('hospital') || raw.includes('klinik') || raw.includes('clinic')) {
    return 'rumah_sakit';
  }
  if (raw.includes('gudang') || raw.includes('warehouse') || raw.includes('depot') || raw.includes('hub')) return 'gudang';
  if (raw.includes('pelabuhan') || raw.includes('port') || raw.includes('ferry')) return 'pelabuhan';
  if (raw.includes('bandara') || raw.includes('airport')) return 'bandara';
  if (raw.includes('stasiun') || raw.includes('station') || raw.includes('terminal')) return 'stasiun';
  if (raw.includes('toko') || raw.includes('ritel') || raw.includes('retail') || raw.includes('shop') || raw.includes('mall')) {
    return 'ritel';
  }
  return 'kantor';
}

function extractGeometryCentroid(geometry: { type: string; coordinates: unknown }): { lng: number; lat: number } | null {
  const points: Array<[number, number]> = [];
  const walk = (node: unknown) => {
    if (!Array.isArray(node)) return;
    if (
      node.length >= 2 &&
      typeof node[0] === 'number' &&
      typeof node[1] === 'number' &&
      Number.isFinite(node[0]) &&
      Number.isFinite(node[1])
    ) {
      if (node[0] >= -180 && node[0] <= 180 && node[1] >= -90 && node[1] <= 90) {
        points.push([node[0], node[1]]);
      }
      return;
    }
    for (const child of node) walk(child);
  };

  walk(geometry.coordinates);
  if (points.length === 0) return null;

  let sumLng = 0;
  let sumLat = 0;
  for (const [lng, lat] of points) {
    sumLng += lng;
    sumLat += lat;
  }
  return {
    lng: Number((sumLng / points.length).toFixed(6)),
    lat: Number((sumLat / points.length).toFixed(6)),
  };
}

export const DEFAULT_MAX_IMPORT_POIS = 250000;

function readPropString(props: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    const val = props[key];
    if (typeof val === 'string' && val.trim()) return val.trim();
    if (typeof val === 'number' && Number.isFinite(val)) return String(val);
  }
  return '';
}

export function extractSinglePoiFromFeature(
  layerId: string,
  layerName: string,
  feature: GeoJsonFeatureCollection['features'][number],
  idx: number
): PoiItem | null {
  if (!feature || !feature.geometry) return null;
  const center = extractGeometryCentroid(feature.geometry);
  if (!center) return null;
  const props = (feature.properties || {}) as Record<string, unknown>;

  const explicitName = readPropString(props, ['name', 'nama', 'label', 'title', 'ref']);
  const village = readPropString(props, ['village', 'kelurahan', 'desa', 'wadmkd', 'namobj']);
  const subDistrict = readPropString(props, [
    'sub_district',
    'subdistrict',
    'kecamatan',
    'wadmkc',
    'suburb',
  ]);
  const regencyOrCity = readPropString(props, [
    'city',
    'kota',
    'kabupaten',
    'regency',
    'wadmkk',
  ]);
  const rawDistrict = readPropString(props, ['district']);
  const province = readPropString(props, ['province', 'provinsi', 'wadmpr']);

  const hasAdminHierarchy = Boolean(village || subDistrict || province);
  const rawName =
    explicitName ||
    village ||
    subDistrict ||
    regencyOrCity ||
    rawDistrict ||
    province ||
    `${layerName} #${idx + 1}`;
  if (!rawName) return null;

  // In Indonesian admin GeoJSON schemas (province/district/sub_district/village),
  // "sub_district" is kecamatan and "district" is kabupaten/kota.
  const district = subDistrict || rawDistrict || layerName;
  const city =
    regencyOrCity ||
    (subDistrict || village ? rawDistrict || province : province) ||
    'Layer Impor';

  const explicitAddress = readPropString(props, ['address', 'alamat', 'description']);
  let address = explicitAddress;
  if (!address) {
    if (hasAdminHierarchy) {
      const seen = new Set<string>();
      const parts: string[] = [];
      for (const candidate of [rawName, village, subDistrict, city, province]) {
        const clean = candidate.trim();
        if (!clean) continue;
        const key = clean.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        parts.push(clean);
      }
      address = parts.join(', ');
    } else {
      address = `${rawName}, ${city}`;
    }
  }

  const postalCode = readPropString(props, ['postalCode', 'kode_pos', 'postcode']);

  return {
    id: `imp_${layerId}_${idx}`,
    name: rawName,
    address,
    district,
    city,
    category: inferFeatureCategory(props),
    lng: center.lng,
    lat: center.lat,
    postalCode,
    source: 'postgis-import',
    layerId,
  };
}

export function extractPoisFromFeatureCollection(
  layerId: string,
  layerName: string,
  fc: GeoJsonFeatureCollection,
  maxPois = DEFAULT_MAX_IMPORT_POIS
): PoiItem[] {
  const extracted: PoiItem[] = [];
  for (let idx = 0; idx < fc.features.length && extracted.length < maxPois; idx += 1) {
    const poi = extractSinglePoiFromFeature(layerId, layerName, fc.features[idx], idx);
    if (poi) extracted.push(poi);
  }
  return extracted;
}

function scorePoiMatch(poi: PoiItem, q: string): number {
  const nameL = poi.name.toLowerCase();
  const addrL = poi.address.toLowerCase();
  const distL = poi.district.toLowerCase();
  const cityL = poi.city.toLowerCase();
  const catL = poi.category.toLowerCase();
  let score = 0;

  if (nameL.startsWith(q)) score += 100;
  else if (nameL.includes(q)) score += 60;
  if (distL.includes(q)) score += 35;
  if (cityL.includes(q)) score += 30;
  if (addrL.includes(q)) score += 25;
  if (catL.includes(q)) score += 20;
  if (poi.postalCode && poi.postalCode.includes(q)) score += 15;

  return score;
}

export class SpatialStore {
  private seedPois: PoiItem[] = SEED_POIS.map((p) => ({ ...p, source: 'seed' as GeoDataSource }));
  private importedPois: PoiItem[] = [];
  private layers: CustomLayer[] = SEED_LAYERS.map((l) => ({
    ...l,
    data: JSON.parse(JSON.stringify(l.data)) as GeoJsonFeatureCollection,
  }));
  private uploadedMeta = new Map<string, UploadedDatasetRecord>();
  private pgPool: Pool | null = null;
  private driver: 'memory-spatial' | 'postgis' = 'memory-spatial';
  private lastError: string | null = null;
  private readyPromise: Promise<void> | null = null;
  private postgisImportedPoisCount: number | null = null;

  constructor(databaseUrl?: string) {
    if (databaseUrl && databaseUrl.trim().length > 0) {
      try {
        this.pgPool = new Pool({
          connectionString: databaseUrl,
          max: 8,
          connectionTimeoutMillis: 3000,
        });
      } catch (err) {
        this.lastError = err instanceof Error ? err.message : 'Gagal membuat koneksi pool PostGIS.';
        this.driver = 'memory-spatial';
      }
    }
  }

  getDriver(): 'memory-spatial' | 'postgis' {
    return this.driver;
  }

  async ensureReady(): Promise<void> {
    if (!this.pgPool) return;
    if (!this.readyPromise) {
      this.readyPromise = this.initPostgis();
    }
    await this.readyPromise;
  }

  private async initPostgis(): Promise<void> {
    if (!this.pgPool) return;
    try {
      await this.pgPool.query('CREATE EXTENSION IF NOT EXISTS postgis');
      await this.pgPool.query(`
        CREATE TABLE IF NOT EXISTS pois (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          address TEXT NOT NULL,
          district TEXT NOT NULL,
          city TEXT NOT NULL,
          category TEXT NOT NULL,
          postal_code TEXT NOT NULL DEFAULT '',
          source TEXT NOT NULL DEFAULT 'import',
          layer_id TEXT,
          geom GEOMETRY(Point, 4326) NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        ALTER TABLE pois ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'import';
        ALTER TABLE pois ADD COLUMN IF NOT EXISTS layer_id TEXT;
        CREATE INDEX IF NOT EXISTS idx_pois_geom_gist ON pois USING GIST (geom);
        CREATE INDEX IF NOT EXISTS idx_pois_source ON pois (source);
        CREATE INDEX IF NOT EXISTS idx_pois_layer_id ON pois (layer_id);

        CREATE TABLE IF NOT EXISTS custom_layers (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          color TEXT NOT NULL DEFAULT '#0F766E',
          geometry_type TEXT NOT NULL,
          feature_count INTEGER NOT NULL DEFAULT 0,
          visible BOOLEAN NOT NULL DEFAULT TRUE,
          source TEXT NOT NULL DEFAULT 'import',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS custom_layer_features (
          id BIGSERIAL PRIMARY KEY,
          layer_id TEXT NOT NULL REFERENCES custom_layers(id) ON DELETE CASCADE,
          properties JSONB NOT NULL DEFAULT '{}'::jsonb,
          geom GEOMETRY(Geometry, 4326) NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_custom_layer_features_geom_gist ON custom_layer_features USING GIST (geom);

        CREATE TABLE IF NOT EXISTS uploaded_datasets (
          filename TEXT PRIMARY KEY,
          type TEXT NOT NULL,
          size_bytes BIGINT NOT NULL,
          storage_path TEXT NOT NULL,
          indexed_status TEXT NOT NULL DEFAULT 'ready',
          imported_layer_id TEXT,
          imported_feature_count INTEGER,
          uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);

      this.driver = 'postgis';
      this.lastError = null;
      await this.hydrateFromPostgis();
    } catch (err) {
      this.driver = 'memory-spatial';
      this.lastError = err instanceof Error ? err.message : 'PostGIS tidak tersedia, memakai indeks memori.';
    }
  }

  private async hydrateFromPostgis(): Promise<void> {
    if (!this.pgPool || this.driver !== 'postgis') return;

    // Load custom layers & features
    const layersRes = await this.pgPool.query<{
      id: string;
      name: string;
      description: string;
      color: string;
      geometry_type: string;
      feature_count: number;
      visible: boolean;
      source: 'seed' | 'import' | 'api';
      created_at: Date;
    }>('SELECT * FROM custom_layers ORDER BY created_at DESC');

    const loadedLayers: CustomLayer[] = [];
    for (const row of layersRes.rows) {
      const featRes = await this.pgPool.query<{
        properties: Record<string, unknown>;
        geom_json: string;
      }>(
        'SELECT properties, ST_AsGeoJSON(geom) AS geom_json FROM custom_layer_features WHERE layer_id = $1 ORDER BY id ASC LIMIT 5000',
        [row.id]
      );
      loadedLayers.push({
        id: row.id,
        name: row.name,
        description: row.description,
        color: row.color,
        geometryType: row.geometry_type,
        featureCount: row.feature_count,
        visible: row.visible,
        source: row.source,
        createdAt: new Date(row.created_at).toISOString(),
        data: {
          type: 'FeatureCollection',
          features: featRes.rows.map((f) => ({
            type: 'Feature',
            geometry: JSON.parse(f.geom_json),
            properties: f.properties || {},
          })),
        },
      });
    }

    if (loadedLayers.length > 0) {
      const seedLayersCopy = SEED_LAYERS.filter((s) => !loadedLayers.some((l) => l.id === s.id)).map((l) => ({
        ...l,
        data: JSON.parse(JSON.stringify(l.data)) as GeoJsonFeatureCollection,
      }));
      this.layers = [...loadedLayers, ...seedLayersCopy];
    }

    // Load imported POIs into fast local cache as well
    const poiRes = await this.pgPool.query<{
      id: string;
      name: string;
      address: string;
      district: string;
      city: string;
      category: PoiCategory;
      postal_code: string;
      source: string;
      layer_id: string | null;
      lng: number;
      lat: number;
    }>(
      `SELECT id, name, address, district, city, category, postal_code, source, layer_id,
              ST_X(geom) AS lng, ST_Y(geom) AS lat
       FROM pois
       WHERE source IN ('import', 'osm-postgis')
       ORDER BY created_at DESC
       LIMIT 10000`
    );

    this.importedPois = poiRes.rows.map((r) => ({
      id: r.id,
      name: r.name,
      address: r.address,
      district: r.district,
      city: r.city,
      category: r.category,
      postalCode: r.postal_code || '',
      lng: Number(r.lng),
      lat: Number(r.lat),
      source: 'postgis-import',
      layerId: r.layer_id ?? undefined,
    }));

    const countRes = await this.pgPool.query<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM pois WHERE source IN ('import', 'osm-postgis')`
    );
    this.postgisImportedPoisCount = countRes.rows[0]?.cnt ?? this.importedPois.length;

    // Load uploaded dataset metadata
    const dsRes = await this.pgPool.query<{
      filename: string;
      type: 'geojson' | 'pmtiles' | 'osm-pbf';
      size_bytes: string;
      indexed_status: string;
      imported_layer_id: string | null;
      imported_feature_count: number | null;
      uploaded_at: Date;
    }>('SELECT * FROM uploaded_datasets ORDER BY uploaded_at DESC');

    this.uploadedMeta.clear();
    for (const r of dsRes.rows) {
      this.uploadedMeta.set(r.filename, {
        filename: r.filename,
        type: r.type,
        sizeBytes: Number(r.size_bytes),
        uploadedAt: new Date(r.uploaded_at).toISOString(),
        tileUrl: r.type === 'pmtiles' ? `/tiles/${encodeURIComponent(r.filename)}` : undefined,
        importedLayerId: r.imported_layer_id ?? undefined,
        importedFeatureCount: r.imported_feature_count ?? undefined,
        indexedStatus: r.indexed_status,
      });
    }
  }

  getPostgisStatus(): {
    driver: 'memory-spatial' | 'postgis';
    connected: boolean;
    customLayersCount: number;
    importedPoisCount: number;
    seedPoisCount: number;
    uploadedDatasetsCount: number;
    lastError: string | null;
  } {
    return {
      driver: this.driver,
      connected: this.driver === 'postgis',
      customLayersCount: this.layers.filter((l) => l.source !== 'seed').length,
      importedPoisCount:
        this.driver === 'postgis' && this.postgisImportedPoisCount !== null
          ? this.postgisImportedPoisCount
          : this.importedPois.length,
      seedPoisCount: this.seedPois.length,
      uploadedDatasetsCount: this.uploadedMeta.size,
      lastError: this.lastError,
    };
  }

  private getCombinedMemoryPois(): PoiItem[] {
    return [...this.importedPois, ...this.seedPois];
  }

  // Synchronous compatibility methods (include imported + seed POIs)
  autocomplete(query: string, limit = 8): PoiItem[] {
    const q = query.trim().toLowerCase();
    const pool = this.getCombinedMemoryPois();
    if (!q) return pool.slice(0, limit);

    return pool
      .map((poi) => ({ poi, score: scorePoiMatch(poi, q) }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, Math.max(1, Math.min(limit, 20)))
      .map((s) => s.poi);
  }

  geocode(query: string): PoiItem | null {
    return this.autocomplete(query, 1)[0] ?? null;
  }

  reverseGeocode(lng: number, lat: number): ReverseGeocodeResult {
    const pbfMatch = osmPbfIndex.reverseGeocode(lng, lat, 15000);
    let bestImport: PoiItem | null = null;
    let bestImportDist = Infinity;
    for (const poi of this.importedPois) {
      const d = haversineMeters({ lng, lat }, { lng: poi.lng, lat: poi.lat });
      if (d < bestImportDist) {
        bestImportDist = d;
        bestImport = poi;
      }
    }

    if (pbfMatch && (!bestImport || pbfMatch.distanceMeters <= bestImportDist)) {
      return {
        label: pbfMatch.poi.name,
        address: pbfMatch.poi.address,
        district: pbfMatch.poi.district,
        city: pbfMatch.poi.city,
        distanceMeters: pbfMatch.distanceMeters,
        lng,
        lat,
        source: 'osm-pbf',
        poi: { ...pbfMatch.poi, source: 'osm-pbf', distanceMeters: pbfMatch.distanceMeters },
      };
    }

    if (bestImport && bestImportDist <= 15000) {
      const dist = Math.round(bestImportDist);
      return {
        label: bestImport.name,
        address: bestImport.address,
        district: bestImport.district,
        city: bestImport.city,
        distanceMeters: dist,
        lng,
        lat,
        source: 'postgis-import',
        poi: { ...bestImport, source: 'postgis-import', distanceMeters: dist },
      };
    }

    let bestSeed = this.seedPois[0];
    let bestSeedDist = Infinity;
    for (const poi of this.seedPois) {
      const d = haversineMeters({ lng, lat }, { lng: poi.lng, lat: poi.lat });
      if (d < bestSeedDist) {
        bestSeedDist = d;
        bestSeed = poi;
      }
    }

    if (bestSeedDist <= 30000) {
      const dist = Math.round(bestSeedDist);
      return {
        label: bestSeed.name,
        address: bestSeed.address,
        district: bestSeed.district,
        city: bestSeed.city,
        distanceMeters: dist,
        lng,
        lat,
        source: 'seed',
        poi: { ...bestSeed, source: 'seed', distanceMeters: dist },
      };
    }

    const pbfIndexed = osmPbfIndex.getStatus().indexed;
    return {
      label: `Koordinat ${lat.toFixed(4)}, ${lng.toFixed(4)}`,
      address: `${lat.toFixed(6)}, ${lng.toFixed(6)}`,
      district: pbfIndexed
        ? 'Tidak ada fitur OSM PBF / PostGIS dalam 15 km'
        : 'Indeks indonesia.osm.pbf belum tersedia di server',
      city: 'Indonesia',
      distanceMeters: Math.round(Math.min(bestImportDist, bestSeedDist)),
      lng,
      lat,
      source: 'coord',
      poi: {
        id: 'coord-point',
        name: `Titik (${lat.toFixed(4)}, ${lng.toFixed(4)})`,
        address: `${lat.toFixed(6)}, ${lng.toFixed(6)}`,
        district: pbfIndexed ? 'Di luar radius indeks' : 'OSM PBF belum terindeks',
        city: 'Indonesia',
        category: 'kantor',
        lng,
        lat,
        postalCode: '',
        source: 'coord',
      },
    };
  }

  // Unified async search combining: 1. OSM PBF index, 2. PostGIS imported layers, 3. Seed fallback
  private async queryPostgisPois(opts: {
    query?: string;
    category?: PoiCategory;
    city?: string;
    lng?: number;
    lat?: number;
    radiusMeters?: number;
    limit: number;
  }): Promise<PoiItem[]> {
    if (!this.pgPool || this.driver !== 'postgis') {
      return this.filterPoisInList(this.importedPois, opts);
    }

    const clauses: string[] = [`source IN ('import', 'osm-postgis')`];
    const params: unknown[] = [];
    const pushParam = (val: unknown) => {
      params.push(val);
      return `$${params.length}`;
    };

    if (opts.category) {
      clauses.push(`category = ${pushParam(opts.category)}`);
    }
    if (opts.city?.trim()) {
      clauses.push(`city ILIKE ${pushParam(`%${opts.city.trim()}%`)}`);
    }
    if (opts.query?.trim()) {
      const qParam = pushParam(`%${opts.query.trim()}%`);
      clauses.push(`(name ILIKE ${qParam} OR address ILIKE ${qParam} OR district ILIKE ${qParam} OR city ILIKE ${qParam})`);
    }

    const hasOrigin =
      typeof opts.lng === 'number' &&
      typeof opts.lat === 'number' &&
      Number.isFinite(opts.lng) &&
      Number.isFinite(opts.lat);

    let distanceSelect = 'NULL::double precision AS distance_meters';
    let orderBy = 'created_at DESC';

    if (hasOrigin) {
      const lngP = pushParam(opts.lng);
      const latP = pushParam(opts.lat);
      distanceSelect = `ST_Distance(geom::geography, ST_SetSRID(ST_MakePoint(${lngP}, ${latP}), 4326)::geography) AS distance_meters`;
      orderBy = 'distance_meters ASC';
      if (typeof opts.radiusMeters === 'number' && opts.radiusMeters > 0) {
        const radP = pushParam(opts.radiusMeters);
        clauses.push(
          `ST_DWithin(geom::geography, ST_SetSRID(ST_MakePoint(${lngP}, ${latP}), 4326)::geography, ${radP})`
        );
      }
    }

    const limitP = pushParam(opts.limit);
    const sql = `
      SELECT id, name, address, district, city, category, postal_code, layer_id,
             ST_X(geom) AS lng, ST_Y(geom) AS lat, ${distanceSelect}
      FROM pois
      WHERE ${clauses.join(' AND ')}
      ORDER BY ${orderBy}
      LIMIT ${limitP}
    `;

    try {
      const res = await this.pgPool.query<{
        id: string;
        name: string;
        address: string;
        district: string;
        city: string;
        category: PoiCategory;
        postal_code: string;
        layer_id: string | null;
        lng: number;
        lat: number;
        distance_meters: number | null;
      }>(sql, params);

      return res.rows.map((r) => ({
        id: r.id,
        name: r.name,
        address: r.address,
        district: r.district,
        city: r.city,
        category: r.category,
        postalCode: r.postal_code || '',
        lng: Number(r.lng),
        lat: Number(r.lat),
        distanceMeters: r.distance_meters !== null ? Math.round(Number(r.distance_meters)) : undefined,
        source: 'postgis-import',
        layerId: r.layer_id ?? undefined,
      }));
    } catch {
      return this.filterPoisInList(this.importedPois, opts);
    }
  }

  private filterPoisInList(
    sourceList: PoiItem[],
    opts: {
      query?: string;
      category?: PoiCategory;
      city?: string;
      lng?: number;
      lat?: number;
      radiusMeters?: number;
      limit: number;
    }
  ): PoiItem[] {
    const q = opts.query?.trim().toLowerCase() ?? '';
    const city = opts.city?.trim().toLowerCase() ?? '';
    const hasOrigin =
      typeof opts.lng === 'number' &&
      typeof opts.lat === 'number' &&
      Number.isFinite(opts.lng) &&
      Number.isFinite(opts.lat);

    let list = sourceList.map((poi) => {
      if (!hasOrigin) return poi;
      const dist = Math.round(
        haversineMeters({ lng: opts.lng!, lat: opts.lat! }, { lng: poi.lng, lat: poi.lat })
      );
      return { ...poi, distanceMeters: dist };
    });

    if (opts.category) list = list.filter((p) => p.category === opts.category);
    if (city) list = list.filter((p) => p.city.toLowerCase().includes(city));
    if (q) {
      list = list.filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.address.toLowerCase().includes(q) ||
          p.district.toLowerCase().includes(q) ||
          p.city.toLowerCase().includes(q)
      );
    }
    if (hasOrigin && typeof opts.radiusMeters === 'number' && opts.radiusMeters > 0) {
      list = list.filter((p) => (p.distanceMeters ?? Infinity) <= opts.radiusMeters!);
    }
    if (hasOrigin) {
      list.sort((a, b) => (a.distanceMeters ?? 0) - (b.distanceMeters ?? 0));
    }
    return list.slice(0, opts.limit);
  }

  async autocompleteAsync(query: string, limit = 8): Promise<PoiItem[]> {
    await this.ensureReady();
    const safeLimit = Math.max(1, Math.min(limit, 20));
    const q = query.trim();

    const [pbfItems, pgItems] = await Promise.all([
      osmPbfIndex.search({ query: q, limit: safeLimit }),
      this.queryPostgisPois({ query: q, limit: safeLimit }),
    ]);

    const merged = new Map<string, PoiItem>();
    for (const item of pbfItems) merged.set(item.id, item);
    for (const item of pgItems) merged.set(item.id, item);

    if (merged.size < safeLimit) {
      const seedMatches = q
        ? this.seedPois
            .map((poi) => ({ poi, score: scorePoiMatch(poi, q.toLowerCase()) }))
            .filter((entry) => entry.score > 0)
            .sort((a, b) => b.score - a.score)
            .map((s) => s.poi)
        : this.seedPois;

      for (const item of seedMatches) {
        if (!merged.has(item.id)) merged.set(item.id, item);
        if (merged.size >= safeLimit) break;
      }
    }

    const list = Array.from(merged.values());
    if (q) {
      const ql = q.toLowerCase();
      list.sort((a, b) => scorePoiMatch(b, ql) - scorePoiMatch(a, ql));
    }
    return list.slice(0, safeLimit);
  }

  async geocodeAsync(query: string): Promise<PoiItem | null> {
    const results = await this.autocompleteAsync(query, 1);
    return results[0] ?? null;
  }

  async reverseGeocodeAsync(lng: number, lat: number): Promise<ReverseGeocodeResult> {
    await this.ensureReady();
    const pbfMatch = osmPbfIndex.reverseGeocode(lng, lat, 15000);

    let pgBest: PoiItem | null = null;
    if (this.pgPool && this.driver === 'postgis') {
      const pgList = await this.queryPostgisPois({ lng, lat, radiusMeters: 15000, limit: 1 });
      pgBest = pgList[0] ?? null;
    } else {
      const localList = this.filterPoisInList(this.importedPois, { lng, lat, radiusMeters: 15000, limit: 1 });
      pgBest = localList[0] ?? null;
    }

    const pgDist = pgBest?.distanceMeters ?? Infinity;
    if (pbfMatch && pbfMatch.distanceMeters <= pgDist) {
      return {
        label: pbfMatch.poi.name,
        address: pbfMatch.poi.address,
        district: pbfMatch.poi.district,
        city: pbfMatch.poi.city,
        distanceMeters: pbfMatch.distanceMeters,
        lng,
        lat,
        source: 'osm-pbf',
        poi: { ...pbfMatch.poi, source: 'osm-pbf', distanceMeters: pbfMatch.distanceMeters },
      };
    }

    if (pgBest && pgDist <= 15000) {
      return {
        label: pgBest.name,
        address: pgBest.address,
        district: pgBest.district,
        city: pgBest.city,
        distanceMeters: pgDist,
        lng,
        lat,
        source: 'postgis-import',
        poi: { ...pgBest, source: 'postgis-import', distanceMeters: pgDist },
      };
    }

    // Fallback to Jabodetabek seed demo only when within 30 km
    return this.reverseGeocode(lng, lat);
  }

  searchPois(opts: {
    query?: string;
    category?: PoiCategory;
    city?: string;
    lng?: number;
    lat?: number;
    radiusMeters?: number;
    limit?: number;
  }): PoiItem[] {
    const limit = Math.max(1, Math.min(opts.limit ?? 50, 100));
    return this.filterPoisInList(this.getCombinedMemoryPois(), { ...opts, limit });
  }

  async searchPoisAsync(opts: {
    query?: string;
    category?: PoiCategory;
    city?: string;
    lng?: number;
    lat?: number;
    radiusMeters?: number;
    limit?: number;
  }): Promise<PoiItem[]> {
    await this.ensureReady();
    const limit = Math.max(1, Math.min(opts.limit ?? 50, 100));
    const hasOrigin =
      typeof opts.lng === 'number' &&
      typeof opts.lat === 'number' &&
      Number.isFinite(opts.lng) &&
      Number.isFinite(opts.lat);

    const [pbfItems, pgItems] = await Promise.all([
      osmPbfIndex.search({ ...opts, limit }),
      this.queryPostgisPois({ ...opts, limit }),
    ]);

    const merged = new Map<string, PoiItem>();
    for (const item of pbfItems) merged.set(item.id, item);
    for (const item of pgItems) merged.set(item.id, item);

    // Include seed POIs only when OSM PBF index is empty or to fill remaining slots
    if (!osmPbfIndex.getStatus().indexed || merged.size < limit) {
      const seedMatches = this.filterPoisInList(this.seedPois, { ...opts, limit });
      for (const item of seedMatches) {
        if (!merged.has(item.id)) merged.set(item.id, item);
        if (merged.size >= limit) break;
      }
    }

    const combined = Array.from(merged.values());
    if (hasOrigin) {
      combined.sort((a, b) => (a.distanceMeters ?? 0) - (b.distanceMeters ?? 0));
    }
    return combined.slice(0, limit);
  }

  getAllPois(): PoiItem[] {
    return this.getCombinedMemoryPois();
  }

  getLayers(): CustomLayer[] {
    return this.layers;
  }

  getLayerById(id: string): CustomLayer | undefined {
    return this.layers.find((l) => l.id === id);
  }

  async importLayer(input: {
    layerId?: string;
    name: string;
    description?: string;
    color?: string;
    data: GeoJsonFeatureCollection;
    source?: 'import' | 'api';
    totalFeatureCount?: number;
    allFeatures?: GeoJsonFeatureCollection['features'];
    preExtractedPois?: PoiItem[];
  }): Promise<CustomLayer> {
    await this.ensureReady();
    const previewFeatures = input.data.features.filter((f) => f && f.geometry);
    const persistFeatures = (input.allFeatures ?? previewFeatures).filter((f) => f && f.geometry);
    if (previewFeatures.length === 0 && persistFeatures.length === 0) {
      throw new Error('GeoJSON tidak memiliki fitur dengan geometri valid.');
    }

    const geomTypes = Array.from(new Set(previewFeatures.map((f) => f.geometry.type)));
    const layerId = input.layerId?.trim() || `layer_${crypto.randomBytes(4).toString('hex')}`;
    const layer: CustomLayer = {
      id: layerId,
      name: input.name.trim(),
      description: input.description?.trim() || 'Layer kustom hasil impor GeoJSON.',
      color: input.color && /^#[0-9a-fA-F]{6}$/.test(input.color) ? input.color : '#0F766E',
      geometryType: geomTypes.length === 1 ? geomTypes[0] : 'Mixed',
      featureCount: input.totalFeatureCount ?? persistFeatures.length,
      visible: true,
      createdAt: new Date().toISOString(),
      source: input.source ?? 'import',
      data: {
        type: 'FeatureCollection',
        features: previewFeatures,
      },
    };

    const extractedPois =
      input.preExtractedPois ??
      extractPoisFromFeatureCollection(
        layer.id,
        layer.name,
        { type: 'FeatureCollection', features: persistFeatures },
        DEFAULT_MAX_IMPORT_POIS
      );

    if (this.pgPool && this.driver === 'postgis') {
      const client = await this.pgPool.connect();
      try {
        await client.query('BEGIN');
        await client.query(
          `INSERT INTO custom_layers (id, name, description, color, geometry_type, feature_count, visible, source, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [
            layer.id,
            layer.name,
            layer.description,
            layer.color,
            layer.geometryType,
            layer.featureCount,
            layer.visible,
            layer.source,
            layer.createdAt,
          ]
        );

        const FEATURE_BATCH_SIZE = 250;
        for (let i = 0; i < persistFeatures.length; i += FEATURE_BATCH_SIZE) {
          const chunk = persistFeatures.slice(i, i + FEATURE_BATCH_SIZE);
          const params: unknown[] = [];
          const tuples: string[] = [];
          for (const feature of chunk) {
            const base = params.length;
            params.push(
              layer.id,
              JSON.stringify(feature.properties || {}),
              JSON.stringify(feature.geometry)
            );
            tuples.push(`($${base + 1}, $${base + 2}::jsonb, ST_SetSRID(ST_GeomFromGeoJSON($${base + 3}), 4326))`);
          }
          await client.query(
            `INSERT INTO custom_layer_features (layer_id, properties, geom) VALUES ${tuples.join(', ')}`,
            params
          );
        }

        const POI_BATCH_SIZE = 500;
        for (let i = 0; i < extractedPois.length; i += POI_BATCH_SIZE) {
          const chunk = extractedPois.slice(i, i + POI_BATCH_SIZE);
          const params: unknown[] = [];
          const tuples: string[] = [];
          for (const poi of chunk) {
            const base = params.length;
            params.push(
              poi.id,
              poi.name,
              poi.address,
              poi.district,
              poi.city,
              poi.category,
              poi.postalCode,
              layer.id,
              poi.lng,
              poi.lat
            );
            tuples.push(
              `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7}, 'import', $${base + 8}, ST_SetSRID(ST_MakePoint($${base + 9}, $${base + 10}), 4326))`
            );
          }
          await client.query(
            `INSERT INTO pois (id, name, address, district, city, category, postal_code, source, layer_id, geom)
             VALUES ${tuples.join(', ')}
             ON CONFLICT (id) DO UPDATE SET
               name = EXCLUDED.name,
               address = EXCLUDED.address,
               district = EXCLUDED.district,
               city = EXCLUDED.city,
               category = EXCLUDED.category,
               geom = EXCLUDED.geom`,
            params
          );
        }

        await client.query('COMMIT');
        this.postgisImportedPoisCount =
          (this.postgisImportedPoisCount ?? 0) + extractedPois.length;
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw new Error(
          err instanceof Error ? `Gagal menyimpan layer ke PostGIS: ${err.message}` : 'Gagal menyimpan layer ke PostGIS.'
        );
      } finally {
        client.release();
      }
    }

    this.layers.unshift(layer);
    this.importedPois = [...extractedPois, ...this.importedPois];
    return layer;
  }

  async toggleLayerVisibility(id: string, visible: boolean): Promise<CustomLayer | null> {
    await this.ensureReady();
    const layer = this.layers.find((l) => l.id === id);
    if (!layer) return null;
    if (this.pgPool && this.driver === 'postgis' && layer.source !== 'seed') {
      await this.pgPool.query('UPDATE custom_layers SET visible = $1 WHERE id = $2', [visible, id]);
    }
    layer.visible = visible;
    return layer;
  }

  async deleteLayer(id: string): Promise<boolean> {
    await this.ensureReady();
    const idx = this.layers.findIndex((l) => l.id === id);
    if (idx === -1) return false;

    if (this.pgPool && this.driver === 'postgis') {
      const client = await this.pgPool.connect();
      try {
        await client.query('BEGIN');
        await client.query('DELETE FROM pois WHERE layer_id = $1', [id]);
        await client.query('DELETE FROM custom_layers WHERE id = $1', [id]);
        const countRes = await client.query<{ cnt: number }>(
          `SELECT COUNT(*)::int AS cnt FROM pois WHERE source IN ('import', 'osm-postgis')`
        );
        await client.query('COMMIT');
        this.postgisImportedPoisCount = countRes.rows[0]?.cnt ?? 0;
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    }

    this.layers.splice(idx, 1);
    this.importedPois = this.importedPois.filter((p) => p.layerId !== id);
    return true;
  }

  async recordUploadedDataset(record: UploadedDatasetRecord & { storagePath: string }): Promise<void> {
    await this.ensureReady();
    const status = record.indexedStatus || (record.importedLayerId ? 'postgis-imported' : 'disk-ready');
    this.uploadedMeta.set(record.filename, {
      filename: record.filename,
      type: record.type,
      sizeBytes: record.sizeBytes,
      uploadedAt: record.uploadedAt,
      tileUrl: record.tileUrl,
      importedLayerId: record.importedLayerId,
      importedFeatureCount: record.importedFeatureCount,
      indexedStatus: status,
    });

    if (this.pgPool && this.driver === 'postgis') {
      await this.pgPool.query(
        `INSERT INTO uploaded_datasets (filename, type, size_bytes, storage_path, indexed_status, imported_layer_id, imported_feature_count, uploaded_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (filename) DO UPDATE SET
           type = EXCLUDED.type,
           size_bytes = EXCLUDED.size_bytes,
           storage_path = EXCLUDED.storage_path,
           indexed_status = EXCLUDED.indexed_status,
           imported_layer_id = EXCLUDED.imported_layer_id,
           imported_feature_count = EXCLUDED.imported_feature_count,
           uploaded_at = EXCLUDED.uploaded_at`,
        [
          record.filename,
          record.type,
          record.sizeBytes,
          record.storagePath,
          status,
          record.importedLayerId ?? null,
          record.importedFeatureCount ?? null,
          record.uploadedAt,
        ]
      );
    }
  }

  getUploadedDatasetMeta(filename: string): UploadedDatasetRecord | undefined {
    return this.uploadedMeta.get(filename);
  }

  async deleteUploadedDatasetMetadata(filename: string): Promise<void> {
    await this.ensureReady();
    this.uploadedMeta.delete(filename);
    if (this.pgPool && this.driver === 'postgis') {
      await this.pgPool.query('DELETE FROM uploaded_datasets WHERE filename = $1', [filename]);
    }
  }

  resetLayersForTests(): void {
    this.layers = SEED_LAYERS.map((l) => ({
      ...l,
      data: JSON.parse(JSON.stringify(l.data)) as GeoJsonFeatureCollection,
    }));
    this.importedPois = [];
    this.uploadedMeta.clear();
    this.postgisImportedPoisCount = null;
  }

  async close(): Promise<void> {
    if (this.pgPool) {
      await this.pgPool.end();
      this.pgPool = null;
    }
  }
}

export const spatialStore = new SpatialStore(process.env.DATABASE_URL);
