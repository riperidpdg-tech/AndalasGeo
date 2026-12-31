export type VehicleProfile = 'car' | 'motorcycle' | 'truck';

export type RoadClass = 'tol' | 'arteri' | 'kolektor' | 'lokal' | 'feri';

export type PoiCategory =
  | 'gudang'
  | 'pelabuhan'
  | 'bandara'
  | 'ritel'
  | 'spbu'
  | 'rumah_sakit'
  | 'stasiun'
  | 'kantor';

export interface Coord {
  lng: number;
  lat: number;
}

export interface GraphNode {
  id: string;
  name: string;
  district: string;
  city: string;
  lng: number;
  lat: number;
  hubType?: PoiCategory;
}

export interface GraphEdge {
  from: string;
  to: string;
  roadName: string;
  roadClass: RoadClass;
  distanceMeters: number;
  speedCarKmh: number;
  speedMotoKmh: number;
  speedTruckKmh: number;
  oneWay?: boolean;
  tollOnly?: boolean;
  congestionFactor?: number;
}

export interface RouteStep {
  instruction: string;
  roadName: string;
  roadClass: RoadClass;
  mode?: 'driving' | 'ferry';
  distanceMeters: number;
  durationSeconds: number;
  bearing: number;
  location: [number, number];
}

export interface RouteRequest {
  waypoints: Coord[];
  profile: VehicleProfile;
  avoidTolls?: boolean;
  optimizeOrder?: boolean;
}

export interface RouteResponse {
  id: string;
  profile: VehicleProfile;
  distanceMeters: number;
  durationSeconds: number;
  estimatedCostIdr: number;
  tollSegments: number;
  ferrySegments?: number;
  ferryGeometries?: Array<[number, number][]>;
  geometry: {
    type: 'LineString';
    coordinates: [number, number][];
  };
  steps: RouteStep[];
  snappedWaypoints: Array<{
    input: Coord;
    snapped: Coord;
    nodeName: string;
    snapDistanceMeters: number;
  }>;
  engine?: 'osrm-road-graph' | 'jabodetabek-demo-graph';
  cacheHit: boolean;
  computeTimeMs: number;
}

export interface MatrixRequest {
  locations: Coord[];
  labels?: string[];
  profile: VehicleProfile;
  avoidTolls?: boolean;
}

export interface MatrixResponse {
  profile: VehicleProfile;
  labels: string[];
  locations: Coord[];
  distancesMeters: number[][];
  durationsSeconds: number[][];
  cacheHit: boolean;
  computeTimeMs: number;
}

export interface OptimizationStop {
  id: string;
  label: string;
  lng: number;
  lat: number;
  demandKg?: number;
}

export interface OptimizeRequest {
  depot: OptimizationStop;
  stops: OptimizationStop[];
  vehicles: number;
  profile: VehicleProfile;
  roundTrip?: boolean;
  avoidTolls?: boolean;
}

export interface VehicleRouteResult {
  vehicleId: string;
  color: string;
  stops: OptimizationStop[];
  distanceMeters: number;
  durationSeconds: number;
  totalDemandKg: number;
  geometry: {
    type: 'LineString';
    coordinates: [number, number][];
  };
}

export interface OptimizeResponse {
  profile: VehicleProfile;
  vehicles: number;
  roundTrip: boolean;
  routes: VehicleRouteResult[];
  totalDistanceMeters: number;
  totalDurationSeconds: number;
  baselineDistanceMeters: number;
  savingsMeters: number;
  savingsPercent: number;
  algorithm: string;
  cacheHit: boolean;
  computeTimeMs: number;
}

export type GeoDataSource = 'osm-pbf' | 'postgis-import' | 'seed' | 'coord';

export interface PoiItem {
  id: string;
  name: string;
  address: string;
  district: string;
  city: string;
  category: PoiCategory;
  lng: number;
  lat: number;
  postalCode: string;
  distanceMeters?: number;
  source?: GeoDataSource;
  layerId?: string;
}

export interface ReverseGeocodeResult {
  label: string;
  address: string;
  district: string;
  city: string;
  distanceMeters: number;
  lng: number;
  lat: number;
  source: GeoDataSource;
  poi: PoiItem;
}

export interface GeoJsonFeatureCollection {
  type: 'FeatureCollection';
  features: Array<{
    type: 'Feature';
    geometry: {
      type: 'Point' | 'LineString' | 'Polygon' | 'MultiPoint' | 'MultiLineString' | 'MultiPolygon';
      coordinates: unknown;
    };
    properties: Record<string, unknown>;
  }>;
}

export interface CustomLayer {
  id: string;
  name: string;
  description: string;
  color: string;
  geometryType: string;
  featureCount: number;
  visible: boolean;
  createdAt: string;
  source: 'seed' | 'import' | 'api';
  data: GeoJsonFeatureCollection;
}

export interface LogisticsPreset {
  id: string;
  name: string;
  description: string;
  profile: VehicleProfile;
  vehicles: number;
  depot: OptimizationStop;
  stops: OptimizationStop[];
}

export interface EventRecord {
  id: string;
  type:
    | 'route.calculated'
    | 'matrix.computed'
    | 'route.optimized'
    | 'geocode.queried'
    | 'poi.searched'
    | 'layer.imported'
    | 'layer.deleted'
    | 'cache.hit'
    | 'cache.miss'
    | 'auth.login'
    | 'auth.logout'
    | 'apikey.created'
    | 'apikey.revoked'
    | 'dataset.uploaded'
    | 'dataset.deleted';
  service: string;
  summary: string;
  durationMs: number;
  timestamp: string;
}

export interface TimeSeriesPoint {
  time: string;
  cpuPercent: number;
  memoryMb: number;
  avgLatencyMs: number;
  p95LatencyMs: number;
  requestsPerSec: number;
  cacheHitRate: number;
}

export interface MonitoringSnapshot {
  timestamp: string;
  uptimeSeconds: number;
  mode: 'demo' | 'production';
  services: Array<{
    name: string;
    role: string;
    status: 'healthy' | 'degraded';
    driver: string;
    detail: string;
  }>;
  cpuPercent: number;
  memoryRssMb: number;
  memoryHeapUsedMb: number;
  memoryHeapTotalMb: number;
  latencyP50Ms: number;
  latencyP95Ms: number;
  latencyP99Ms: number;
  totalRequests: number;
  requestsPerSec: number;
  errorRatePercent: number;
  cache: {
    hits: number;
    misses: number;
    hitRatePercent: number;
    keys: number;
    driver: 'memory-ttl' | 'redis';
  };
  series: TimeSeriesPoint[];
  recentRequests: Array<{
    id: string;
    method: string;
    path: string;
    status: number;
    durationMs: number;
    timestamp: string;
  }>;
  recentEvents: EventRecord[];
}

export interface AnalyticsSnapshot {
  totalCalculations: number;
  totalDistanceKm: number;
  totalSavingsKm: number;
  avgSavingsPercent: number;
  cacheHitRatePercent: number;
  totalPois: number;
  totalLayers: number;
  endpointUsage: Array<{
    endpoint: string;
    count: number;
    avgLatencyMs: number;
  }>;
  cityDistribution: Array<{
    city: string;
    pois: number;
    hubs: number;
  }>;
  categoryBreakdown: Array<{
    category: string;
    count: number;
  }>;
  profileShare: Array<{
    profile: string;
    requests: number;
  }>;
}

export interface BasemapConfig {
  mode: 'vector-fallback' | 'pmtiles';
  pmtilesUrl: string;
  osmPbfDataset: string;
  tileSourceLabel: string;
  localPmtilesAvailable?: boolean;
  tileSearchPaths?: string[];
}

export interface AuthUser {
  id: string;
  email: string;
  role: 'admin';
  createdAt: string;
  lastLoginAt: string | null;
}

export interface AuthStatus {
  setupRequired: boolean;
  authenticated: boolean;
  user: AuthUser | null;
  driver: 'memory' | 'postgres';
  sessionTtlHours: number;
  maxUploadMb: number;
  envConfigured: boolean;
}

export interface AuthSessionResponse {
  token: string;
  expiresAt: string;
  user: AuthUser;
}

export interface ApiKeyRecord {
  id: string;
  name: string;
  keyPrefix: string;
  rateLimitPerMinute: number;
  status: 'active' | 'revoked';
  requestCount: number;
  lastUsedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
}

export interface CreatedApiKeyResponse {
  key: ApiKeyRecord;
  secret: string;
}

export interface UploadedDatasetRecord {
  filename: string;
  type: 'geojson' | 'pmtiles' | 'osm-pbf';
  sizeBytes: number;
  uploadedAt: string;
  tileUrl?: string;
  importedLayerId?: string;
  importedFeatureCount?: number;
  indexedStatus?: string;
}

export interface IndexStatusSnapshot {
  postgis: {
    driver: 'memory-spatial' | 'postgis';
    connected: boolean;
    customLayersCount: number;
    importedPoisCount: number;
    seedPoisCount: number;
    uploadedDatasetsCount: number;
    lastError: string | null;
  };
  osmPbf: {
    path: string | null;
    available: boolean;
    sizeBytes: number;
    indexDir: string;
    indexed: boolean;
    indexedCount: number;
    gridCells: number;
    building: boolean;
    progressBlobs: number;
    builtAt: string | null;
    lastError: string | null;
    stale: boolean;
  };
  optionalPostgisImport: {
    enabled: boolean;
    scriptPath: string;
    osm2pgsqlAvailable: boolean;
    imposmAvailable: boolean;
    running: boolean;
    engine: 'osm2pgsql' | 'imposm' | null;
    startedAt: string | null;
    finishedAt: string | null;
    exitCode: number | null;
    lastOutput: string;
  };
}

