import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, Play } from 'lucide-react';
import { GeoMap, MapMarkerItem } from '../components/GeoMap';
import { api } from '../lib/api';
import { downloadJsonFile, formatDistanceKm, formatDuration } from '../lib/format';
import { MapStyleTheme } from '../lib/pmtilesStyles';
import {
  BasemapConfig,
  CustomLayer,
  GeoJsonFeatureCollection,
  GraphNode,
  LogisticsPreset,
  MatrixResponse,
  OptimizeResponse,
  VehicleProfile,
} from '../shared/types';

interface MatrixOptimizeViewProps {
  networkEdges: GeoJsonFeatureCollection | null;
  networkNodes: GraphNode[];
  presets: LogisticsPreset[];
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
}

export const MatrixOptimizeView: React.FC<MatrixOptimizeViewProps> = ({
  networkEdges,
  networkNodes,
  presets,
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
}) => {
  const [selectedPresetId, setSelectedPresetId] = useState<string>('');
  const [vehicles, setVehicles] = useState(2);
  const [profile, setProfile] = useState<VehicleProfile>('car');
  const [roundTrip, setRoundTrip] = useState(true);
  const [activeTab, setActiveTab] = useState<'optimize' | 'matrix'>('optimize');
  const [matrixMetric, setMatrixMetric] = useState<'distance' | 'duration'>('distance');
  const [optimization, setOptimization] = useState<OptimizeResponse | null>(null);
  const [matrix, setMatrix] = useState<MatrixResponse | null>(null);
  const [loading, setLoading] = useState(false);

  const selectedPreset = useMemo(
    () => presets.find((p) => p.id === selectedPresetId) || presets[0],
    [presets, selectedPresetId]
  );

  useEffect(() => {
    if (presets.length > 0 && !selectedPresetId) {
      setSelectedPresetId(presets[0].id);
      setVehicles(presets[0].vehicles);
      setProfile(presets[0].profile);
    }
  }, [presets, selectedPresetId]);

  const runCalculations = useCallback(async () => {
    if (!selectedPreset) return;
    setLoading(true);
    try {
      const allLocs = [selectedPreset.depot, ...selectedPreset.stops];
      const [optRes, matRes] = await Promise.all([
        api.optimizeFleet({
          depot: selectedPreset.depot,
          stops: selectedPreset.stops,
          vehicles,
          profile,
          roundTrip,
        }),
        api.calculateMatrix({
          locations: allLocs.map((s) => ({ lng: s.lng, lat: s.lat })),
          labels: allLocs.map((s) => s.label),
          profile,
        }),
      ]);
      setOptimization(optRes);
      setMatrix(matRes);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal menjalankan optimasi', 'error');
    } finally {
      setLoading(false);
    }
  }, [selectedPreset, vehicles, profile, roundTrip, onNotify]);

  useEffect(() => {
    if (selectedPreset) {
      runCalculations();
    }
  }, [selectedPreset, runCalculations]);

  const markers: MapMarkerItem[] = useMemo(() => {
    if (!selectedPreset) return [];
    const items: MapMarkerItem[] = [
      {
        id: selectedPreset.depot.id,
        lng: selectedPreset.depot.lng,
        lat: selectedPreset.depot.lat,
        label: `Depot: ${selectedPreset.depot.label}`,
        color: '#0F172A',
        badgeText: 'D',
      },
    ];
    if (optimization) {
      optimization.routes.forEach((route) => {
        let stopNum = 1;
        route.stops.forEach((stop, idx) => {
          if (idx === 0 || (roundTrip && idx === route.stops.length - 1)) return;
          items.push({
            id: `${route.vehicleId}-${stop.id}`,
            lng: stop.lng,
            lat: stop.lat,
            label: `${route.vehicleId} #${stopNum}: ${stop.label}`,
            sublabel: stop.demandKg ? `Muatan ${stop.demandKg} kg` : undefined,
            color: route.color,
            badgeText: String(stopNum),
          });
          stopNum += 1;
        });
      });
    } else {
      selectedPreset.stops.forEach((s, i) => {
        items.push({
          id: s.id,
          lng: s.lng,
          lat: s.lat,
          label: s.label,
          color: '#0F766E',
          badgeText: String(i + 1),
        });
      });
    }
    return items;
  }, [selectedPreset, optimization, roundTrip]);

  const handleExportOptimization = () => {
    if (!optimization) return;
    const fc = {
      type: 'FeatureCollection',
      features: optimization.routes.map((r) => ({
        type: 'Feature',
        properties: {
          vehicleId: r.vehicleId,
          distanceMeters: r.distanceMeters,
          durationSeconds: r.durationSeconds,
          totalDemandKg: r.totalDemandKg,
          stops: r.stops.map((s) => s.label),
        },
        geometry: r.geometry,
      })),
    };
    downloadJsonFile('andalasgeo-optimized-fleet.geojson', fc);
    onNotify('Hasil optimasi armada berhasil diekspor ke GeoJSON');
  };

  return (
    <div className="p-4 lg:p-6 space-y-5 max-w-[1600px] mx-auto">
      {/* Control Strip */}
      <div className="bg-white border border-[#E2E8F0] rounded-lg p-4 flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-wrap items-end gap-4">
          <div className="min-w-[240px]">
            <label className="block text-xs font-medium text-[#475569] mb-1">Preset Simulasi Logistik</label>
            <select
              value={selectedPresetId}
              onChange={(e) => {
                const next = presets.find((p) => p.id === e.target.value);
                setSelectedPresetId(e.target.value);
                if (next) {
                  setVehicles(next.vehicles);
                  setProfile(next.profile);
                }
              }}
              className="w-full px-3 py-2 text-sm bg-white border border-[#E2E8F0] rounded-lg text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/25"
            >
              {presets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#475569] mb-1">Profil</label>
            <select
              value={profile}
              onChange={(e) => setProfile(e.target.value as VehicleProfile)}
              className="px-3 py-2 text-sm bg-white border border-[#E2E8F0] rounded-lg text-[#0F172A]"
            >
              <option value="car">Mobil Box</option>
              <option value="motorcycle">Motor Kurir</option>
              <option value="truck">Truk Logistik</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#475569] mb-1">Jumlah Armada</label>
            <select
              value={vehicles}
              onChange={(e) => setVehicles(Number(e.target.value))}
              className="px-3 py-2 text-sm font-mono bg-white border border-[#E2E8F0] rounded-lg text-[#0F172A]"
            >
              {[1, 2, 3, 4].map((v) => (
                <option key={v} value={v}>
                  {v} armada
                </option>
              ))}
            </select>
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-[#475569] pb-2 cursor-pointer select-none whitespace-nowrap">
            <input
              type="checkbox"
              checked={roundTrip}
              onChange={(e) => setRoundTrip(e.target.checked)}
              className="rounded border-[#CBD5E1] text-[#0F766E]"
            />
            Kembali ke depot
          </label>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={runCalculations}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#0F766E] text-white rounded-lg hover:bg-[#115E59] disabled:opacity-60 transition-colors whitespace-nowrap"
          >
            <Play className="w-3.5 h-3.5" />
            {loading ? 'Menghitung...' : 'Hitung Ulang'}
          </button>
          <button
            type="button"
            onClick={handleExportOptimization}
            disabled={!optimization}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white border border-[#E2E8F0] text-[#0F172A] rounded-lg hover:bg-[#F8FAFC] transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Ekspor GeoJSON
          </button>
        </div>
      </div>

      {/* KPI Row */}
      {optimization && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white border border-[#E2E8F0] rounded-lg p-4">
            <div className="text-xs text-[#64748B]">Total Jarak Optimal</div>
            <div className="text-2xl font-semibold font-mono tabular-nums text-[#0F172A] mt-1">
              {formatDistanceKm(optimization.totalDistanceMeters)}
            </div>
            <div className="text-[11px] text-[#64748B] mt-1">
              Baseline: {formatDistanceKm(optimization.baselineDistanceMeters)}
            </div>
          </div>
          <div className="bg-white border border-[#E2E8F0] rounded-lg p-4">
            <div className="text-xs text-[#64748B]">Penghematan Jarak</div>
            <div className="text-2xl font-semibold font-mono tabular-nums text-[#16A34A] mt-1">
              {optimization.savingsPercent}%
            </div>
            <div className="text-[11px] text-[#64748B] mt-1">
              Hemat {formatDistanceKm(optimization.savingsMeters)}
            </div>
          </div>
          <div className="bg-white border border-[#E2E8F0] rounded-lg p-4">
            <div className="text-xs text-[#64748B]">Total Estimasi Waktu</div>
            <div className="text-2xl font-semibold font-mono tabular-nums text-[#0F172A] mt-1">
              {formatDuration(optimization.totalDurationSeconds)}
            </div>
            <div className="text-[11px] text-[#64748B] mt-1">
              {optimization.vehicles} armada aktif
            </div>
          </div>
          <div className="bg-white border border-[#E2E8F0] rounded-lg p-4">
            <div className="text-xs text-[#64748B]">Algoritma & Performa</div>
            <div className="text-sm font-semibold text-[#0F172A] mt-1.5">
              {optimization.algorithm}
            </div>
            <div className="text-[11px] font-mono tabular-nums text-[#64748B] mt-1">
              {optimization.cacheHit ? 'Cache HIT' : 'Fresh solve'} · {optimization.computeTimeMs} ms
            </div>
          </div>
        </div>
      )}

      {/* Map + Tabbed Result Panel */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <div className="lg:col-span-7 bg-white border border-[#E2E8F0] rounded-lg overflow-hidden min-h-[460px]">
          <GeoMap
            networkEdges={networkEdges}
            networkNodes={networkNodes}
            fleetRoutes={optimization?.routes}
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
          />
        </div>

        <div className="lg:col-span-5 bg-white border border-[#E2E8F0] rounded-lg flex flex-col overflow-hidden">
          <div className="p-3 border-b border-[#E2E8F0] flex items-center justify-between gap-2">
            <div className="flex items-center gap-1 p-1 bg-[#F1F5F9] rounded-lg">
              <button
                type="button"
                onClick={() => setActiveTab('optimize')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  activeTab === 'optimize' ? 'bg-white text-[#0F172A] shadow-xs' : 'text-[#64748B]'
                }`}
              >
                Rute Armada
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('matrix')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  activeTab === 'matrix' ? 'bg-white text-[#0F172A] shadow-xs' : 'text-[#64748B]'
                }`}
              >
                Tabel Matrix
              </button>
            </div>
            {activeTab === 'matrix' && (
              <div className="flex items-center gap-1 text-xs">
                <button
                  type="button"
                  onClick={() => setMatrixMetric('distance')}
                  className={`px-2 py-1 rounded ${
                    matrixMetric === 'distance' ? 'bg-[#F0FDFA] text-[#0F766E] font-medium' : 'text-[#64748B]'
                  }`}
                >
                  km
                </button>
                <button
                  type="button"
                  onClick={() => setMatrixMetric('duration')}
                  className={`px-2 py-1 rounded ${
                    matrixMetric === 'duration' ? 'bg-[#F0FDFA] text-[#0F766E] font-medium' : 'text-[#64748B]'
                  }`}
                >
                  mnt
                </button>
              </div>
            )}
          </div>

          <div className="flex-1 overflow-auto max-h-[430px]">
            {activeTab === 'optimize' ? (
              <div className="divide-y divide-[#F1F5F9]">
                {optimization?.routes.map((r) => (
                  <div key={r.vehicleId} className="p-4">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: r.color }} />
                        <span className="text-sm font-semibold text-[#0F172A]">{r.vehicleId}</span>
                      </div>
                      <span className="text-xs font-mono tabular-nums text-[#475569]">
                        {formatDistanceKm(r.distanceMeters)} · {formatDuration(r.durationSeconds)} · {r.totalDemandKg} kg
                      </span>
                    </div>
                    <ol className="mt-2.5 space-y-1.5 text-xs text-[#475569]">
                      {r.stops.map((s, idx) => (
                        <li key={`${r.vehicleId}-${s.id}-${idx}`} className="flex items-center gap-2">
                          <span className="w-5 text-right font-mono tabular-nums text-[#94A3B8]">
                            {idx === 0 || (roundTrip && idx === r.stops.length - 1) ? 'D' : idx}
                          </span>
                          <span className="text-[#0F172A] truncate">{s.label}</span>
                        </li>
                      ))}
                    </ol>
                  </div>
                ))}
              </div>
            ) : (
              matrix && (
                <table className="w-full text-xs border-collapse">
                  <thead className="bg-[#F8FAFC] sticky top-0">
                    <tr>
                      <th className="text-left px-3 py-2 font-medium text-[#64748B] border-b border-[#E2E8F0]">
                        Asal \ Tujuan
                      </th>
                      {matrix.labels.map((lbl, j) => (
                        <th
                          key={j}
                          className="text-right px-2 py-2 font-medium text-[#64748B] border-b border-[#E2E8F0] whitespace-nowrap"
                          title={lbl}
                        >
                          {j === 0 ? 'D' : `T${j}`}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {matrix.labels.map((rowLbl, i) => (
                      <tr key={i} className="hover:bg-[#F8FAFC]">
                        <td
                          className="px-3 py-2 font-medium text-[#0F172A] border-b border-[#F1F5F9] whitespace-nowrap max-w-[140px] truncate"
                          title={rowLbl}
                        >
                          {i === 0 ? 'D · ' : `T${i} · `}
                          {rowLbl}
                        </td>
                        {matrix.labels.map((_, j) => {
                          const val =
                            matrixMetric === 'distance'
                              ? (matrix.distancesMeters[i][j] / 1000).toFixed(1)
                              : String(Math.round(matrix.durationsSeconds[i][j] / 60));
                          return (
                            <td
                              key={j}
                              className={`text-right px-2 py-2 font-mono tabular-nums border-b border-[#F1F5F9] ${
                                i === j ? 'text-[#CBD5E1]' : 'text-[#334155]'
                              }`}
                            >
                              {i === j ? '—' : val}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              )
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
