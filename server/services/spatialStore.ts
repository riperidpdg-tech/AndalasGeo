import crypto from 'node:crypto';
import { Pool } from 'pg';
import {
  CustomLayer,
  GeoJsonFeatureCollection,
  PoiCategory,
  PoiItem,
} from '../../src/shared/types.js';
import { SEED_LAYERS, SEED_POIS } from '../data/jabodetabekGraph.js';
import { haversineMeters } from './geoMath.js';

export class SpatialStore {
  private pois: PoiItem[] = [...SEED_POIS];
  private layers: CustomLayer[] = SEED_LAYERS.map((l) => ({
    ...l,
    data: JSON.parse(JSON.stringify(l.data)) as GeoJsonFeatureCollection,
  }));
  private pgPool: Pool | null = null;
  private driver: 'memory-spatial' | 'postgis' = 'memory-spatial';

  constructor(databaseUrl?: string) {
    if (databaseUrl && databaseUrl.trim().length > 0) {
      try {
        this.pgPool = new Pool({ connectionString: databaseUrl, max: 6, connectionTimeoutMillis: 2500 });
        this.pgPool.query('SELECT 1').then(() => {
          this.driver = 'postgis';
        }).catch(() => {
          this.driver = 'memory-spatial';
        });
      } catch {
        this.driver = 'memory-spatial';
      }
    }
  }

  getDriver(): 'memory-spatial' | 'postgis' {
    return this.driver;
  }

  autocomplete(query: string, limit = 8): PoiItem[] {
    const q = query.trim().toLowerCase();
    if (!q) {
      return this.pois.slice(0, limit);
    }

    const scored = this.pois
      .map((poi) => {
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
        if (poi.postalCode.includes(q)) score += 15;

        return { poi, score };
      })
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, Math.max(1, Math.min(limit, 20)));

    return scored.map((s) => s.poi);
  }

  geocode(query: string): PoiItem | null {
    const results = this.autocomplete(query, 1);
    return results[0] ?? null;
  }

  reverseGeocode(lng: number, lat: number): {
    label: string;
    address: string;
    district: string;
    city: string;
    distanceMeters: number;
    lng: number;
    lat: number;
    poi: PoiItem;
  } {
    let best = this.pois[0];
    let bestDist = Infinity;
    for (const poi of this.pois) {
      const d = haversineMeters({ lng, lat }, { lng: poi.lng, lat: poi.lat });
      if (d < bestDist) {
        bestDist = d;
        best = poi;
      }
    }
    if (bestDist > 30000) {
      return {
        label: `Koordinat ${lat.toFixed(4)}, ${lng.toFixed(4)}`,
        address: `${lat.toFixed(6)}, ${lng.toFixed(6)}`,
        district: 'Di luar indeks Jabodetabek',
        city: 'Indonesia',
        distanceMeters: Math.round(bestDist),
        lng,
        lat,
        poi: {
          ...best,
          id: 'coord-point',
          name: `Titik (${lat.toFixed(4)}, ${lng.toFixed(4)})`,
          address: `${lat.toFixed(6)}, ${lng.toFixed(6)}`,
          district: 'Indonesia',
          city: 'Titik Peta',
          lng,
          lat,
        },
      };
    }
    return {
      label: best.name,
      address: best.address,
      district: best.district,
      city: best.city,
      distanceMeters: Math.round(bestDist),
      lng,
      lat,
      poi: best,
    };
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
    const q = opts.query?.trim().toLowerCase() ?? '';
    const city = opts.city?.trim().toLowerCase() ?? '';
    const hasOrigin =
      typeof opts.lng === 'number' &&
      typeof opts.lat === 'number' &&
      Number.isFinite(opts.lng) &&
      Number.isFinite(opts.lat);

    let list = this.pois.map((poi) => {
      if (!hasOrigin) return poi;
      const dist = Math.round(
        haversineMeters({ lng: opts.lng!, lat: opts.lat! }, { lng: poi.lng, lat: poi.lat })
      );
      return { ...poi, distanceMeters: dist };
    });

    if (opts.category) {
      list = list.filter((p) => p.category === opts.category);
    }
    if (city) {
      list = list.filter((p) => p.city.toLowerCase().includes(city));
    }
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

    const limit = Math.max(1, Math.min(opts.limit ?? 50, 100));
    return list.slice(0, limit);
  }

  getAllPois(): PoiItem[] {
    return this.pois;
  }

  getLayers(): CustomLayer[] {
    return this.layers;
  }

  getLayerById(id: string): CustomLayer | undefined {
    return this.layers.find((l) => l.id === id);
  }

  importLayer(input: {
    name: string;
    description?: string;
    color?: string;
    data: GeoJsonFeatureCollection;
    source?: 'import' | 'api';
  }): CustomLayer {
    const geomTypes = Array.from(new Set(input.data.features.map((f) => f.geometry.type)));
    const layer: CustomLayer = {
      id: `layer_${crypto.randomBytes(4).toString('hex')}`,
      name: input.name.trim(),
      description: input.description?.trim() || 'Layer kustom hasil impor GeoJSON.',
      color: input.color && /^#[0-9a-fA-F]{6}$/.test(input.color) ? input.color : '#0F766E',
      geometryType: geomTypes.length === 1 ? geomTypes[0] : 'Mixed',
      featureCount: input.data.features.length,
      visible: true,
      createdAt: new Date().toISOString(),
      source: input.source ?? 'import',
      data: input.data,
    };
    this.layers.unshift(layer);
    return layer;
  }

  toggleLayerVisibility(id: string, visible: boolean): CustomLayer | null {
    const layer = this.layers.find((l) => l.id === id);
    if (!layer) return null;
    layer.visible = visible;
    return layer;
  }

  deleteLayer(id: string): boolean {
    const idx = this.layers.findIndex((l) => l.id === id);
    if (idx === -1) return false;
    this.layers.splice(idx, 1);
    return true;
  }

  resetLayersForTests(): void {
    this.layers = SEED_LAYERS.map((l) => ({
      ...l,
      data: JSON.parse(JSON.stringify(l.data)) as GeoJsonFeatureCollection,
    }));
  }

  async close(): Promise<void> {
    if (this.pgPool) {
      await this.pgPool.end();
      this.pgPool = null;
    }
  }
}

export const spatialStore = new SpatialStore(process.env.DATABASE_URL);
