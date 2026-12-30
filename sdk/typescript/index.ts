export interface Coord {
  lng: number;
  lat: number;
}

export type VehicleProfile = 'car' | 'motorcycle' | 'truck';

export interface AndalasGeoConfig {
  baseUrl: string;
  apiKey?: string;
}

export class AndalasGeoClient {
  private readonly baseUrl: string;
  private readonly apiKey?: string;

  constructor(config: AndalasGeoConfig) {
    this.baseUrl = config.baseUrl.replace(/\/+$/, '');
    this.apiKey = config.apiKey;
  }

  private async request<T>(path: string, init?: RequestInit): Promise<T> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (this.apiKey) headers.Authorization = `Bearer ${this.apiKey}`;
    const res = await fetch(`${this.baseUrl}${path}`, { headers, ...init });
    if (!res.ok) {
      throw new Error(`AndalasGeo API error ${res.status}: ${await res.text()}`);
    }
    return (await res.json()) as T;
  }

  route(params: { waypoints: Coord[]; profile?: VehicleProfile; avoidTolls?: boolean }) {
    return this.request('/route', {
      method: 'POST',
      body: JSON.stringify({ profile: 'car', avoidTolls: false, ...params }),
    });
  }

  matrix(params: { locations: Coord[]; labels?: string[]; profile?: VehicleProfile; avoidTolls?: boolean }) {
    return this.request('/matrix', {
      method: 'POST',
      body: JSON.stringify({ profile: 'car', avoidTolls: false, ...params }),
    });
  }

  optimize(params: {
    depot: { id: string; label: string; lng: number; lat: number };
    stops: Array<{ id: string; label: string; lng: number; lat: number; demandKg?: number }>;
    vehicles?: number;
    profile?: VehicleProfile;
    roundTrip?: boolean;
  }) {
    return this.request('/optimize', {
      method: 'POST',
      body: JSON.stringify({ vehicles: 2, profile: 'car', roundTrip: true, ...params }),
    });
  }

  autocomplete(query: string, limit = 6) {
    return this.request(`/autocomplete?q=${encodeURIComponent(query)}&limit=${limit}`);
  }

  reverseGeocode(lng: number, lat: number) {
    return this.request(`/reverse?lng=${lng}&lat=${lat}`);
  }

  searchPois(params: { q?: string; category?: string; city?: string; lng?: number; lat?: number; radius?: number }) {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined) qs.set(k, String(v));
    });
    return this.request(`/pois?${qs.toString()}`);
  }
}
