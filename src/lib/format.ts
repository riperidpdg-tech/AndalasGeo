export function formatDistanceKm(meters: number): string {
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

export function formatDuration(seconds: number): string {
  const mins = Math.max(1, Math.round(seconds / 60));
  if (mins < 60) return `${mins} mnt`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m === 0 ? `${h} jam` : `${h} jam ${m} mnt`;
}

export function formatIdr(amount: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(amount);
}

export function formatUptime(seconds: number): string {
  if (seconds < 60) return `${seconds} dtk`;
  const mins = Math.floor(seconds / 60);
  if (mins < 60) return `${mins} mnt ${seconds % 60} dtk`;
  const hrs = Math.floor(mins / 60);
  return `${hrs} jam ${mins % 60} mnt`;
}

export function downloadJsonFile(filename: string, data: unknown): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/geo+json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export const CATEGORY_LABELS: Record<string, string> = {
  gudang: 'Gudang & DC',
  pelabuhan: 'Pelabuhan',
  bandara: 'Bandara',
  ritel: 'Ritel & Mall',
  spbu: 'SPBU',
  rumah_sakit: 'Rumah Sakit',
  stasiun: 'Stasiun / Terminal',
  kantor: 'Kawasan Kantor',
};

export const PROFILE_LABELS: Record<string, string> = {
  car: 'Mobil',
  motorcycle: 'Motor',
  truck: 'Truk Logistik',
};
