import React, { useState } from 'react';
import { Check, Copy, ExternalLink, Play } from 'lucide-react';
import { getAuthToken } from '../lib/api';

interface EndpointDef {
  id: string;
  method: 'GET' | 'POST';
  path: string;
  tag: string;
  summary: string;
  defaultBody?: string;
}

const ENDPOINTS: EndpointDef[] = [
  {
    id: 'route',
    method: 'POST',
    path: '/api/v1/route',
    tag: 'Routing',
    summary: 'Hitung rute tercepat antar waypoint (A*)',
    defaultBody: JSON.stringify(
      {
        waypoints: [
          { lng: 106.8832, lat: -6.1045 },
          { lng: 106.8091, lat: -6.2255 },
        ],
        profile: 'car',
        avoidTolls: false,
      },
      null,
      2
    ),
  },
  {
    id: 'matrix',
    method: 'POST',
    path: '/api/v1/matrix',
    tag: 'Matrix & Optimasi',
    summary: 'Hitung matriks jarak & durasi N×M',
    defaultBody: JSON.stringify(
      {
        labels: ['Tanjung Priok', 'Monas', 'SCBD'],
        locations: [
          { lng: 106.8832, lat: -6.1045 },
          { lng: 106.8272, lat: -6.1754 },
          { lng: 106.8091, lat: -6.2255 },
        ],
        profile: 'truck',
      },
      null,
      2
    ),
  },
  {
    id: 'optimize',
    method: 'POST',
    path: '/api/v1/optimize',
    tag: 'Matrix & Optimasi',
    summary: 'Optimasi rute armada VRP/TSP (2-opt)',
    defaultBody: JSON.stringify(
      {
        depot: { id: 'dep', label: 'DC Cakung', lng: 106.9535, lat: -6.1825 },
        stops: [
          { id: 's1', label: 'Thamrin', lng: 106.823, lat: -6.1944, demandKg: 140 },
          { id: 's2', label: 'SCBD', lng: 106.8091, lat: -6.2255, demandKg: 180 },
          { id: 's3', label: 'Kelapa Gading', lng: 106.9062, lat: -6.1585, demandKg: 130 },
        ],
        vehicles: 2,
        profile: 'car',
        roundTrip: true,
      },
      null,
      2
    ),
  },
  {
    id: 'autocomplete',
    method: 'GET',
    path: '/api/v1/autocomplete?q=sudirman&limit=5',
    tag: 'Geocode & POI',
    summary: 'Address & POI autocomplete',
  },
  {
    id: 'reverse',
    method: 'GET',
    path: '/api/v1/reverse?lng=106.8272&lat=-6.1754',
    tag: 'Geocode & POI',
    summary: 'Reverse geocode lat/lng ke alamat terdekat',
  },
  {
    id: 'pois',
    method: 'GET',
    path: '/api/v1/pois?category=gudang&radius=25000&lng=106.8832&lat=-6.1045',
    tag: 'Geocode & POI',
    summary: 'Pencarian POI radius PostGIS',
  },
  {
    id: 'metrics',
    method: 'GET',
    path: '/api/v1/metrics/snapshot',
    tag: 'Observability',
    summary: 'Snapshot monitoring CPU/memory/latency',
  },
];

const SDK_SNIPPETS: Record<string, { label: string; code: string }> = {
  typescript: {
    label: 'TypeScript / JS',
    code: `import { AndalasGeoClient } from '@andalasgeo/sdk';

const geo = new AndalasGeoClient({
  baseUrl: 'http://localhost:3000/api/v1',
  apiKey: 'agk_live_GANTI_DENGAN_KEY_ANDA',
});

const route = await geo.route({
  waypoints: [
    { lng: 106.8832, lat: -6.1045 }, // Tanjung Priok
    { lng: 106.8091, lat: -6.2255 }, // SCBD
  ],
  profile: 'car',
});

console.log(\`Jarak: \${(route.distanceMeters / 1000).toFixed(1)} km\`);`,
  },
  python: {
    label: 'Python',
    code: `from andalasgeo import AndalasGeoClient

client = AndalasGeoClient(
    "http://localhost:3000/api/v1",
    api_key="agk_live_GANTI_DENGAN_KEY_ANDA",
)

route = client.route(
    waypoints=[
        {"lng": 106.8832, "lat": -6.1045},
        {"lng": 106.8091, "lat": -6.2255},
    ],
    profile="truck",
)

print(f"Durasi: {round(route['durationSeconds'] / 60)} menit")`,
  },
  dart: {
    label: 'Dart / Flutter',
    code: `import 'package:andalasgeo_sdk/andalasgeo_sdk.dart';

final client = AndalasGeoClient(
  baseUrl: 'http://localhost:3000/api/v1',
  apiKey: 'agk_live_GANTI_DENGAN_KEY_ANDA',
);

final suggestions = await client.autocomplete('sudirman', limit: 5);
for (final poi in suggestions) {
  print('\${poi.name} (\${poi.city})');
}`,
  },
  kotlin: {
    label: 'Kotlin / Android',
    code: `val client = AndalasGeoClient(
    baseUrl = "http://localhost:3000/api/v1",
    apiKey = "agk_live_GANTI_DENGAN_KEY_ANDA"
)

val route = client.calculateRoute(
    waypoints = listOf(
        Coord(106.8832, -6.1045),
        Coord(106.8091, -6.2255),
    ),
    profile = VehicleProfile.MOTORCYCLE
)
println("Est. biaya: Rp \${route.estimatedCostIdr}")`,
  },
};

export const ApiDocsView: React.FC = () => {
  const [selectedId, setSelectedId] = useState('route');
  const [bodyText, setBodyText] = useState(ENDPOINTS[0].defaultBody || '');
  const [testApiKey, setTestApiKey] = useState('');
  const [responseText, setResponseText] = useState('');
  const [responseMeta, setResponseMeta] = useState<{
    status: number;
    ms: number;
    rateLimit?: string;
  } | null>(null);
  const [running, setRunning] = useState(false);

  const [sdkLang, setSdkLang] = useState('typescript');
  const [copied, setCopied] = useState(false);

  const selected = ENDPOINTS.find((e) => e.id === selectedId) || ENDPOINTS[0];

  const handleSelectEndpoint = (ep: EndpointDef) => {
    setSelectedId(ep.id);
    setBodyText(ep.defaultBody || '');
    setResponseText('');
    setResponseMeta(null);
  };

  const handleExecute = async () => {
    setRunning(true);
    const start = performance.now();
    try {
      const headers: Record<string, string> = {};
      if (selected.method === 'POST') headers['Content-Type'] = 'application/json';
      const trimmedKey = testApiKey.trim();
      if (trimmedKey) {
        headers['X-API-Key'] = trimmedKey;
      } else {
        const token = getAuthToken();
        if (token) headers.Authorization = `Bearer ${token}`;
      }

      const res = await fetch(selected.path, {
        method: selected.method,
        headers,
        body: selected.method === 'POST' ? bodyText : undefined,
      });
      const limit = res.headers.get('x-ratelimit-limit');
      const remaining = res.headers.get('x-ratelimit-remaining');
      const json = await res.json();
      setResponseMeta({
        status: res.status,
        ms: Math.round(performance.now() - start),
        rateLimit: limit && remaining !== null ? `${remaining}/${limit} req` : undefined,
      });
      setResponseText(JSON.stringify(json, null, 2));
    } catch (err) {
      setResponseMeta({ status: 0, ms: Math.round(performance.now() - start) });
      setResponseText(err instanceof Error ? err.message : 'Request gagal');
    } finally {
      setRunning(false);
    }
  };

  const handleCopySdk = async () => {
    await navigator.clipboard.writeText(SDK_SNIPPETS[sdkLang].code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="p-4 lg:p-6 max-w-[1600px] mx-auto space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-[#0F172A]">Dokumentasi Swagger / OpenAPI 3.1 & SDK</h2>
          <p className="text-xs text-[#64748B] mt-0.5">
            Uji endpoint dengan sesi aktif atau header <span className="font-mono">X-API-Key</span> eksternal.
          </p>
        </div>
        <a
          href="/api/v1/openapi.json"
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-[#E2E8F0] rounded-lg text-[#0F172A] hover:bg-[#F8FAFC] whitespace-nowrap"
        >
          <ExternalLink className="w-3.5 h-3.5" />
          Unduh openapi.json
        </a>
      </div>

      {/* Swagger Explorer */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-4 bg-white border border-[#E2E8F0] rounded-lg overflow-hidden divide-y divide-[#F1F5F9]">
          <div className="px-4 py-3 bg-[#F8FAFC] text-xs font-semibold text-[#475569]">
            Daftar Endpoint ({ENDPOINTS.length})
          </div>
          {ENDPOINTS.map((ep) => {
            const active = ep.id === selected.id;
            return (
              <button
                key={ep.id}
                type="button"
                onClick={() => handleSelectEndpoint(ep)}
                className={`w-full text-left px-4 py-3 transition-colors ${
                  active ? 'bg-[#F0FDFA]' : 'hover:bg-[#F8FAFC]'
                }`}
              >
                <div className="flex items-center gap-2">
                  <span
                    className={`text-[11px] font-mono font-semibold ${
                      ep.method === 'POST' ? 'text-[#0F766E]' : 'text-[#0369A1]'
                    }`}
                  >
                    {ep.method}
                  </span>
                  <span className="text-xs font-mono text-[#0F172A] truncate">{ep.path.split('?')[0]}</span>
                </div>
                <div className="text-[11px] text-[#64748B] mt-1">{ep.summary}</div>
              </button>
            );
          })}
        </div>

        <div className="lg:col-span-8 bg-white border border-[#E2E8F0] rounded-lg p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#F1F5F9] pb-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-xs font-mono font-semibold text-[#0F766E]">{selected.method}</span>
                <span className="text-sm font-mono font-semibold text-[#0F172A] break-all">{selected.path}</span>
              </div>
              <p className="text-xs text-[#64748B] mt-0.5">{selected.tag} · {selected.summary}</p>
            </div>
            <button
              type="button"
              onClick={handleExecute}
              disabled={running}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#0F766E] text-white rounded-lg hover:bg-[#115E59] whitespace-nowrap"
            >
              <Play className="w-3.5 h-3.5" />
              {running ? 'Menjalankan...' : 'Try it out'}
            </button>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#475569] mb-1.5">
              Header <span className="font-mono">X-API-Key</span> (opsional — kosongkan untuk memakai sesi login aktif)
            </label>
            <input
              type="text"
              value={testApiKey}
              onChange={(e) => setTestApiKey(e.target.value)}
              placeholder="agk_live_..."
              className="w-full px-3 py-2 text-xs font-mono bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F766E]/25"
            />
          </div>

          {selected.method === 'POST' && (
            <div>
              <label className="block text-xs font-medium text-[#475569] mb-1.5">Request Body (JSON)</label>
              <textarea
                rows={8}
                value={bodyText}
                onChange={(e) => setBodyText(e.target.value)}
                className="w-full p-3 text-xs font-mono bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F766E]/25"
              />
            </div>
          )}

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-xs font-medium text-[#475569]">Response</span>
              {responseMeta && (
                <span
                  className={`text-xs font-mono tabular-nums font-medium ${
                    responseMeta.status >= 200 && responseMeta.status < 300
                      ? 'text-[#16A34A]'
                      : 'text-[#DC2626]'
                  }`}
                >
                  HTTP {responseMeta.status} · {responseMeta.ms} ms
                  {responseMeta.rateLimit ? ` · Sisa ${responseMeta.rateLimit}` : ''}
                </span>
              )}
            </div>
            <pre className="p-3 bg-[#0F172A] text-[#E2E8F0] text-xs font-mono rounded-lg overflow-auto max-h-72 leading-relaxed">
              {responseText || '// Klik "Try it out" untuk melihat respons langsung dari server'}
            </pre>
          </div>
        </div>
      </div>

      {/* Multiplatform SDK Snippets */}
      <div className="bg-white border border-[#E2E8F0] rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-[#F1F5F9] rounded-lg">
            {Object.entries(SDK_SNIPPETS).map(([key, item]) => (
              <button
                key={key}
                type="button"
                onClick={() => setSdkLang(key)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  sdkLang === key ? 'bg-white text-[#0F172A] shadow-xs' : 'text-[#64748B]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={handleCopySdk}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#0F766E] bg-[#F0FDFA] rounded-md hover:bg-[#CCFBF1] whitespace-nowrap"
          >
            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Disalin' : 'Salin Kode'}
          </button>
        </div>
        <pre className="p-4 bg-[#0F172A] text-[#E2E8F0] text-xs font-mono overflow-x-auto leading-relaxed">
          {SDK_SNIPPETS[sdkLang].code}
        </pre>
      </div>

      {/* Production Blueprint Summary */}
      <div className="bg-white border border-[#E2E8F0] rounded-lg p-5 grid grid-cols-1 md:grid-cols-3 gap-6">
        <div>
          <h3 className="text-sm font-semibold text-[#0F172A]">Dataset & Tile Server</h3>
          <p className="text-xs text-[#475569] mt-1.5 leading-relaxed">
            Skrip konversi <span className="font-mono">indonesia.osm.pbf</span> ke <span className="font-mono">indonesia.pmtiles</span> disertakan pada direktori <span className="font-mono">scripts/</span> untuk produksi self-hosted dengan MapLibre GL.
          </p>
        </div>
        <div>
          <h3 className="text-sm font-semibold text-[#0F172A]">Docker, K8s & Event-Driven</h3>
          <p className="text-xs text-[#475569] mt-1.5 leading-relaxed">
            Paket produksi lengkap tersedia di <span className="font-mono">docker-compose.yml</span>, <span className="font-mono">k8s/</span>, <span className="font-mono">monitoring/</span> (Prometheus & Grafana), serta skema PostGIS & Redis.
          </p>
        </div>
        <div>
          <h3 className="text-sm font-semibold text-[#0F172A]">Testing & CI/CD</h3>
          <p className="text-xs text-[#475569] mt-1.5 leading-relaxed">
            Unit & integration test menggunakan Vitest dan Supertest dengan target coverage minimal 80% serta pipeline otomatis pada <span className="font-mono">.github/workflows/ci.yml</span>.
          </p>
        </div>
      </div>
    </div>
  );
};
