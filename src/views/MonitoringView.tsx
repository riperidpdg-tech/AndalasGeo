import React, { useCallback, useEffect, useState } from 'react';
import { ExternalLink, Pause, Play, RefreshCw, Trash2 } from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../lib/api';
import { formatUptime } from '../lib/format';
import { MonitoringSnapshot } from '../shared/types';

interface MonitoringViewProps {
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

export const MonitoringView: React.FC<MonitoringViewProps> = ({ onNotify }) => {
  const [snap, setSnap] = useState<MonitoringSnapshot | null>(null);
  const [live, setLive] = useState(true);
  const [loading, setLoading] = useState(true);

  const fetchMetrics = useCallback(async () => {
    try {
      const data = await api.getMonitoring();
      setSnap(data);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchMetrics();
    if (!live) return;
    const id = setInterval(fetchMetrics, 3000);
    return () => clearInterval(id);
  }, [live, fetchMetrics]);

  const handleFlushCache = async () => {
    try {
      await api.flushCache();
      await fetchMetrics();
      onNotify('Cache Redis/TTL berhasil dikosongkan');
    } catch {
      onNotify('Gagal mengosongkan cache', 'error');
    }
  };

  if (loading && !snap) {
    return (
      <div className="p-6 max-w-[1600px] mx-auto space-y-5">
        <div className="h-28 bg-white border border-[#E2E8F0] rounded-lg animate-pulse" />
        <div className="h-72 bg-white border border-[#E2E8F0] rounded-lg animate-pulse" />
      </div>
    );
  }

  if (!snap) {
    return <div className="p-6 text-sm text-[#64748B]">Tidak dapat memuat metrik server.</div>;
  }

  return (
    <div className="p-4 lg:p-6 max-w-[1600px] mx-auto space-y-5">
      {/* Header Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-[#0F172A]">Monitoring Performa Layanan Real-Time</h2>
          <p className="text-xs text-[#64748B] mt-0.5 font-mono tabular-nums">
            Mode: {snap.mode} · Uptime: {formatUptime(snap.uptimeSeconds)} · Update: {new Date(snap.timestamp).toTimeString().slice(0, 8)}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setLive((l) => !l)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
              live
                ? 'bg-[#F0FDFA] border-[#99F6E4] text-[#0F766E]'
                : 'bg-white border-[#E2E8F0] text-[#475569]'
            }`}
          >
            {live ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            {live ? 'Live (3 dtk)' : 'Dijeda'}
          </button>
          <button
            type="button"
            onClick={fetchMetrics}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-[#E2E8F0] rounded-lg text-[#0F172A] hover:bg-[#F8FAFC] whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
          <button
            type="button"
            onClick={handleFlushCache}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-[#E2E8F0] rounded-lg text-[#475569] hover:text-[#DC2626] whitespace-nowrap"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Flush Cache
          </button>
          <a
            href="/metrics"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#0F766E] text-white rounded-lg hover:bg-[#115E59] whitespace-nowrap"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Prometheus /metrics
          </a>
        </div>
      </div>

      {/* Live Telemetry KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-6 gap-4">
        <div className="bg-white border border-[#E2E8F0] rounded-lg p-4">
          <div className="text-xs text-[#64748B]">CPU Usage</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-[#0F172A] mt-1">
            {snap.cpuPercent}%
          </div>
          <div className="text-[11px] text-[#64748B] mt-1">Proses Node.js</div>
        </div>
        <div className="bg-white border border-[#E2E8F0] rounded-lg p-4">
          <div className="text-xs text-[#64748B]">Memory RSS</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-[#0F172A] mt-1">
            {snap.memoryRssMb} MB
          </div>
          <div className="text-[11px] font-mono tabular-nums text-[#64748B] mt-1">
            Heap {snap.memoryHeapUsedMb}/{snap.memoryHeapTotalMb} MB
          </div>
        </div>
        <div className="bg-white border border-[#E2E8F0] rounded-lg p-4">
          <div className="text-xs text-[#64748B]">Latency p50</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-[#0F766E] mt-1">
            {snap.latencyP50Ms} ms
          </div>
          <div className="text-[11px] font-mono tabular-nums text-[#64748B] mt-1">
            p95: {snap.latencyP95Ms} ms
          </div>
        </div>
        <div className="bg-white border border-[#E2E8F0] rounded-lg p-4">
          <div className="text-xs text-[#64748B]">Latency p99</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-[#D97706] mt-1">
            {snap.latencyP99Ms} ms
          </div>
          <div className="text-[11px] font-mono tabular-nums text-[#64748B] mt-1">
            Error {snap.errorRatePercent}%
          </div>
        </div>
        <div className="bg-white border border-[#E2E8F0] rounded-lg p-4">
          <div className="text-xs text-[#64748B]">Throughput</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-[#0F172A] mt-1">
            {snap.requestsPerSec} req/s
          </div>
          <div className="text-[11px] font-mono tabular-nums text-[#64748B] mt-1">
            Total {snap.totalRequests} req
          </div>
        </div>
        <div className="bg-white border border-[#E2E8F0] rounded-lg p-4">
          <div className="text-xs text-[#64748B]">Cache Hit Rate</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-[#16A34A] mt-1">
            {snap.cache.hitRatePercent}%
          </div>
          <div className="text-[11px] font-mono tabular-nums text-[#64748B] mt-1">
            {snap.cache.hits} hit · {snap.cache.misses} miss
          </div>
        </div>
      </div>

      {/* Real-time Time Series Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-white border border-[#E2E8F0] rounded-lg p-4">
          <div className="mb-3">
            <h3 className="text-sm font-semibold text-[#0F172A]">CPU (%) & Memory RSS (MB)</h3>
            <p className="text-xs text-[#64748B]">Sampling runtime langsung setiap 3 detik</p>
          </div>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={snap.series} margin={{ top: 8, right: 12, left: -12, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="time" tick={{ fontSize: 10, fill: '#475569' }} />
                <YAxis yAxisId="left" tick={{ fontSize: 10, fill: '#475569' }} />
                <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 10, fill: '#475569' }} />
                <Tooltip contentStyle={{ borderColor: '#E2E8F0', borderRadius: '8px', fontSize: '12px' }} />
                <Legend wrapperStyle={{ fontSize: '11px' }} />
                <Area
                  yAxisId="left"
                  type="monotone"
                  dataKey="cpuPercent"
                  name="CPU (%)"
                  stroke="#0F766E"
                  fill="#0F766E"
                  fillOpacity={0.14}
                  isAnimationActive={false}
                />
                <Area
                  yAxisId="right"
                  type="monotone"
                  dataKey="memoryMb"
                  name="Memory RSS (MB)"
                  stroke="#0369A1"
                  fill="#0369A1"
                  fillOpacity={0.1}
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white border border-[#E2E8F0] rounded-lg p-4">
          <div className="mb-3">
            <h3 className="text-sm font-semibold text-[#0F172A]">Request Latency (Avg & p95)</h3>
            <p className="text-xs text-[#64748B]">Waktu respons endpoint API dalam milidetik</p>
          </div>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={snap.series} margin={{ top: 8, right: 12, left: -12, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="time" tick={{ fontSize: 10, fill: '#475569' }} />
                <YAxis tick={{ fontSize: 10, fill: '#475569' }} />
                <Tooltip contentStyle={{ borderColor: '#E2E8F0', borderRadius: '8px', fontSize: '12px' }} />
                <Legend wrapperStyle={{ fontSize: '11px' }} />
                <Line
                  type="monotone"
                  dataKey="avgLatencyMs"
                  name="Avg (ms)"
                  stroke="#0F766E"
                  strokeWidth={2}
                  dot={false}
                  isAnimationActive={false}
                />
                <Line
                  type="monotone"
                  dataKey="p95LatencyMs"
                  name="p95 (ms)"
                  stroke="#D97706"
                  strokeWidth={2}
                  dot={false}
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Services Table & Event Stream */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-6 bg-white border border-[#E2E8F0] rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-[#E2E8F0]">
            <h3 className="text-sm font-semibold text-[#0F172A]">Status Komponen Microservice</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-[#F8FAFC]">
                <tr>
                  <th className="text-left px-4 py-2 font-medium text-[#64748B] border-b border-[#E2E8F0]">Layanan</th>
                  <th className="text-left px-4 py-2 font-medium text-[#64748B] border-b border-[#E2E8F0]">Driver</th>
                  <th className="text-left px-4 py-2 font-medium text-[#64748B] border-b border-[#E2E8F0]">Status</th>
                  <th className="text-left px-4 py-2 font-medium text-[#64748B] border-b border-[#E2E8F0]">Ringkasan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9]">
                {snap.services.map((svc) => (
                  <tr key={svc.name} className="hover:bg-[#F8FAFC]">
                    <td className="px-4 py-2.5 font-mono font-medium text-[#0F172A]">{svc.name}</td>
                    <td className="px-4 py-2.5 font-mono text-[#475569]">{svc.driver}</td>
                    <td className="px-4 py-2.5 font-medium text-[#16A34A]">
                      {svc.status === 'healthy' ? 'Healthy' : 'Degraded'}
                    </td>
                    <td className="px-4 py-2.5 text-[#475569]">{svc.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="lg:col-span-6 bg-white border border-[#E2E8F0] rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-[#E2E8F0]">
            <h3 className="text-sm font-semibold text-[#0F172A]">Event Bus Stream (Terbaru)</h3>
          </div>
          <div className="max-h-64 overflow-y-auto divide-y divide-[#F1F5F9]">
            {snap.recentEvents.length === 0 ? (
              <div className="p-4 text-xs text-[#64748B]">Belum ada event. Coba jalankan kalkulasi rute atau pencarian POI.</div>
            ) : (
              snap.recentEvents.map((ev) => (
                <div key={ev.id} className="px-4 py-2.5 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-[#0F172A] truncate">{ev.summary}</div>
                    <div className="text-[11px] font-mono text-[#64748B] mt-0.5">
                      {ev.type} · {ev.service}
                    </div>
                  </div>
                  <span className="text-[11px] font-mono tabular-nums text-[#64748B] shrink-0">
                    {ev.durationMs} ms
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Recent HTTP Requests */}
      <div className="bg-white border border-[#E2E8F0] rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-[#E2E8F0]">
          <h3 className="text-sm font-semibold text-[#0F172A]">Riwayat Request HTTP Terbaru</h3>
        </div>
        <div className="overflow-x-auto max-h-64">
          <table className="w-full text-xs">
            <thead className="bg-[#F8FAFC] sticky top-0">
              <tr>
                <th className="text-left px-4 py-2 font-medium text-[#64748B] border-b border-[#E2E8F0]">Waktu</th>
                <th className="text-left px-4 py-2 font-medium text-[#64748B] border-b border-[#E2E8F0]">Method</th>
                <th className="text-left px-4 py-2 font-medium text-[#64748B] border-b border-[#E2E8F0]">Path</th>
                <th className="text-right px-4 py-2 font-medium text-[#64748B] border-b border-[#E2E8F0]">Status</th>
                <th className="text-right px-4 py-2 font-medium text-[#64748B] border-b border-[#E2E8F0]">Durasi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1F5F9]">
              {snap.recentRequests.map((req) => (
                <tr key={req.id} className="hover:bg-[#F8FAFC]">
                  <td className="px-4 py-2 font-mono tabular-nums text-[#64748B]">
                    {new Date(req.timestamp).toTimeString().slice(0, 8)}
                  </td>
                  <td className="px-4 py-2 font-mono font-medium text-[#0369A1]">{req.method}</td>
                  <td className="px-4 py-2 font-mono text-[#0F172A]">{req.path}</td>
                  <td
                    className={`px-4 py-2 text-right font-mono tabular-nums font-medium ${
                      req.status >= 400 ? 'text-[#DC2626]' : 'text-[#16A34A]'
                    }`}
                  >
                    {req.status}
                  </td>
                  <td className="px-4 py-2 text-right font-mono tabular-nums text-[#475569]">
                    {req.durationMs} ms
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
