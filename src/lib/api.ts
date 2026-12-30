import {
  AnalyticsSnapshot,
  BasemapConfig,
  CustomLayer,
  GeoJsonFeatureCollection,
  GraphNode,
  LogisticsPreset,
  MatrixResponse,
  MonitoringSnapshot,
  OptimizeRequest,
  OptimizeResponse,
  PoiCategory,
  PoiItem,
  RouteRequest,
  RouteResponse,
} from '../shared/types';

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
    ...init,
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((body as { error?: string }).error || `Permintaan gagal (${res.status})`);
  }
  return body as T;
}

export const api = {
  getNetwork: () =>
    requestJson<{
      nodes: GraphNode[];
      edges: GeoJsonFeatureCollection;
      presets: LogisticsPreset[];
    }>('/api/v1/network'),

  calculateRoute: (payload: RouteRequest) =>
    requestJson<RouteResponse>('/api/v1/route', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  calculateMatrix: (payload: {
    locations: Array<{ lng: number; lat: number }>;
    labels?: string[];
    profile: 'car' | 'motorcycle' | 'truck';
    avoidTolls?: boolean;
  }) =>
    requestJson<MatrixResponse>('/api/v1/matrix', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  optimizeFleet: (payload: OptimizeRequest) =>
    requestJson<OptimizeResponse>('/api/v1/optimize', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  autocomplete: (q: string, limit = 6) =>
    requestJson<{ query: string; count: number; results: PoiItem[]; computeTimeMs: number }>(
      `/api/v1/autocomplete?q=${encodeURIComponent(q)}&limit=${limit}`
    ),

  reverseGeocode: (lng: number, lat: number) =>
    requestJson<{
      result: {
        label: string;
        address: string;
        district: string;
        city: string;
        distanceMeters: number;
        lng: number;
        lat: number;
        poi: PoiItem;
      };
    }>(`/api/v1/reverse?lng=${lng}&lat=${lat}`),

  searchPois: (params: {
    q?: string;
    category?: PoiCategory | '';
    city?: string;
    lng?: number;
    lat?: number;
    radius?: number;
  }) => {
    const qs = new URLSearchParams();
    if (params.q) qs.set('q', params.q);
    if (params.category) qs.set('category', params.category);
    if (params.city) qs.set('city', params.city);
    if (params.lng !== undefined) qs.set('lng', String(params.lng));
    if (params.lat !== undefined) qs.set('lat', String(params.lat));
    if (params.radius !== undefined) qs.set('radius', String(params.radius));
    return requestJson<{ driver: string; count: number; results: PoiItem[] }>(
      `/api/v1/pois?${qs.toString()}`
    );
  },

  getLayers: () => requestJson<{ layers: CustomLayer[] }>('/api/v1/layers'),

  importLayer: (payload: {
    name: string;
    description?: string;
    color?: string;
    data: GeoJsonFeatureCollection;
  }) =>
    requestJson<{ layer: CustomLayer }>('/api/v1/layers/import', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  toggleLayer: (id: string, visible: boolean) =>
    requestJson<{ layer: CustomLayer }>(`/api/v1/layers/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ visible }),
    }),

  deleteLayer: (id: string) =>
    requestJson<{ deleted: boolean; id: string }>(`/api/v1/layers/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  getAnalytics: () => requestJson<AnalyticsSnapshot>('/api/v1/analytics'),

  getMonitoring: () => requestJson<MonitoringSnapshot>('/api/v1/metrics/snapshot'),

  getBasemapConfig: () => requestJson<BasemapConfig>('/api/v1/config/basemap'),

  updateBasemapConfig: (payload: { mode: 'vector-fallback' | 'pmtiles'; pmtilesUrl: string }) =>
    requestJson<BasemapConfig>('/api/v1/config/basemap', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getOpenApiSpec: () => requestJson<Record<string, unknown>>('/api/v1/openapi.json'),

  flushCache: () => requestJson<{ flushed: boolean }>('/api/v1/cache/flush', { method: 'POST' }),
};
