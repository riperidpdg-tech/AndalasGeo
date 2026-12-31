import React, { useState } from 'react';
import { Eye, EyeOff, Loader2, ShieldCheck } from 'lucide-react';
import { api } from '../lib/api';
import { AuthSessionResponse, AuthStatus } from '../shared/types';

interface LoginViewProps {
  authStatus: AuthStatus;
  initialError?: string | null;
  onAuthenticated: (session: AuthSessionResponse) => void;
}

export const LoginView: React.FC<LoginViewProps> = ({
  authStatus,
  initialError,
  onAuthenticated,
}) => {
  const isSetup = authStatus.setupRequired;
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(initialError || null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setError('Email dan password wajib diisi.');
      return;
    }

    if (isSetup) {
      if (password.length < 8) {
        setError('Password admin minimal 8 karakter.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Konfirmasi password tidak cocok.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const session = isSetup
        ? await api.setupAdmin({ email: trimmedEmail, password })
        : await api.login({ email: trimmedEmail, password });
      onAuthenticated(session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memproses autentikasi.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A] grid grid-cols-1 lg:grid-cols-12">
      {/* Left: Clean Login / Initial Setup Form */}
      <div className="lg:col-span-5 flex flex-col justify-between bg-white lg:border-r border-[#E2E8F0] px-6 py-8 sm:px-12 sm:py-10">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#0F766E] text-white text-sm font-bold tracking-tight">
              AG
            </span>
            <span className="text-base font-bold tracking-tight text-[#0F172A]">AndalasGeo</span>
          </div>
          <span className="text-xs font-mono text-[#64748B]">v1.0 · TLS Ready</span>
        </div>

        <div className="w-full max-w-sm mx-auto my-12">
          <div className="mb-7">
            <h1 className="text-2xl font-semibold tracking-tight text-[#0F172A]">
              {isSetup ? 'Setup Admin Pertama Kali' : 'Masuk ke AndalasGeo'}
            </h1>
            <p className="text-sm text-[#475569] mt-2 leading-relaxed">
              {isSetup
                ? 'Belum ada akun administrator pada server ini. Buat email dan password admin untuk mengunci akses workspace.'
                : 'Masukkan kredensial administrator Anda untuk mengelola peta, routing, API key, dan dataset produksi.'}
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="mb-5 px-3.5 py-2.5 rounded-lg border border-[#FECACA] bg-[#FEF2F2] text-xs text-[#B91C1C] leading-snug"
            >
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="auth-email" className="block text-xs font-medium text-[#334155] mb-1.5">
                Email Administrator
              </label>
              <input
                id="auth-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@perusahaan.id"
                className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#E2E8F0] rounded-lg text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/25 focus:border-[#0F766E] transition-colors"
              />
            </div>

            <div>
              <label htmlFor="auth-password" className="block text-xs font-medium text-[#334155] mb-1.5">
                Password
              </label>
              <div className="relative">
                <input
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={isSetup ? 'new-password' : 'current-password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={isSetup ? 'Minimal 8 karakter' : 'Masukkan password'}
                  className="w-full pl-3.5 pr-10 py-2.5 text-sm bg-white border border-[#E2E8F0] rounded-lg text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/25 focus:border-[#0F766E] transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#64748B] hover:text-[#0F172A]"
                  aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {isSetup && (
              <div>
                <label htmlFor="auth-confirm" className="block text-xs font-medium text-[#334155] mb-1.5">
                  Konfirmasi Password
                </label>
                <input
                  id="auth-confirm"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Ulangi password admin"
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#E2E8F0] rounded-lg text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/25 focus:border-[#0F766E] transition-colors"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full mt-2 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium bg-[#0F766E] text-white rounded-lg hover:bg-[#115E59] disabled:opacity-60 transition-colors cursor-pointer"
            >
              {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
              {isSetup ? 'Buat Akun Admin & Masuk' : 'Masuk'}
            </button>
          </form>

          {isSetup && (
            <div className="mt-5 flex items-start gap-2 text-xs text-[#64748B] leading-relaxed">
              <ShieldCheck className="w-4 h-4 text-[#0F766E] shrink-0 mt-0.5" />
              <span>
                Formulir setup ini hanya tersedia satu kali sebelum terkunci otomatis. Di produksi Anda
                juga dapat menetapkan <span className="font-mono text-[#334155]">ADMIN_EMAIL</span> dan{' '}
                <span className="font-mono text-[#334155]">ADMIN_PASSWORD</span> pada environment server.
              </span>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between text-xs text-[#64748B]">
          <span>Sesi memori {authStatus.sessionTtlHours} jam</span>
          <span className="font-mono tabular-nums">Upload maks {authStatus.maxUploadMb} MB</span>
        </div>
      </div>

      {/* Right: Lightweight Indonesian Cartographic Panel (zero external network requests) */}
      <div className="hidden lg:flex lg:col-span-7 relative bg-[#F1F5F9] overflow-hidden flex-col justify-between p-10">
        {/* Subtle graticule grid background */}
        <svg
          className="absolute inset-0 w-full h-full pointer-events-none"
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 900 720"
          preserveAspectRatio="xMidYMid slice"
          aria-hidden="true"
        >
          <defs>
            <pattern id="geo-grid" width="60" height="60" patternUnits="userSpaceOnUse">
              <path d="M 60 0 L 0 0 0 60" fill="none" stroke="#CBD5E1" strokeWidth="0.6" strokeOpacity="0.55" />
            </pattern>
            <pattern id="geo-subgrid" width="15" height="15" patternUnits="userSpaceOnUse">
              <path d="M 15 0 L 0 0 0 15" fill="none" stroke="#E2E8F0" strokeWidth="0.5" strokeOpacity="0.7" />
            </pattern>
          </defs>

          <rect width="900" height="720" fill="#F1F5F9" />
          <rect width="900" height="720" fill="url(#geo-subgrid)" />
          <rect width="900" height="720" fill="url(#geo-grid)" />

          {/* Soft topographic elevation contours */}
          <path
            d="M-30,520 C140,460 220,560 390,500 C560,440 690,480 930,410"
            fill="none"
            stroke="#CBD5E1"
            strokeWidth="1.2"
          />
          <path
            d="M-30,220 C170,180 280,260 470,210 C640,160 760,220 930,180"
            fill="none"
            stroke="#CBD5E1"
            strokeWidth="1.2"
          />

          {/* Stylized Indonesian Archipelago landmasses */}
          <g fill="#FFFFFF" stroke="#94A3B8" strokeWidth="1.2" strokeLinejoin="round">
            {/* Sumatra */}
            <path d="M90,200 L125,222 L168,282 L212,340 L254,394 L276,435 L258,452 L226,422 L182,364 L132,292 L82,226 Z" />
            {/* Java */}
            <path d="M276,468 L328,462 L396,472 L456,478 L496,488 L492,504 L438,500 L376,496 L312,488 L272,482 Z" />
            {/* Bali & Nusa Tenggara */}
            <path d="M510,492 L536,490 L542,504 L512,506 Z" />
            <path d="M552,494 L594,492 L598,506 L556,508 Z" />
            <path d="M610,498 L662,494 L668,510 L614,512 Z" />
            {/* Kalimantan */}
            <path d="M352,248 L412,232 L468,248 L492,296 L476,348 L438,376 L378,372 L344,340 L338,290 Z" />
            {/* Sulawesi */}
            <path d="M528,274 L586,258 L608,272 L568,292 L596,332 L578,348 L552,324 L548,376 L530,382 L522,342 L536,312 L520,290 Z" />
            {/* Maluku islands */}
            <path d="M642,276 L662,270 L666,298 L646,306 Z" />
            <path d="M648,346 L686,340 L692,356 L652,362 Z" />
            {/* Papua */}
            <path d="M708,322 L756,306 L798,324 L848,332 L872,356 L868,408 L818,412 L772,388 L732,368 L704,348 Z" />
          </g>

          {/* Corridor logistics route arcs */}
          <g fill="none" strokeLinecap="round">
            <path
              d="M286,472 Q350,418 418,478"
              stroke="#0F766E"
              strokeWidth="2.4"
              strokeDasharray="6 4"
            />
            <path
              d="M286,472 Q324,380 398,358"
              stroke="#0369A1"
              strokeWidth="2"
              strokeOpacity="0.85"
            />
            <path
              d="M286,472 Q216,412 162,298"
              stroke="#0369A1"
              strokeWidth="1.8"
              strokeOpacity="0.7"
              strokeDasharray="4 4"
            />
            <path
              d="M418,478 Q490,414 548,366"
              stroke="#0F766E"
              strokeWidth="2"
              strokeOpacity="0.85"
            />
            <path
              d="M548,366 Q632,358 744,344"
              stroke="#0F766E"
              strokeWidth="1.8"
              strokeOpacity="0.65"
              strokeDasharray="5 5"
            />
          </g>

          {/* Primary hub markers */}
          <g>
            {[
              { x: 162, y: 298, label: 'Medan' },
              { x: 256, y: 422, label: 'Palembang' },
              { x: 286, y: 472, label: 'Jakarta' },
              { x: 418, y: 478, label: 'Surabaya' },
              { x: 398, y: 358, label: 'Balikpapan' },
              { x: 548, y: 366, label: 'Makassar' },
              { x: 744, y: 344, label: 'Jayapura' },
            ].map((hub) => (
              <g key={hub.label} transform={`translate(${hub.x}, ${hub.y})`}>
                <circle r="8" fill="#0F766E" fillOpacity="0.14" />
                <circle r="4" fill={hub.label === 'Jakarta' ? '#0F766E' : '#0369A1'} stroke="#FFFFFF" strokeWidth="1.5" />
                <text
                  x="10"
                  y="4"
                  fontSize="11"
                  fontFamily="JetBrains Mono, ui-monospace, monospace"
                  fontWeight="500"
                  fill="#334155"
                >
                  {hub.label}
                </text>
              </g>
            ))}
          </g>

          {/* Latitude / Longitude tick annotations */}
          <g fontSize="10" fontFamily="JetBrains Mono, ui-monospace, monospace" fill="#64748B">
            <text x="16" y="184">0° EQ</text>
            <text x="16" y="476">6° S</text>
            <text x="270" y="704">106.8° E</text>
            <text x="530" y="704">119.4° E</text>
            <text x="730" y="704">140.7° E</text>
          </g>
        </svg>

        <div className="relative z-10 flex items-center justify-between">
          <div className="text-xs font-mono text-[#475569]">
            95° E – 141° E · 6° N – 11° S
          </div>
          <div className="text-xs font-mono text-[#475569]">
            WGS84 · EPSG:4326
          </div>
        </div>

        <div className="relative z-10 max-w-lg bg-white/92 backdrop-blur-sm border border-[#E2E8F0] rounded-xl p-6 space-y-3">
          <h2 className="text-lg font-semibold tracking-tight text-[#0F172A]">
            Platform Geospasial & Routing Terkendali
          </h2>
          <p className="text-sm text-[#475569] leading-relaxed">
            Satu workspace untuk kalkulasi rute jalan, optimasi armada, manajemen API key klien
            eksternal dengan pembatasan laju, serta unggah arsip basemap PMTiles dan OSM PBF hingga{' '}
            {authStatus.maxUploadMb} MB.
          </p>
          <div className="grid grid-cols-3 gap-4 pt-3 border-t border-[#E2E8F0]">
            <div>
              <div className="text-[11px] text-[#64748B]">Autentikasi</div>
              <div className="text-xs font-semibold font-mono text-[#0F172A] mt-0.5">scrypt + Bearer</div>
            </div>
            <div>
              <div className="text-[11px] text-[#64748B]">Klien Eksternal</div>
              <div className="text-xs font-semibold font-mono text-[#0F172A] mt-0.5">X-API-Key Limit</div>
            </div>
            <div>
              <div className="text-[11px] text-[#64748B]">Batas Upload</div>
              <div className="text-xs font-semibold font-mono tabular-nums text-[#0F172A] mt-0.5">
                {authStatus.maxUploadMb} MB Stream
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
