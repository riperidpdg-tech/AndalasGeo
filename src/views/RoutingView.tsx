import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDownUp,
  Car,
  Bike,
  Truck,
  Download,
  Navigation,
  Plus,
  Trash2,
  RotateCcw,
  Ship,
} from 'lucide-react';
import { AutocompleteInput } from '../components/AutocompleteInput';
import { GeoMap, MapMarkerItem } from '../components/GeoMap';
import { api } from '../lib/api';
import { downloadJsonFile, formatDistanceKm, formatDuration, formatIdr } from '../lib/format';
import { MapStyleTheme } from '../lib/pmtilesStyles';
import {
  BasemapConfig,
  CustomLayer,
  GeoDataSource,
  GeoJsonFeatureCollection,
  GraphNode,
  PoiItem,
  RouteResponse,
  VehicleProfile,
} from '../shared/types';

const SOURCE_LABELS: Record<GeoDataSource, string> = {
  'osm-pbf': 'OSM PBF',
  'postgis-import': 'PostGIS Import',
  seed: 'Jabodetabek Demo',
  coord: 'Koordinat',
};

interface WaypointEntry {
  id: string;
  label: string;
  lng: number;
  lat: number;
}

interface RoutingViewProps {
  networkEdges: GeoJsonFeatureCollection | null;
  networkNodes: GraphNode[];
  customLayers: CustomLayer[];
  basemapConfig: BasemapConfig;
  localPmtilesFile?: File | null;
  showOsmRaster: boolean;
  onOpenBasemapModal?: () => void;
  onEnableOsm?: () => void;
  rememberedPmtilesName?: string | null;
  onRestoreRememberedPmtiles?: () => void;
  mapStyleTheme?: MapStyleTheme;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
  onRouteExportReady?: (fn: (() => void) | null) => void;
  onOpenLayersView?: () => void;
}

const DEFAULT_WAYPOINTS: WaypointEntry[] = [
  { id: 'wp-1', label: 'Pelabuhan Tanjung Priok Terminal 3', lng: 106.8832, lat: -6.1045 },
  { id: 'wp-2', label: 'Pacific Place SCBD', lng: 106.8091, lat: -6.2255 },
];

export const RoutingView: React.FC<RoutingViewProps> = ({
  networkEdges,
  networkNodes,
  customLayers,
  basemapConfig,
  localPmtilesFile,
  showOsmRaster,
  onOpenBasemapModal,
  onEnableOsm,
  rememberedPmtilesName,
  onRestoreRememberedPmtiles,
  mapStyleTheme,
  onNotify,
  onRouteExportReady,
  onOpenLayersView,
}) => {
  const [waypoints, setWaypoints] = useState<WaypointEntry[]>(DEFAULT_WAYPOINTS);
  const [profile, setProfile] = useState<VehicleProfile>('car');
  const [avoidTolls, setAvoidTolls] = useState(false);
  const [route, setRoute] = useState<RouteResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [reverseInfo, setReverseInfo] = useState<{
    label: string;
    address: string;
    lng: number;
    lat: number;
    source: GeoDataSource;
    distanceMeters: number;
  } | null>(null);
  const [focusCoord, setFocusCoord] = useState<{ lng: number; lat: number; zoom?: number } | null>(null);

  const computeRoute = useCallback(
    async (wps: WaypointEntry[], prof: VehicleProfile, noTolls: boolean) => {
      if (wps.length < 2) {
        setRoute(null);
        return;
      }
      setLoading(true);
      try {
        const res = await api.calculateRoute({
          waypoints: wps.map((w) => ({ lng: w.lng, lat: w.lat })),
          profile: prof,
          avoidTolls: noTolls,
        });
        setRoute(res);
      } catch (err) {
        setRoute(null);
        onNotify(err instanceof Error ? err.message : 'Gagal menghitung rute', 'error');
      } finally {
        setLoading(false);
      }
    },
    [onNotify]
  );

  useEffect(() => {
    computeRoute(waypoints, profile, avoidTolls);
  }, [waypoints, profile, avoidTolls, computeRoute]);

  const handleExportRoute = useCallback(() => {
    if (!route) {
      onNotify('Belum ada rute aktif untuk diekspor', 'error');
      return;
    }
    const fc = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: {
            profile: route.profile,
            distanceMeters: route.distanceMeters,
            durationSeconds: route.durationSeconds,
            estimatedCostIdr: route.estimatedCostIdr,
            tollSegments: route.tollSegments,
            ferrySegments: route.ferrySegments ?? 0,
          },
          geometry: route.geometry,
        },
        ...waypoints.map((w, i) => ({
          type: 'Feature',
          properties: { order: i + 1, label: w.label },
          geometry: { type: 'Point', coordinates: [w.lng, w.lat] },
        })),
      ],
    };
    downloadJsonFile('andalasgeo-route.geojson', fc);
    onNotify('Rute berhasil diekspor sebagai GeoJSON');
  }, [route, waypoints, onNotify]);

  useEffect(() => {
    onRouteExportReady?.(() => handleExportRoute);
    return () => onRouteExportReady?.(null);
  }, [handleExportRoute, onRouteExportReady]);

  const handleMapClick = async (lng: number, lat: number) => {
    try {
      const { result } = await api.reverseGeocode(lng, lat);
      setReverseInfo({
        label: result.label,
        address: `${result.district}, ${result.city}`,
        lng,
        lat,
        source: result.source,
        distanceMeters: result.distanceMeters,
      });
    } catch {
      setReverseInfo({
        label: 'Titik Peta',
        address: `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
        lng,
        lat,
        source: 'coord',
        distanceMeters: 0,
      });
    }
  };

  const applyPoiToWaypoint = (idx: number, poi: PoiItem) => {
    setWaypoints((prev) =>
      prev.map((wp, i) => (i === idx ? { ...wp, label: poi.name, lng: poi.lng, lat: poi.lat } : wp))
    );
    setFocusCoord({ lng: poi.lng, lat: poi.lat, zoom: 11.8 });
  };

  const swapEndpoints = () => {
    if (waypoints.length < 2) return;
    setWaypoints((prev) => [...prev].reverse());
  };

  const addWaypoint = () => {
    if (waypoints.length >= 6) {
      onNotify('Maksimal 6 waypoint untuk tampilan rute ini', 'error');
      return;
    }
    setWaypoints((prev) => [
      ...prev,
      { id: `wp-${Date.now()}`, label: 'DC Cakung Logistics Park', lng: 106.9535, lat: -6.1825 },
    ]);
  };

  const removeWaypoint = (idx: number) => {
    if (waypoints.length <= 2) return;
    setWaypoints((prev) => prev.filter((_, i) => i !== idx));
  };

  const markers: MapMarkerItem[] = useMemo(
    () =>
      waypoints.map((wp, idx) => ({
        id: wp.id,
        lng: wp.lng,
        lat: wp.lat,
        label: wp.label,
        sublabel: `${wp.lat.toFixed(4)}, ${wp.lng.toFixed(4)}`,
        color: idx === 0 ? '#0F766E' : idx === waypoints.length - 1 ? '#0369A1' : '#475569',
        badgeText: String(idx + 1),
      })),
    [waypoints]
  );

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 h-[calc(100vh-56px)] min-h-[620px]">
      {/* Left Control Panel */}
      <div className="lg:col-span-4 xl:col-span-3 bg-white border-r border-[#E2E8F0] flex flex-col overflow-hidden">
        <div className="p-4 border-b border-[#E2E8F0] space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#0F172A]">Perencana Rute</h2>
            <button
              type="button"
              onClick={() => setWaypoints(DEFAULT_WAYPOINTS)}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#475569] hover:text-[#0F172A] whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset
            </button>
          </div>

          {/* Vehicle Profile Selector */}
          <div className="grid grid-cols-3 gap-1 p-1 bg-[#F1F5F9] rounded-lg">
            {([
              { id: 'car', label: 'Mobil', icon: Car },
              { id: 'motorcycle', label: 'Motor', icon: Bike },
              { id: 'truck', label: 'Truk', icon: Truck },
            ] as const).map((item) => {
              const Icon = item.icon;
              const active = profile === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setProfile(item.id)}
                  className={`flex items-center justify-center gap-1.5 py-1.5 px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    active ? 'bg-white text-[#0F766E] shadow-xs' : 'text-[#475569] hover:text-[#0F172A]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {item.label}
                </button>
              );
            })}
          </div>

          {/* Waypoint Inputs */}
          <div className="space-y-2.5">
            {waypoints.map((wp, idx) => (
              <div key={wp.id} className="flex items-center gap-1.5">
                <div className="flex-1 min-w-0">
                  <AutocompleteInput
                    value={wp.label}
                    markerText={String(idx + 1)}
                    markerColor={idx === 0 ? '#0F766E' : idx === waypoints.length - 1 ? '#0369A1' : '#475569'}
                    onChange={(val) =>
                      setWaypoints((prev) => prev.map((w, i) => (i === idx ? { ...w, label: val } : w)))
                    }
                    onSelect={(poi) => applyPoiToWaypoint(idx, poi)}
                    placeholder={idx === 0 ? 'Titik asal...' : 'Titik tujuan...'}
                  />
                </div>
                {waypoints.length > 2 && (
                  <button
                    type="button"
                    onClick={() => removeWaypoint(idx)}
                    className="p-2 text-[#64748B] hover:text-[#DC2626] rounded-lg hover:bg-[#FEF2F2] transition-colors shrink-0"
                    title="Hapus waypoint"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>

          {/* Utility actions */}
          <div className="flex items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={addWaypoint}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#0F766E] bg-[#F0FDFA] hover:bg-[#CCFBF1] rounded-md transition-colors whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Waypoint
              </button>
              <button
                type="button"
                onClick={swapEndpoints}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#475569] bg-[#F1F5F9] hover:bg-[#E2E8F0] rounded-md transition-colors whitespace-nowrap"
              >
                <ArrowDownUp className="w-3.5 h-3.5" />
                Balik
              </button>
            </div>

            <label className="inline-flex items-center gap-1.5 text-xs text-[#475569] cursor-pointer select-none whitespace-nowrap">
              <input
                type="checkbox"
                checked={avoidTolls}
                onChange={(e) => setAvoidTolls(e.target.checked)}
                className="rounded border-[#CBD5E1] text-[#0F766E] focus:ring-[#0F766E]"
              />
              Hindari tol
            </label>
          </div>
        </div>

        {/* Route Summary KPIs */}
        <div className="px-4 py-3 border-b border-[#E2E8F0] bg-[#F8FAFC]">
          {loading && !route ? (
            <div className="h-14 animate-pulse bg-[#E2E8F0] rounded-lg" />
          ) : route ? (
            <div className="space-y-2">
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <div className="text-[11px] text-[#64748B]">Jarak</div>
                  <div className="text-base font-semibold font-mono tabular-nums text-[#0F172A]">
                    {formatDistanceKm(route.distanceMeters)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[#64748B]">Durasi</div>
                  <div className="text-base font-semibold font-mono tabular-nums text-[#0F766E]">
                    {formatDuration(route.durationSeconds)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[#64748B]">Est. Biaya</div>
                  <div className="text-sm font-semibold font-mono tabular-nums text-[#0F172A] mt-0.5">
                    {formatIdr(route.estimatedCostIdr)}
                  </div>
                </div>
              </div>
              <div className="flex items-center justify-between text-[11px] text-[#64748B] font-mono tabular-nums">
                <span>
                  {route.engine === 'osrm-road-graph' ? 'Jalan OSM (OSRM)' : 'Graf Demo Jabodetabek'} · {route.tollSegments} tol{(route.ferrySegments ?? 0) > 0 ? ` · ${route.ferrySegments} feri` : ''} · {route.cacheHit ? 'HIT' : 'Baru'} · {route.computeTimeMs} ms
                </span>
                <button
                  type="button"
                  onClick={handleExportRoute}
                  className="inline-flex items-center gap-1 font-sans font-medium text-[#0F766E] hover:underline whitespace-nowrap"
                >
                  <Download className="w-3 h-3" />
                  GeoJSON
                </button>
              </div>
            </div>
          ) : (
            <div className="text-xs text-[#64748B]">Pilih minimal dua titik lokasi.</div>
          )}
        </div>

        {/* Turn-by-Turn Instructions */}
        <div className="flex-1 overflow-y-auto divide-y divide-[#F1F5F9]">
          <div className="px-4 py-2 text-[11px] font-semibold text-[#64748B] bg-white sticky top-0 border-b border-[#F1F5F9]">
            Instruksi Belokan ({route?.steps.length ?? 0} langkah)
          </div>
          {route?.steps.map((step, i) => {
            const isFerry = step.roadClass === 'feri' || step.mode === 'ferry';
            return (
              <button
                key={`${step.roadName}-${i}`}
                type="button"
                onClick={() => setFocusCoord({ lng: step.location[0], lat: step.location[1], zoom: isFerry ? 11.5 : 13 })}
                className={`w-full text-left px-4 py-2.5 flex items-start gap-2.5 transition-colors ${
                  isFerry ? 'bg-[#F0F9FF] hover:bg-[#E0F2FE]' : 'hover:bg-[#F8FAFC]'
                }`}
              >
                {isFerry ? (
                  <Ship className="w-3.5 h-3.5 text-[#0369A1] mt-0.5 shrink-0" />
                ) : (
                  <Navigation
                    className="w-3.5 h-3.5 text-[#0F766E] mt-0.5 shrink-0"
                    style={{ transform: `rotate(${step.bearing}deg)` }}
                  />
                )}
                <div className="min-w-0 flex-1">
                  <div className={`text-xs font-medium leading-snug ${isFerry ? 'text-[#0C4A6E]' : 'text-[#0F172A]'}`}>
                    {step.instruction}
                  </div>
                  <div className={`text-[11px] font-mono tabular-nums mt-0.5 ${isFerry ? 'text-[#0369A1]' : 'text-[#64748B]'}`}>
                    {formatDistanceKm(step.distanceMeters)} · {formatDuration(step.durationSeconds)} · {isFerry ? 'penyeberangan feri' : step.roadClass}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Interactive Map Canvas */}
      <div className="lg:col-span-8 xl:col-span-9 relative">
        <GeoMap
          networkEdges={networkEdges}
          networkNodes={networkNodes}
          routeCoordinates={route?.geometry.coordinates}
          ferryGeometries={route?.ferryGeometries}
          customLayers={customLayers}
          markers={markers}
          basemapConfig={basemapConfig}
          localPmtilesFile={localPmtilesFile}
          showOsmRaster={showOsmRaster}
          onOpenBasemapModal={onOpenBasemapModal}
          onEnableOsm={onEnableOsm}
          rememberedPmtilesName={rememberedPmtilesName}
          onRestoreRememberedPmtiles={onRestoreRememberedPmtiles}
          mapStyleTheme={mapStyleTheme}
          onMapClick={handleMapClick}
          focusCoord={focusCoord}
        />

        {/* Reverse Geocode Popover Card on Map Click */}
        {reverseInfo && (
          <div className="absolute bottom-4 left-4 right-4 sm:right-auto sm:w-80 bg-white border border-[#E2E8F0] rounded-lg shadow-md p-3.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[11px] text-[#64748B]">
                  Reverse Geocode · {SOURCE_LABELS[reverseInfo.source]}
                </div>
                <div className="text-sm font-semibold text-[#0F172A] truncate mt-0.5">{reverseInfo.label}</div>
                <div className="text-xs text-[#475569] leading-snug">{reverseInfo.address}</div>
                <div className="text-[11px] font-mono tabular-nums text-[#64748B] mt-1">
                  {reverseInfo.lat.toFixed(5)}, {reverseInfo.lng.toFixed(5)}
                  {reverseInfo.source !== 'coord' && ` · ${formatDistanceKm(reverseInfo.distanceMeters)}`}
                </div>
                {reverseInfo.source === 'coord' && onOpenLayersView && (
                  <button
                    type="button"
                    onClick={onOpenLayersView}
                    className="mt-1.5 text-[11px] font-medium text-[#0369A1] hover:underline"
                  >
                    Kelola indeks OSM PBF &amp; PostGIS →
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => setReverseInfo(null)}
                className="text-xs text-[#64748B] hover:text-[#0F172A] px-1 shrink-0"
              >
                Tutup
              </button>
            </div>
            <div className="flex items-center gap-2 mt-3">
              <button
                type="button"
                onClick={() => {
                  setWaypoints((prev) => [
                    { id: prev[0].id, label: reverseInfo.label, lng: reverseInfo.lng, lat: reverseInfo.lat },
                    ...prev.slice(1),
                  ]);
                  setReverseInfo(null);
                }}
                className="flex-1 py-1.5 px-2.5 text-xs font-medium bg-[#0F766E] text-white rounded-md hover:bg-[#115E59] transition-colors whitespace-nowrap"
              >
                Jadikan Asal
              </button>
              <button
                type="button"
                onClick={() => {
                  setWaypoints((prev) => [
                    ...prev.slice(0, -1),
                    { id: prev[prev.length - 1].id, label: reverseInfo.label, lng: reverseInfo.lng, lat: reverseInfo.lat },
                  ]);
                  setReverseInfo(null);
                }}
                className="flex-1 py-1.5 px-2.5 text-xs font-medium bg-[#F1F5F9] text-[#0F172A] rounded-md hover:bg-[#E2E8F0] transition-colors whitespace-nowrap"
              >
                Jadikan Tujuan
              </button>
            </div>
          </div>
        )}

        {/* Legend bottom-left */}
        {!reverseInfo && (
          <div className="absolute bottom-4 left-4 bg-white/95 border border-[#E2E8F0] rounded-lg px-3 py-2 text-[11px] text-[#475569] flex items-center gap-4 shadow-xs">
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <span className="w-3 h-0.5 bg-[#0F766E] inline-block" />
              Rute Aktif
            </span>
            {(route?.ferrySegments ?? 0) > 0 && (
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-[#0369A1]">
                <span className="w-3.5 border-t-2 border-dashed border-[#0369A1] inline-block" />
                Penyeberangan Feri
              </span>
            )}
            {basemapConfig.mode !== 'pmtiles' && !localPmtilesFile && (
              <>
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <span className="w-3 h-0.5 bg-[#F59E0B] inline-block" />
                  Ruas Tol
                </span>
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <span className="w-3 h-0.5 bg-[#94A3B8] inline-block" />
                  Jalan Arteri
                </span>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
