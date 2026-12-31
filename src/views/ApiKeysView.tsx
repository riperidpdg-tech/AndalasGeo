import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Ban,
  Check,
  Copy,
  KeyRound,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import { ApiKeyRecord, CreatedApiKeyResponse } from '../shared/types';

interface ApiKeysViewProps {
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

function formatDateTime(iso: string | null): string {
  if (!iso) return 'Belum digunakan';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const ApiKeysView: React.FC<ApiKeysViewProps> = ({ onNotify }) => {
  const [keys, setKeys] = useState<ApiKeyRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'revoked'>('all');

  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newRateLimit, setNewRateLimit] = useState(60);
  const [newExpiresDays, setNewExpiresDays] = useState<string>('never');
  const [creating, setCreating] = useState(false);

  const [createdSecret, setCreatedSecret] = useState<CreatedApiKeyResponse | null>(null);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [copiedCurl, setCopiedCurl] = useState(false);

  const [confirmAction, setConfirmAction] = useState<{
    id: string;
    type: 'revoke' | 'delete';
  } | null>(null);

  const loadKeys = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.listApiKeys();
      setKeys(res.keys);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal memuat daftar API key', 'error');
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadKeys();
  }, [loadKeys]);

  const filteredKeys = useMemo(() => {
    const q = search.trim().toLowerCase();
    return keys.filter((k) => {
      if (statusFilter !== 'all' && k.status !== statusFilter) return false;
      if (q && !k.name.toLowerCase().includes(q) && !k.keyPrefix.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [keys, search, statusFilter]);

  const stats = useMemo(() => {
    const active = keys.filter((k) => k.status === 'active').length;
    const revoked = keys.filter((k) => k.status === 'revoked').length;
    const totalRequests = keys.reduce((acc, k) => acc + k.requestCount, 0);
    return { active, revoked, totalRequests };
  }, [keys]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newName.trim().length < 2) {
      onNotify('Nama aplikasi minimal 2 karakter', 'error');
      return;
    }
    setCreating(true);
    try {
      const expiresInDays = newExpiresDays === 'never' ? null : Number(newExpiresDays);
      const created = await api.createApiKey({
        name: newName.trim(),
        rateLimitPerMinute: Math.max(5, Math.min(6000, Number(newRateLimit) || 60)),
        expiresInDays,
      });
      setCreatedSecret(created);
      setCopiedSecret(false);
      setNewName('');
      setNewRateLimit(60);
      setNewExpiresDays('never');
      setCreateOpen(false);
      await loadKeys();
      onNotify(`API key "${created.key.name}" berhasil dibuat`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal membuat API key', 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleRevokeOrRestore = async (record: ApiKeyRecord, status: 'active' | 'revoked') => {
    try {
      await api.updateApiKey(record.id, { status });
      setConfirmAction(null);
      await loadKeys();
      onNotify(status === 'revoked' ? `API key "${record.name}" dicabut` : `API key "${record.name}" diaktifkan kembali`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal memperbarui API key', 'error');
    }
  };

  const handleDelete = async (record: ApiKeyRecord) => {
    try {
      await api.deleteApiKey(record.id);
      setConfirmAction(null);
      await loadKeys();
      onNotify(`API key "${record.name}" dihapus permanen`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal menghapus API key', 'error');
    }
  };

  const sampleOrigin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';
  const curlExample = `curl -X POST "${sampleOrigin}/api/v1/route" \\
  -H "Content-Type: application/json" \\
  -H "X-API-Key: ${createdSecret?.secret || 'agk_live_GANTI_DENGAN_KEY_ANDA'}" \\
  -d '{"waypoints":[{"lng":106.8832,"lat":-6.1045},{"lng":106.8091,"lat":-6.2255}],"profile":"car"}'`;

  const copyText = async (value: string, setFlag: (v: boolean) => void) => {
    try {
      await navigator.clipboard.writeText(value);
      setFlag(true);
      setTimeout(() => setFlag(false), 1800);
    } catch {
      onNotify('Gagal menyalin ke clipboard', 'error');
    }
  };

  return (
    <div className="p-4 lg:p-6 max-w-[1440px] mx-auto space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-[#0F172A]">Manajemen API Key</h2>
          <p className="text-xs text-[#64748B] mt-0.5">
            Kelola akses klien eksternal dengan pembatasan laju per menit (header <span className="font-mono">X-API-Key</span>).
          </p>
        </div>
        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#0F766E] text-white rounded-lg hover:bg-[#115E59] whitespace-nowrap cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          Buat API Key
        </button>
      </div>

      {/* Summary KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-[#E2E8F0] rounded-lg p-4">
          <div className="text-xs text-[#64748B]">Key Aktif</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-[#0F172A] mt-1">
            {stats.active}
          </div>
        </div>
        <div className="bg-white border border-[#E2E8F0] rounded-lg p-4">
          <div className="text-xs text-[#64748B]">Key Dicabut</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-[#0F172A] mt-1">
            {stats.revoked}
          </div>
        </div>
        <div className="bg-white border border-[#E2E8F0] rounded-lg p-4">
          <div className="text-xs text-[#64748B]">Total Request Eksternal</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-[#0F766E] mt-1">
            {stats.totalRequests.toLocaleString('id-ID')}
          </div>
        </div>
      </div>

      {/* Filter & Keys Table */}
      <div className="bg-white border border-[#E2E8F0] rounded-lg overflow-hidden">
        <div className="p-4 border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama aplikasi atau awalan key..."
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-[#E2E8F0] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F766E]/25"
            />
          </div>
          <div className="flex items-center gap-1 p-1 bg-[#F1F5F9] rounded-lg">
            {[
              { id: 'all', label: 'Semua' },
              { id: 'active', label: 'Aktif' },
              { id: 'revoked', label: 'Dicabut' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id as 'all' | 'active' | 'revoked')}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  statusFilter === tab.id ? 'bg-white text-[#0F172A] shadow-xs' : 'text-[#64748B]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[11px] font-semibold text-[#475569]">
                <th className="py-2.5 px-4">Nama Aplikasi</th>
                <th className="py-2.5 px-4">Awalan Key</th>
                <th className="py-2.5 px-4 text-right">Batas / Menit</th>
                <th className="py-2.5 px-4 text-right">Pemakaian</th>
                <th className="py-2.5 px-4">Status</th>
                <th className="py-2.5 px-4">Terakhir Digunakan</th>
                <th className="py-2.5 px-4">Kedaluwarsa</th>
                <th className="py-2.5 px-4 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1F5F9] text-xs">
              {loading ? (
                Array.from({ length: 3 }).map((_, idx) => (
                  <tr key={idx}>
                    <td colSpan={8} className="py-3.5 px-4">
                      <div className="h-4 bg-[#F1F5F9] rounded animate-pulse w-full" />
                    </td>
                  </tr>
                ))
              ) : filteredKeys.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 px-4 text-center">
                    <KeyRound className="w-6 h-6 text-[#94A3B8] mx-auto mb-2" />
                    <div className="text-sm font-medium text-[#0F172A]">
                      {keys.length === 0 ? 'Belum ada API key' : 'Tidak ada API key yang cocok'}
                    </div>
                    <p className="text-xs text-[#64748B] mt-1">
                      {keys.length === 0
                        ? 'Buat API key pertama agar aplikasi eksternal dapat mengakses layanan routing dan POI.'
                        : 'Coba ubah kata kunci pencarian atau filter status.'}
                    </p>
                  </td>
                </tr>
              ) : (
                filteredKeys.map((item) => {
                  const isConfirmRevoke =
                    confirmAction?.id === item.id && confirmAction.type === 'revoke';
                  const isConfirmDelete =
                    confirmAction?.id === item.id && confirmAction.type === 'delete';
                  return (
                    <tr key={item.id} className="hover:bg-[#F8FAFC] transition-colors">
                      <td className="py-3 px-4 font-medium text-[#0F172A]">{item.name}</td>
                      <td className="py-3 px-4 font-mono text-[#475569]">{item.keyPrefix}</td>
                      <td className="py-3 px-4 font-mono tabular-nums text-right text-[#0F172A]">
                        {item.rateLimitPerMinute.toLocaleString('id-ID')} req
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-right text-[#0F172A]">
                        {item.requestCount.toLocaleString('id-ID')}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`text-xs font-medium ${
                            item.status === 'active' ? 'text-[#16A34A]' : 'text-[#DC2626]'
                          }`}
                        >
                          {item.status === 'active' ? 'Aktif' : 'Dicabut'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-[#64748B] whitespace-nowrap">
                        {formatDateTime(item.lastUsedAt)}
                      </td>
                      <td className="py-3 px-4 text-[#64748B] whitespace-nowrap">
                        {item.expiresAt ? formatDateTime(item.expiresAt) : 'Tanpa batas'}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {isConfirmRevoke ? (
                          <div className="inline-flex items-center gap-2">
                            <span className="text-[11px] text-[#DC2626]">Cabut?</span>
                            <button
                              type="button"
                              onClick={() => void handleRevokeOrRestore(item, 'revoked')}
                              className="text-[11px] font-semibold text-[#DC2626] hover:underline"
                            >
                              Ya
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmAction(null)}
                              className="text-[11px] text-[#64748B] hover:text-[#0F172A]"
                            >
                              Batal
                            </button>
                          </div>
                        ) : isConfirmDelete ? (
                          <div className="inline-flex items-center gap-2">
                            <span className="text-[11px] text-[#DC2626]">Hapus?</span>
                            <button
                              type="button"
                              onClick={() => void handleDelete(item)}
                              className="text-[11px] font-semibold text-[#DC2626] hover:underline"
                            >
                              Ya
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmAction(null)}
                              className="text-[11px] text-[#64748B] hover:text-[#0F172A]"
                            >
                              Batal
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1">
                            {item.status === 'active' ? (
                              <button
                                type="button"
                                onClick={() => setConfirmAction({ id: item.id, type: 'revoke' })}
                                className="p-1.5 text-[#64748B] hover:text-[#D97706] rounded hover:bg-[#FEF3C7]/40"
                                title="Cabut API key"
                              >
                                <Ban className="w-3.5 h-3.5" />
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => void handleRevokeOrRestore(item, 'active')}
                                className="p-1.5 text-[#64748B] hover:text-[#16A34A] rounded hover:bg-[#DCFCE7]/50"
                                title="Aktifkan kembali"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setConfirmAction({ id: item.id, type: 'delete' })}
                              className="p-1.5 text-[#64748B] hover:text-[#DC2626] rounded hover:bg-[#FEF2F2]"
                              title="Hapus permanen"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Quick Usage Snippet */}
      <div className="bg-white border border-[#E2E8F0] rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-[#E2E8F0] flex items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-semibold text-[#0F172A]">Contoh Integrasi REST (cURL)</h3>
            <p className="text-[11px] text-[#64748B] mt-0.5">
              Respons menyertakan header <span className="font-mono">X-RateLimit-Limit</span>,{' '}
              <span className="font-mono">X-RateLimit-Remaining</span>, dan{' '}
              <span className="font-mono">X-RateLimit-Reset</span>.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void copyText(curlExample, setCopiedCurl)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#0F766E] bg-[#F0FDFA] rounded-md hover:bg-[#CCFBF1] whitespace-nowrap"
          >
            {copiedCurl ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            {copiedCurl ? 'Disalin' : 'Salin cURL'}
          </button>
        </div>
        <pre className="p-4 bg-[#0F172A] text-[#E2E8F0] text-xs font-mono overflow-x-auto leading-relaxed">
          {curlExample}
        </pre>
      </div>

      {/* Create Key Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 bg-[#0F172A]/40 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E2E8F0] rounded-xl shadow-xl w-full max-w-md p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#0F172A]">Buat API Key Baru</h3>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="text-[#64748B] hover:text-[#0F172A]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreate} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-[#475569] mb-1">
                  Nama Aplikasi / Klien
                </label>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Mis. Aplikasi Kurir Android"
                  className="w-full px-3 py-2 text-sm bg-white border border-[#E2E8F0] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F766E]/25"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#475569] mb-1">
                    Rate Limit (req/menit)
                  </label>
                  <input
                    type="number"
                    min={5}
                    max={6000}
                    required
                    value={newRateLimit}
                    onChange={(e) => setNewRateLimit(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-[#E2E8F0] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#475569] mb-1">
                    Masa Berlaku
                  </label>
                  <select
                    value={newExpiresDays}
                    onChange={(e) => setNewExpiresDays(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-[#E2E8F0] rounded-lg"
                  >
                    <option value="never">Tanpa batas</option>
                    <option value="30">30 hari</option>
                    <option value="90">90 hari</option>
                    <option value="365">1 tahun</option>
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#F1F5F9]">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="px-3 py-1.5 text-xs font-medium text-[#475569] hover:text-[#0F172A]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="px-4 py-1.5 text-xs font-medium bg-[#0F766E] text-white rounded-lg hover:bg-[#115E59] disabled:opacity-60"
                >
                  {creating ? 'Membuat...' : 'Generate Key'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* One-time Secret Reveal Modal */}
      {createdSecret && (
        <div className="fixed inset-0 z-50 bg-[#0F172A]/50 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E2E8F0] rounded-xl shadow-xl w-full max-w-lg p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#0F172A]">
                Simpan API Key — {createdSecret.key.name}
              </h3>
              <button
                type="button"
                onClick={() => setCreatedSecret(null)}
                className="text-[#64748B] hover:text-[#0F172A]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[#B45309] bg-[#FFFBEB] border border-[#FDE68A] rounded-lg px-3 py-2 leading-snug">
              Nilai rahasia penuh di bawah ini <strong>hanya ditampilkan satu kali</strong> dan disimpan
              di server sebagai hash SHA-256. Segera salin ke tempat yang aman.
            </p>
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={createdSecret.secret}
                className="flex-1 px-3 py-2 text-xs font-mono bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg text-[#0F172A]"
              />
              <button
                type="button"
                onClick={() => void copyText(createdSecret.secret, setCopiedSecret)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#0F766E] text-white rounded-lg hover:bg-[#115E59] whitespace-nowrap"
              >
                {copiedSecret ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedSecret ? 'Disalin' : 'Salin'}
              </button>
            </div>
            <div className="flex items-center justify-end pt-2 border-t border-[#F1F5F9]">
              <button
                type="button"
                onClick={() => setCreatedSecret(null)}
                className="px-4 py-1.5 text-xs font-medium bg-[#0F172A] text-white rounded-lg hover:bg-[#1E293B]"
              >
                Saya Sudah Menyimpannya
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
