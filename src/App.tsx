import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  BarChart3,
  BookOpen,
  Download,
  KeyRound,
  Layers,
  Loader2,
  LogOut,
  Menu,
  Navigation,
  Route,
  Settings2,
  X,
} from 'lucide-react';
import { api, setAuthToken, setUnauthorizedHandler } from './lib/api';
import {
  clearSavedPmtilesHandle,
  getSavedPmtilesHandle,
  pickAndSavePmtilesHandle,
  readHandleIfPermitted,
  SavedPmtilesHandle,
  supportsFileSystemPicker,
} from './lib/pmtilesStorage';
import { MapStyleTheme } from './lib/pmtilesStyles';
import {
  AuthSessionResponse,
  AuthStatus,
  BasemapConfig,
  CustomLayer,
  GeoJsonFeatureCollection,
  GraphNode,
  LogisticsPreset,
} from './shared/types';
import { AnalyticsView } from './views/AnalyticsView';
import { ApiDocsView } from './views/ApiDocsView';
import { ApiKeysView } from './views/ApiKeysView';
import { LayersGeoJsonView } from './views/LayersGeoJsonView';
import { LoginView } from './views/LoginView';
import { MatrixOptimizeView } from './views/MatrixOptimizeView';
import { MonitoringView } from './views/MonitoringView';
import { RoutingView } from './views/RoutingView';

type ViewId = 'routing' | 'matrix' | 'layers' | 'keys' | 'analytics' | 'monitoring' | 'docs';

const NAV_ITEMS: Array<{ id: ViewId; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'routing', label: 'Peta & Routing', icon: Navigation },
  { id: 'matrix', label: 'Matrix & Optimasi', icon: Route },
  { id: 'layers', label: 'Layer & GeoJSON', icon: Layers },
  { id: 'keys', label: 'API Keys', icon: KeyRound },
  { id: 'analytics', label: 'Analitik', icon: BarChart3 },
  { id: 'monitoring', label: 'Monitoring', icon: Activity },
  { id: 'docs', label: 'API & SDK', icon: BookOpen },
];

export default function App() {
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authChecking, setAuthChecking] = useState(true);

  const [activeView, setActiveView] = useState<ViewId>('routing');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [networkEdges, setNetworkEdges] = useState<GeoJsonFeatureCollection | null>(null);
  const [networkNodes, setNetworkNodes] = useState<GraphNode[]>([]);
  const [presets, setPresets] = useState<LogisticsPreset[]>([]);
  const [customLayers, setCustomLayers] = useState<CustomLayer[]>([]);

  const [basemapConfig, setBasemapConfig] = useState<BasemapConfig>(() => {
    try {
      const raw = localStorage.getItem('andalasgeo-basemap');
      if (raw) {
        const saved = JSON.parse(raw) as { mode?: 'vector-fallback' | 'pmtiles'; pmtilesUrl?: string };
        if (saved.mode === 'pmtiles') {
          return {
            mode: 'pmtiles',
            pmtilesUrl: typeof saved.pmtilesUrl === 'string' ? saved.pmtilesUrl : '',
            osmPbfDataset: '/data/indonesia.osm.pbf',
            tileSourceLabel: 'PMTiles Kustom (indonesia.pmtiles)',
          };
        }
      }
    } catch {
      // Ignore storage errors
    }
    return {
      mode: 'vector-fallback',
      pmtilesUrl: '',
      osmPbfDataset: '/data/indonesia.osm.pbf',
      tileSourceLabel: 'Basemap Kartografi Jabodetabek',
    };
  });
  const [showOsmRaster, setShowOsmRaster] = useState(false);
  const [mapStyleTheme, setMapStyleTheme] = useState<MapStyleTheme>(() => {
    try {
      const saved = localStorage.getItem('andalasgeo-map-style');
      return saved === 'andalas-light' ? 'andalas-light' : 'osm-bright';
    } catch {
      return 'osm-bright';
    }
  });
  const [localPmtilesFile, setLocalPmtilesFile] = useState<File | null>(null);
  const [rememberedPmtiles, setRememberedPmtiles] = useState<SavedPmtilesHandle | null>(null);
  const [handleSavedOk, setHandleSavedOk] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [basemapModalOpen, setBasemapModalOpen] = useState(false);
  const [pmtilesDraftUrl, setPmtilesDraftUrl] = useState(() => basemapConfig.pmtilesUrl || '');
  const [pmtilesDraftMode, setPmtilesDraftMode] = useState<'vector-fallback' | 'pmtiles'>(() => basemapConfig.mode);

  const [toast, setToast] = useState<{ msg: string; tone: 'success' | 'error' } | null>(null);
  const [routeExporter, setRouteExporter] = useState<(() => void) | null>(null);

  const notify = useCallback((msg: string, tone: 'success' | 'error' = 'success') => {
    setToast({ msg, tone });
    setTimeout(() => {
      setToast((curr) => (curr?.msg === msg ? null : curr));
    }, 3000);
  }, []);

  const refreshLayers = useCallback(async () => {
    try {
      const res = await api.getLayers();
      setCustomLayers(res.layers);
    } catch {
      // Keep existing state
    }
  }, []);

  // Check initial auth status before rendering workspace (prevents dashboard flash)
  const checkAuthStatus = useCallback(async () => {
    setAuthChecking(true);
    try {
      const status = await api.getAuthStatus();
      setAuthStatus(status);
    } catch {
      setAuthError('Gagal terhubung ke layanan autentikasi server.');
    } finally {
      setAuthChecking(false);
    }
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setAuthToken(null);
      setAuthError('Sesi Anda telah berakhir. Silakan login kembali.');
      setAuthStatus((prev) =>
        prev ? { ...prev, authenticated: false, user: null } : prev
      );
    });
    void checkAuthStatus();
    return () => setUnauthorizedHandler(null);
  }, [checkAuthStatus]);

  const handleAuthenticated = useCallback(
    (session: AuthSessionResponse) => {
      setAuthToken(session.token);
      setAuthError(null);
      setAuthStatus((prev) => ({
        setupRequired: false,
        authenticated: true,
        user: session.user,
        driver: prev?.driver || 'memory',
        sessionTtlHours: prev?.sessionTtlHours || 12,
        maxUploadMb: prev?.maxUploadMb || 500,
        envConfigured: prev?.envConfigured || false,
      }));
      notify(`Selamat datang, ${session.user.email}`);
    },
    [notify]
  );

  const handleLogout = useCallback(async () => {
    try {
      await api.logout();
    } catch {
      // Clear local session regardless
    }
    setAuthToken(null);
    setNetworkEdges(null);
    setNetworkNodes([]);
    setCustomLayers([]);
    setPresets([]);
    setAuthError(null);
    setActiveView('routing');
    setAuthStatus((prev) =>
      prev ? { ...prev, authenticated: false, user: null } : prev
    );
  }, []);

  // Load workspace data only after authentication succeeds
  useEffect(() => {
    if (!authStatus?.authenticated) return;

    Promise.all([api.getNetwork(), api.getLayers(), api.getBasemapConfig()])
      .then(([net, layers, bm]) => {
        setNetworkEdges(net.edges);
        setNetworkNodes(net.nodes);
        setPresets(net.presets);
        setCustomLayers(layers.layers);

        let restoredMode = bm.mode;
        let restoredUrl = bm.pmtilesUrl || '';
        try {
          const raw = localStorage.getItem('andalasgeo-basemap');
          if (raw) {
            const saved = JSON.parse(raw) as { mode?: 'vector-fallback' | 'pmtiles'; pmtilesUrl?: string };
            if (saved.mode === 'pmtiles' || saved.mode === 'vector-fallback') {
              restoredMode = saved.mode;
            }
            if (typeof saved.pmtilesUrl === 'string' && saved.pmtilesUrl.trim()) {
              restoredUrl = saved.pmtilesUrl.trim();
            }
          }
        } catch {
          // Ignore invalid localStorage state
        }

        setBasemapConfig({
          ...bm,
          mode: restoredMode,
          pmtilesUrl: restoredUrl,
          tileSourceLabel:
            restoredMode === 'pmtiles'
              ? 'PMTiles Kustom (indonesia.pmtiles)'
              : bm.tileSourceLabel,
        });
        setPmtilesDraftUrl(restoredUrl);
        setPmtilesDraftMode(restoredMode);
      })
      .catch(() => {
        notify('Gagal terhubung ke server AndalasGeo', 'error');
      });

    // Try restoring remembered local PMTiles handle from IndexedDB
    getSavedPmtilesHandle().then(async (saved) => {
      if (!saved) return;
      const file = await readHandleIfPermitted(saved, false);
      if (file) {
        setLocalPmtilesFile(file);
        setRememberedPmtiles(saved);
        setHandleSavedOk(true);
        setPmtilesDraftMode('pmtiles');
        setBasemapConfig((prev) => ({
          ...prev,
          mode: 'pmtiles',
          tileSourceLabel: `PMTiles Lokal (${file.name})`,
        }));
      } else {
        setRememberedPmtiles(saved);
      }
    });
  }, [authStatus?.authenticated, notify]);

  const handleRestoreRememberedPmtiles = useCallback(async () => {
    if (!rememberedPmtiles) return;
    const file = await readHandleIfPermitted(rememberedPmtiles, true);
    if (!file) {
      notify('Izin baca file lokal ditolak atau file dipindahkan. Pilih ulang file.', 'error');
      return;
    }
    setLocalPmtilesFile(file);
    setHandleSavedOk(true);
    setPmtilesDraftMode('pmtiles');
    setBasemapConfig((prev) => ({
      ...prev,
      mode: 'pmtiles',
      tileSourceLabel: `PMTiles Lokal (${file.name})`,
    }));
    notify(`Memulihkan ${file.name} langsung di browser`);
  }, [rememberedPmtiles, notify]);

  const handlePickPersistentLocalFile = useCallback(async () => {
    if (!supportsFileSystemPicker()) {
      fileInputRef.current?.click();
      return;
    }
    try {
      const picked = await pickAndSavePmtilesHandle();
      if (!picked) return;
      setLocalPmtilesFile(picked.file);
      setHandleSavedOk(picked.saved);
      if (picked.saved) {
        const saved = await getSavedPmtilesHandle();
        setRememberedPmtiles(saved);
      }
      setPmtilesDraftMode('pmtiles');
      setBasemapConfig((prev) => ({
        ...prev,
        mode: 'pmtiles',
        tileSourceLabel: `PMTiles Lokal (${picked.file.name})`,
      }));
      notify(
        picked.saved
          ? `Memuat ${picked.file.name} (referensi disimpan di browser)`
          : `Memuat ${picked.file.name} langsung di browser`
      );
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      fileInputRef.current?.click();
    }
  }, [notify]);

  const handleActivateServerPmtiles = useCallback(
    async (tileUrl: string, filename: string) => {
      try {
        const updated = await api.updateBasemapConfig({ mode: 'pmtiles', pmtilesUrl: tileUrl });
        setLocalPmtilesFile(null);
        setBasemapConfig({ ...updated, tileSourceLabel: `PMTiles Server (${filename})` });
        setPmtilesDraftMode('pmtiles');
        setPmtilesDraftUrl(tileUrl);
        try {
          localStorage.setItem(
            'andalasgeo-basemap',
            JSON.stringify({ mode: 'pmtiles', pmtilesUrl: tileUrl })
          );
        } catch {
          // Ignore storage errors
        }
        notify(`Basemap dialihkan ke ${filename}`);
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Gagal mengaktifkan PMTiles', 'error');
      }
    },
    [notify]
  );

  const handleSaveBasemap = async () => {
    if (pmtilesDraftMode === 'pmtiles' && localPmtilesFile) {
      setBasemapConfig((prev) => ({
        ...prev,
        mode: 'pmtiles',
        tileSourceLabel: `PMTiles Lokal (${localPmtilesFile.name})`,
      }));
      try {
        localStorage.setItem(
          'andalasgeo-basemap',
          JSON.stringify({ mode: 'pmtiles', pmtilesUrl: pmtilesDraftUrl })
        );
      } catch {
        // Ignore storage errors
      }
      setBasemapModalOpen(false);
      notify(`Memuat ${localPmtilesFile.name} langsung di browser`);
      return;
    }
    try {
      const updated = await api.updateBasemapConfig({
        mode: pmtilesDraftMode,
        pmtilesUrl: pmtilesDraftUrl,
      });
      setBasemapConfig(updated);
      try {
        localStorage.setItem(
          'andalasgeo-basemap',
          JSON.stringify({ mode: updated.mode, pmtilesUrl: updated.pmtilesUrl })
        );
      } catch {
        // Ignore storage errors
      }
      setBasemapModalOpen(false);
      notify('Konfigurasi basemap diperbarui');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'URL PMTiles tidak valid', 'error');
    }
  };

  if (authChecking) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center">
        <div className="flex items-center gap-2.5 text-sm text-[#475569]">
          <Loader2 className="w-4 h-4 animate-spin text-[#0F766E]" />
          <span>Memeriksa sesi AndalasGeo...</span>
        </div>
      </div>
    );
  }

  if (!authStatus?.authenticated) {
    return (
      <LoginView
        authStatus={
          authStatus || {
            setupRequired: false,
            authenticated: false,
            user: null,
            driver: 'memory',
            sessionTtlHours: 12,
            maxUploadMb: 500,
            envConfigured: false,
          }
        }
        initialError={authError}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  const activeNavLabel = NAV_ITEMS.find((i) => i.id === activeView)?.label || 'Peta & Routing';

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A] flex">
      {/* Mobile Sidebar Backdrop */}
      {mobileNavOpen && (
        <div
          className="fixed inset-0 bg-[#0F172A]/30 z-40 lg:hidden"
          onClick={() => setMobileNavOpen(false)}
        />
      )}

      {/* Left Workspace Sidebar */}
      <aside
        className={`fixed lg:static inset-y-0 left-0 z-50 w-60 bg-white border-r border-[#E2E8F0] flex flex-col shrink-0 transition-transform lg:translate-x-0 ${
          mobileNavOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="h-14 px-5 border-b border-[#E2E8F0] flex items-center justify-between">
          <span className="text-base font-bold tracking-tight text-[#0F172A] whitespace-nowrap">
            AndalasGeo
          </span>
          <button
            type="button"
            onClick={() => setMobileNavOpen(false)}
            className="lg:hidden p-1 text-[#64748B] hover:text-[#0F172A]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <nav className="flex-1 p-3 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveView(item.id);
                  setMobileNavOpen(false);
                }}
                className={`w-full flex items-center gap-2.5 px-3 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#F0FDFA] text-[#0F766E]'
                    : 'text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0F172A]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-[#E2E8F0] space-y-3">
          <div className="text-xs text-[#64748B] space-y-0.5">
            <div className="font-medium text-[#0F172A] truncate" title={authStatus.user?.email}>
              {authStatus.user?.email}
            </div>
            <div>Administrator · 53 hub lokal</div>
          </div>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#475569] bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg hover:text-[#DC2626] hover:border-[#FECACA] hover:bg-[#FEF2F2] transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Keluar
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar Contract: Breadcrumb on left + at most 2 concise single-line actions on right */}
        <header className="h-14 bg-white border-b border-[#E2E8F0] px-4 lg:px-6 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-1.5 text-[#475569] hover:bg-[#F1F5F9] rounded-md"
              aria-label="Menu"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2 text-sm truncate">
              <span className="text-[#64748B] hidden sm:inline">AndalasGeo</span>
              <span className="text-[#CBD5E1] hidden sm:inline">/</span>
              <span className="font-semibold text-[#0F172A] truncate">{activeNavLabel}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setBasemapModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-[#E2E8F0] text-[#0F172A] rounded-lg hover:bg-[#F8FAFC] transition-colors whitespace-nowrap shrink-0"
            >
              <Settings2 className="w-3.5 h-3.5" />
              Sumber Peta
            </button>
            {activeView === 'routing' && routeExporter && (
              <button
                type="button"
                onClick={routeExporter}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#0F766E] text-white rounded-lg hover:bg-[#115E59] transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                Ekspor GeoJSON
              </button>
            )}
          </div>
        </header>

        {/* Active View */}
        <main className="flex-1 min-w-0 overflow-auto">
          {activeView === 'routing' && (
            <RoutingView
              networkEdges={networkEdges}
              networkNodes={networkNodes}
              customLayers={customLayers}
              basemapConfig={basemapConfig}
              localPmtilesFile={localPmtilesFile}
              showOsmRaster={showOsmRaster}
              onOpenBasemapModal={() => setBasemapModalOpen(true)}
              onEnableOsm={() => setShowOsmRaster(true)}
              rememberedPmtilesName={!localPmtilesFile ? rememberedPmtiles?.name || null : null}
              onRestoreRememberedPmtiles={handleRestoreRememberedPmtiles}
              mapStyleTheme={mapStyleTheme}
              onNotify={notify}
              onRouteExportReady={(fn) => setRouteExporter(() => fn)}
              onOpenLayersView={() => setActiveView('layers')}
            />
          )}
          {activeView === 'matrix' && (
            <MatrixOptimizeView
              networkEdges={networkEdges}
              networkNodes={networkNodes}
              presets={presets}
              customLayers={customLayers}
              basemapConfig={basemapConfig}
              localPmtilesFile={localPmtilesFile}
              showOsmRaster={showOsmRaster}
              onOpenBasemapModal={() => setBasemapModalOpen(true)}
              onEnableOsm={() => setShowOsmRaster(true)}
              rememberedPmtilesName={!localPmtilesFile ? rememberedPmtiles?.name || null : null}
              onRestoreRememberedPmtiles={handleRestoreRememberedPmtiles}
              mapStyleTheme={mapStyleTheme}
              onNotify={notify}
            />
          )}
          {activeView === 'layers' && (
            <LayersGeoJsonView
              networkEdges={networkEdges}
              networkNodes={networkNodes}
              customLayers={customLayers}
              basemapConfig={basemapConfig}
              localPmtilesFile={localPmtilesFile}
              showOsmRaster={showOsmRaster}
              onOpenBasemapModal={() => setBasemapModalOpen(true)}
              onEnableOsm={() => setShowOsmRaster(true)}
              rememberedPmtilesName={!localPmtilesFile ? rememberedPmtiles?.name || null : null}
              onRestoreRememberedPmtiles={handleRestoreRememberedPmtiles}
              mapStyleTheme={mapStyleTheme}
              onActivateServerPmtiles={handleActivateServerPmtiles}
              onRefreshLayers={refreshLayers}
              onNotify={notify}
            />
          )}
          {activeView === 'keys' && <ApiKeysView onNotify={notify} />}
          {activeView === 'analytics' && <AnalyticsView />}
          {activeView === 'monitoring' && <MonitoringView onNotify={notify} />}
          {activeView === 'docs' && <ApiDocsView />}
        </main>
      </div>

      {/* Basemap Configuration Modal */}
      {basemapModalOpen && (
        <div className="fixed inset-0 z-50 bg-[#0F172A]/40 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E2E8F0] rounded-xl shadow-xl w-full max-w-md p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#0F172A]">Konfigurasi Basemap & PMTiles</h3>
              <button
                type="button"
                onClick={() => setBasemapModalOpen(false)}
                className="text-[#64748B] hover:text-[#0F172A]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-[#475569] mb-1">Mode Sumber Peta</label>
                <select
                  value={pmtilesDraftMode}
                  onChange={(e) => setPmtilesDraftMode(e.target.value as 'vector-fallback' | 'pmtiles')}
                  className="w-full px-3 py-2 text-sm bg-white border border-[#E2E8F0] rounded-lg"
                >
                  <option value="vector-fallback">Vektor Kartografi Jabodetabek (Bawaan)</option>
                  <option value="pmtiles">URL PMTiles Kustom (indonesia.pmtiles)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#475569] mb-1">Style Basemap</label>
                <select
                  value={mapStyleTheme}
                  onChange={(e) => {
                    const next = e.target.value as MapStyleTheme;
                    setMapStyleTheme(next);
                    try {
                      localStorage.setItem('andalasgeo-map-style', next);
                    } catch {
                      // Ignore storage errors
                    }
                  }}
                  className="w-full px-3 py-2 text-sm bg-white border border-[#E2E8F0] rounded-lg"
                >
                  <option value="osm-bright">OSM Bright (Lengkap: Provinsi, Kota, Jalan, POI)</option>
                  <option value="andalas-light">Andalas Light (Minimal Analitik)</option>
                </select>
              </div>

              {pmtilesDraftMode === 'pmtiles' && (
                <div className="space-y-2.5">
                  <div>
                    <label className="block text-xs font-medium text-[#475569] mb-1">
                      URL File PMTiles {localPmtilesFile ? '(diabaikan saat file lokal aktif)' : ''}
                    </label>
                    <input
                      type="text"
                      value={pmtilesDraftUrl}
                      disabled={Boolean(localPmtilesFile)}
                      onChange={(e) => {
                        setPmtilesDraftUrl(e.target.value);
                      }}
                      placeholder="/tiles/indonesia.pmtiles atau https://cdn.example.com/indonesia.pmtiles"
                      className="w-full px-3 py-2 text-xs font-mono bg-white border border-[#E2E8F0] rounded-lg disabled:bg-[#F1F5F9] disabled:text-[#94A3B8]"
                    />
                    <p className="text-[11px] text-[#64748B] mt-1 leading-snug">
                      Status server:{' '}
                      <span className={basemapConfig.localPmtilesAvailable ? 'text-[#16A34A] font-medium' : 'text-[#D97706] font-medium'}>
                        {basemapConfig.localPmtilesAvailable
                          ? 'indonesia.pmtiles ditemukan di server'
                          : 'indonesia.pmtiles belum ada di disk server (data/ atau /data/)'}
                      </span>
                    </p>
                  </div>

                  <div className="p-3 bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg space-y-2">
                    <div className="text-xs font-medium text-[#0F172A]">
                      Atau buka file .pmtiles lokal (tanpa upload)
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handlePickPersistentLocalFile()}
                        className="px-2.5 py-1.5 rounded text-[11px] font-medium bg-[#0F766E] text-white hover:bg-[#115E59]"
                      >
                        Pilih File .pmtiles
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setBasemapModalOpen(false);
                          setActiveView('layers');
                        }}
                        className="px-2.5 py-1.5 rounded text-[11px] font-medium bg-white border border-[#E2E8F0] text-[#0F172A] hover:bg-[#F1F5F9]"
                      >
                        Upload ke Server (maks {authStatus.maxUploadMb} MB)
                      </button>
                      {!localPmtilesFile && rememberedPmtiles && (
                        <button
                          type="button"
                          onClick={() => void handleRestoreRememberedPmtiles()}
                          className="px-2.5 py-1.5 rounded text-[11px] font-medium bg-[#0369A1] text-white hover:bg-[#075985]"
                        >
                          Pulihkan {rememberedPmtiles.name}
                        </button>
                      )}
                    </div>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".pmtiles"
                      onChange={(e) => {
                        const file = e.target.files?.[0] || null;
                        setLocalPmtilesFile(file);
                        setHandleSavedOk(false);
                        if (file) {
                          setPmtilesDraftMode('pmtiles');
                          setBasemapConfig((prev) => ({
                            ...prev,
                            mode: 'pmtiles',
                            tileSourceLabel: `PMTiles Lokal (${file.name})`,
                          }));
                          notify(`Memuat ${file.name} langsung di browser`);
                        }
                      }}
                      className="hidden"
                    />
                    {localPmtilesFile && (
                      <div className="flex items-center justify-between text-[11px] text-[#0F766E] font-mono pt-0.5">
                        <span className="truncate">
                          {localPmtilesFile.name} ({(localPmtilesFile.size / (1024 * 1024)).toFixed(1)} MB)
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setLocalPmtilesFile(null);
                            setRememberedPmtiles(null);
                            setHandleSavedOk(false);
                            if (fileInputRef.current) fileInputRef.current.value = '';
                            void clearSavedPmtilesHandle();
                          }}
                          className="text-[#64748B] hover:text-[#DC2626] font-sans ml-2 shrink-0"
                        >
                          Hapus
                        </button>
                      </div>
                    )}
                    <p className="text-[11px] text-[#64748B] leading-snug">
                      {handleSavedOk
                        ? 'Referensi file disimpan di browser agar bisa dipulihkan cepat setelah refresh.'
                        : 'Catatan: browser tidak menyimpan akses file lokal setelah refresh tanpa izin File System Access API atau file ditaruh di folder data/indonesia.pmtiles pada server.'}
                    </p>
                  </div>
                </div>
              )}

              <label className="flex items-center justify-between gap-3 p-3 bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg cursor-pointer">
                <div>
                  <div className="text-xs font-medium text-[#0F172A]">Overlay Tile OpenStreetMap</div>
                  <div className="text-[11px] text-[#64748B]">Memerlukan akses internet ke tile.openstreetmap.org</div>
                </div>
                <input
                  type="checkbox"
                  checked={showOsmRaster}
                  onChange={(e) => setShowOsmRaster(e.target.checked)}
                  className="rounded border-[#CBD5E1] text-[#0F766E]"
                />
              </label>

              <div className="text-[11px] text-[#64748B] font-mono">
                Dataset produksi: {basemapConfig.osmPbfDataset}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#F1F5F9]">
              <button
                type="button"
                onClick={() => setBasemapModalOpen(false)}
                className="px-3 py-1.5 text-xs font-medium text-[#475569] hover:text-[#0F172A]"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleSaveBasemap}
                className="px-4 py-1.5 text-xs font-medium bg-[#0F766E] text-white rounded-lg hover:bg-[#115E59]"
              >
                Terapkan
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Subtle Toast */}
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-lg shadow-lg text-xs font-medium text-white ${
            toast.tone === 'error' ? 'bg-[#DC2626]' : 'bg-[#0F172A]'
          }`}
        >
          {toast.msg}
        </div>
      )}
    </div>
  );
}
