import React, { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../lib/api';
import { CATEGORY_LABELS } from '../lib/format';
import { AnalyticsSnapshot } from '../shared/types';

const CHART_COLORS = ['#0F766E', '#0369A1', '#D97706', '#475569', '#0D9488', '#0284C7', '#64748B', '#94A3B8'];

export const AnalyticsView: React.FC = () => {
  const [data, setData] = useState<AnalyticsSnapshot | null>(null);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      const snap = await api.getAnalytics();
      setData(snap);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  if (loading && !data) {
    return (
      <div className="p-6 max-w-[1600px] mx-auto space-y-5">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 bg-white border border-[#E2E8F0] rounded-lg animate-pulse" />
          ))}
        </div>
        <div className="h-80 bg-white border border-[#E2E8F0] rounded-lg animate-pulse" />
      </div>
    );
  }

  if (!data) {
    return <div className="p-6 text-sm text-[#64748B]">Gagal memuat data analitik.</div>;
  }

  const categoryData = data.categoryBreakdown.map((item) => ({
    name: CATEGORY_LABELS[item.category] || item.category,
    count: item.count,
  }));

  return (
    <div className="p-4 lg:p-6 max-w-[1600px] mx-auto space-y-5">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-[#0F172A]">Analitik Operasional & Logistik</h2>
          <p className="text-xs text-[#64748B] mt-0.5">
            Ringkasan performa routing, optimasi armada, distribusi POI Jabodetabek, dan efisiensi cache.
          </p>
        </div>
        <button
          type="button"
          onClick={load}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-[#E2E8F0] rounded-lg text-[#0F172A] hover:bg-[#F8FAFC] whitespace-nowrap"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Muat Ulang
        </button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-white border border-[#E2E8F0] rounded-lg p-4">
          <div className="text-xs text-[#64748B]">Total Kalkulasi Rute</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-[#0F172A] mt-1">
            {data.totalCalculations}
          </div>
          <div className="text-[11px] text-[#64748B] mt-1">Routing, Matrix & VRP</div>
        </div>
        <div className="bg-white border border-[#E2E8F0] rounded-lg p-4">
          <div className="text-xs text-[#64748B]">Akumulasi Jarak</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-[#0F172A] mt-1">
            {data.totalDistanceKm} km
          </div>
          <div className="text-[11px] text-[#64748B] mt-1">Jaringan Jabodetabek</div>
        </div>
        <div className="bg-white border border-[#E2E8F0] rounded-lg p-4">
          <div className="text-xs text-[#64748B]">Penghematan Optimasi</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-[#16A34A] mt-1">
            {data.avgSavingsPercent}%
          </div>
          <div className="text-[11px] text-[#64748B] mt-1">{data.totalSavingsKm} km dihemat</div>
        </div>
        <div className="bg-white border border-[#E2E8F0] rounded-lg p-4">
          <div className="text-xs text-[#64748B]">Rasio Cache Hit</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-[#0F766E] mt-1">
            {data.cacheHitRatePercent}%
          </div>
          <div className="text-[11px] text-[#64748B] mt-1">Redis / TTL Cache</div>
        </div>
        <div className="bg-white border border-[#E2E8F0] rounded-lg p-4">
          <div className="text-xs text-[#64748B]">Indeks Spasial</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-[#0F172A] mt-1">
            {data.totalPois}
          </div>
          <div className="text-[11px] text-[#64748B] mt-1">{data.totalLayers} custom layer</div>
        </div>
      </div>

      {/* Charts Row 1 */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-white border border-[#E2E8F0] rounded-lg p-4">
          <div className="mb-3">
            <h3 className="text-sm font-semibold text-[#0F172A]">Volume Permintaan per Endpoint</h3>
            <p className="text-xs text-[#64748B]">Distribusi trafik API dan rata-rata latensi (ms)</p>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.endpointUsage} margin={{ top: 8, right: 12, left: -12, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="endpoint" tick={{ fontSize: 11, fill: '#475569' }} />
                <YAxis tick={{ fontSize: 11, fill: '#475569' }} />
                <Tooltip
                  contentStyle={{
                    borderColor: '#E2E8F0',
                    borderRadius: '8px',
                    fontSize: '12px',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '11px' }} />
                <Bar dataKey="count" name="Jumlah Request" fill="#0F766E" radius={[4, 4, 0, 0]} />
                <Bar dataKey="avgLatencyMs" name="Latensi Rata-rata (ms)" fill="#0369A1" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white border border-[#E2E8F0] rounded-lg p-4">
          <div className="mb-3">
            <h3 className="text-sm font-semibold text-[#0F172A]">Distribusi POI & Hub per Kota</h3>
            <p className="text-xs text-[#64748B]">Konsentrasi titik logistik di wilayah Jabodetabek</p>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.cityDistribution} margin={{ top: 8, right: 12, left: -12, bottom: 20 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis
                  dataKey="city"
                  tick={{ fontSize: 10, fill: '#475569' }}
                  angle={-18}
                  textAnchor="end"
                />
                <YAxis tick={{ fontSize: 11, fill: '#475569' }} />
                <Tooltip contentStyle={{ borderColor: '#E2E8F0', borderRadius: '8px', fontSize: '12px' }} />
                <Legend wrapperStyle={{ fontSize: '11px' }} />
                <Bar dataKey="pois" name="Total POI" fill="#0369A1" radius={[4, 4, 0, 0]} />
                <Bar dataKey="hubs" name="Hub / Gudang" fill="#0F766E" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Charts Row 2 */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 bg-white border border-[#E2E8F0] rounded-lg p-4">
          <div className="mb-3">
            <h3 className="text-sm font-semibold text-[#0F172A]">Komposisi Kategori POI</h3>
            <p className="text-xs text-[#64748B]">Jumlah objek spasial berdasarkan klasifikasi logistik</p>
          </div>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={categoryData} layout="vertical" margin={{ top: 4, right: 18, left: 28, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis type="number" tick={{ fontSize: 11, fill: '#475569' }} />
                <YAxis type="category" dataKey="name" tick={{ fontSize: 11, fill: '#0F172A' }} width={105} />
                <Tooltip contentStyle={{ borderColor: '#E2E8F0', borderRadius: '8px', fontSize: '12px' }} />
                <Bar dataKey="count" name="Jumlah" radius={[0, 4, 4, 0]}>
                  {categoryData.map((_, idx) => (
                    <Cell key={idx} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-5 bg-white border border-[#E2E8F0] rounded-lg p-4 flex flex-col justify-between">
          <div>
            <h3 className="text-sm font-semibold text-[#0F172A]">Penggunaan Profil Kendaraan</h3>
            <p className="text-xs text-[#64748B] mb-4">Proporsi permintaan routing per moda transportasi</p>
            <div className="space-y-4">
              {data.profileShare.map((item, idx) => {
                const total = Math.max(
                  1,
                  data.profileShare.reduce((acc, p) => acc + p.requests, 0)
                );
                const pct = Math.round((item.requests / total) * 100);
                return (
                  <div key={item.profile}>
                    <div className="flex items-center justify-between text-xs mb-1.5">
                      <span className="font-medium text-[#0F172A]">{item.profile}</span>
                      <span className="font-mono tabular-nums text-[#475569]">
                        {item.requests} req · {pct}%
                      </span>
                    </div>
                    <div className="w-full h-2.5 bg-[#F1F5F9] rounded-full overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{
                          width: `${pct}%`,
                          backgroundColor: CHART_COLORS[idx % CHART_COLORS.length],
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
          <div className="mt-6 pt-4 border-t border-[#F1F5F9] text-xs text-[#64748B]">
            Data analitik diperbarui langsung dari transaksi mesin routing, optimasi armada, dan indeks spasial server.
          </div>
        </div>
      </div>
    </div>
  );
};
