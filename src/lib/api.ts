import {
  AnalyticsSnapshot,
  ApiKeyRecord,
  AuthSessionResponse,
  AuthStatus,
  AuthUser,
  BasemapConfig,
  CreatedApiKeyResponse,
  CustomLayer,
  GeoJsonFeatureCollection,
  GraphNode,
  IndexStatusSnapshot,
  LogisticsPreset,
  MatrixResponse,
  MonitoringSnapshot,
  OptimizeRequest,
  OptimizeResponse,
  PoiCategory,
  PoiItem,
  ReverseGeocodeResult,
  RouteRequest,
  RouteResponse,
  UploadedDatasetRecord,
} from '../shared/types';

// Keep session bearer token strictly in JS memory (never localStorage/sessionStorage)
let sessionToken: string | null = null;
let unauthorizedHandler: (() => void) | null = null;

export function setAuthToken(token: string | null): void {
  sessionToken = token;
}

export function getAuthToken(): string | null {
  return sessionToken;
}

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

function buildAuthHeaders(extra?: HeadersInit): Record<string, string> {
  const headers: Record<string, string> = {};
  if (extra) {
    if (extra instanceof Headers) {
      extra.forEach((v, k) => {
        headers[k] = v;
      });
    } else if (Array.isArray(extra)) {
      for (const [k, v] of extra) headers[k] = v;
    } else {
      Object.assign(headers, extra);
    }
  }
  if (sessionToken && !headers.Authorization) {
    headers.Authorization = `Bearer ${sessionToken}`;
  }
  return headers;
}

async function requestJson<T>(url: string, init?: RequestInit, skipAuthRedirect = false): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: buildAuthHeaders({
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers || {}),
    }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && !skipAuthRedirect && unauthorizedHandler) {
      unauthorizedHandler();
    }
    throw new Error((body as { error?: string }).error || `Permintaan gagal (${res.status})`);
  }
  return body as T;
}

export interface UploadProgressInfo {
  loadedBytes: number;
  totalBytes: number;
  percent: number;
  bytesPerSecond: number;
}

export interface UploadTaskHandle {
  promise: Promise<{ dataset: UploadedDatasetRecord }>;
  abort: () => void;
}

export const api = {
  // Authentication
  getAuthStatus: () => requestJson<AuthStatus>('/api/v1/auth/status', undefined, true),

  setupAdmin: (payload: { email: string; password: string }) =>
    requestJson<AuthSessionResponse>(
      '/api/v1/auth/setup',
      { method: 'POST', body: JSON.stringify(payload) },
      true
    ),

  login: (payload: { email: string; password: string }) =>
    requestJson<AuthSessionResponse>(
      '/api/v1/auth/login',
      { method: 'POST', body: JSON.stringify(payload) },
      true
    ),

  getMe: () => requestJson<{ user: AuthUser }>('/api/v1/auth/me'),

  logout: () =>
    requestJson<{ loggedOut: boolean }>('/api/v1/auth/logout', { method: 'POST' }, true),

  // API Key Management
  listApiKeys: () => requestJson<{ keys: ApiKeyRecord[] }>('/api/v1/keys'),

  createApiKey: (payload: {
    name: string;
    rateLimitPerMinute: number;
    expiresInDays?: number | null;
  }) =>
    requestJson<CreatedApiKeyResponse>('/api/v1/keys', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateApiKey: (
    id: string,
    payload: { name?: string; status?: 'active' | 'revoked'; rateLimitPerMinute?: number }
  ) =>
    requestJson<{ key: ApiKeyRecord }>(`/api/v1/keys/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteApiKey: (id: string) =>
    requestJson<{ deleted: boolean; id: string }>(`/api/v1/keys/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Streaming Dataset Uploads (up to 500 MB)
  listUploads: () =>
    requestJson<{ maxUploadMb: number; datasets: UploadedDatasetRecord[] }>('/api/v1/uploads'),

  deleteUpload: (filename: string) =>
    requestJson<{ deleted: boolean; filename: string }>(
      `/api/v1/uploads/${encodeURIComponent(filename)}`,
      { method: 'DELETE' }
    ),

  importExistingUpload: (filename: string, options?: { layerName?: string; layerColor?: string }) =>
    requestJson<{ dataset: UploadedDatasetRecord; center: { lng: number; lat: number } | null }>(
      `/api/v1/uploads/${encodeURIComponent(filename)}/import`,
      {
        method: 'POST',
        body: JSON.stringify(options || {}),
      }
    ),

  uploadDataset: (
    file: File,
    options?: {
      layerName?: string;
      layerColor?: string;
      onProgress?: (info: UploadProgressInfo) => void;
    }
  ): UploadTaskHandle => {
    const xhr = new XMLHttpRequest();
    const promise = new Promise<{ dataset: UploadedDatasetRecord }>((resolve, reject) => {
      const formData = new FormData();
      if (options?.layerName) formData.append('layerName', options.layerName);
      if (options?.layerColor) formData.append('layerColor', options.layerColor);
      formData.append('file', file, file.name);

      const startedAt = performance.now();

      xhr.upload.onprogress = (evt) => {
        if (!evt.lengthComputable) return;
        const elapsedSec = Math.max(0.05, (performance.now() - startedAt) / 1000);
        options?.onProgress?.({
          loadedBytes: evt.loaded,
          totalBytes: evt.total,
          percent: Math.min(100, Math.round((evt.loaded / evt.total) * 100)),
          bytesPerSecond: evt.loaded / elapsedSec,
        });
      };

      xhr.onload = () => {
        let parsed: { dataset?: UploadedDatasetRecord; error?: string } = {};
        try {
          parsed = JSON.parse(xhr.responseText || '{}');
        } catch {
          parsed = {};
        }
        if (xhr.status >= 200 && xhr.status < 300 && parsed.dataset) {
          resolve({ dataset: parsed.dataset });
          return;
        }
        if (xhr.status === 401 && unauthorizedHandler) {
          unauthorizedHandler();
        }
        reject(new Error(parsed.error || `Upload gagal (HTTP ${xhr.status})`));
      };

      xhr.onerror = () => reject(new Error('Koneksi terputus saat mengunggah file.'));
      xhr.onabort = () => reject(new Error('Upload dibatalkan.'));

      xhr.open('POST', '/api/v1/uploads', true);
      if (sessionToken) {
        xhr.setRequestHeader('Authorization', `Bearer ${sessionToken}`);
      }
      xhr.send(formData);
    });

    return {
      promise,
      abort: () => xhr.abort(),
    };
  },

  // Authenticated Layer Export (Blob download with Bearer header)
  exportLayerBlob: async (id: string, fallbackName: string) => {
    const res = await fetch(`/api/v1/layers/${encodeURIComponent(id)}/export`, {
      headers: buildAuthHeaders(),
    });
    if (!res.ok) {
      if (res.status === 401 && unauthorizedHandler) unauthorizedHandler();
      throw new Error(`Gagal mengekspor layer (${res.status})`);
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${fallbackName.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'layer'}.geojson`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },

  // Geospatial APIs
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
    requestJson<{ result: ReverseGeocodeResult }>(`/api/v1/reverse?lng=${lng}&lat=${lat}`),

  getIndexStatus: () => requestJson<IndexStatusSnapshot>('/api/v1/index/status'),

  rebuildOsmIndex: () =>
    requestJson<{ started: boolean; message: string; osmPbf: IndexStatusSnapshot['osmPbf'] }>(
      '/api/v1/index/osm-pbf/rebuild',
      { method: 'POST' }
    ),

  triggerPostgisImport: (engine: 'osm2pgsql' | 'imposm') =>
    requestJson<{ started: boolean; message: string; status: IndexStatusSnapshot['optionalPostgisImport'] }>(
      '/api/v1/index/postgis-import',
      { method: 'POST', body: JSON.stringify({ engine }) }
    ),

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
