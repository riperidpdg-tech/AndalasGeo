# AndalasGeo — Platform Routing, Logistik & Geospasial Jabodetabek

AndalasGeo adalah platform mesin **routing**, **matrix jarak/waktu**, **optimasi rute multi-armada (VRP/TSP)**, **geocoding**, dan **address autocomplete** berbasis web menggunakan **MapLibre GL JS** dengan dukungan dataset `indonesia.osm.pbf` dan basemap `indonesia.pmtiles`.

Aplikasi ini dirancang dalam **mode ganda**:
1. **Demo Langsung (Preview Lokal)**: Langsung berjalan tanpa dependensi eksternal dengan graf jalan arteri & tol Jabodetabek (53 simpul, 96 ruas jalan, 48+ POI logistik), cache TTL kompatibel Redis, event bus internal, Swagger/OpenAPI 3.1 interaktif, serta monitoring real-time CPU/memory/latency berbasis Prometheus.
2. **Paket Produksi Docker & Kubernetes**: Lengkap dengan `Dockerfile`, `docker-compose.yml` (PostGIS, Redis, NATS event broker, Prometheus, Grafana), manifest Kubernetes (`k8s/andalasgeo.yaml`), skema SQL PostGIS, skrip konversi PMTiles, SDK multiplatform, automated testing (coverage ≥ 80%), dan GitHub Actions CI/CD.

---

## Fitur Utama

- **Mesin Routing A\***: Mendukung multi-waypoint, profil kendaraan (`car`, `motorcycle`, `truck`), opsi hindari tol, estimasi biaya bahan bakar + tol, dan instruksi belokan dalam bahasa Indonesia.
- **Matrix & Optimasi Armada (VRP/TSP)**: Perhitungan matriks jarak/durasi N×M serta solver **Angular Sweep + Nearest-Neighbor + 2-opt** untuk membagi rute banyak armada lengkap dengan metrik penghematan.
- **Geocode, Autocomplete & POI Search**: Pencarian alamat cepat, reverse geocode langsung dari klik peta, serta filter kategori, kota, dan radius (paritas query `ST_DWithin` PostGIS).
- **Manajemen Layer & Ekspor/Import GeoJSON**: Unggah file `.geojson` atau tempel payload `FeatureCollection`, toggle visibilitas di peta, hapus layer, dan ekspor rute/hasil optimasi/layer ke `.geojson`.
- **Dashboard Analitik & Monitoring Real-Time**: Grafik penggunaan endpoint, distribusi POI per kota, pemakaian CPU/memory RSS, request latency (p50/p95/p99), rasio cache hit, status layanan, dan stream event bus.
- **Swagger / OpenAPI 3.1 & SDK Multiplatform**: Explorer interaktif langsung di aplikasi (`/api/v1/openapi.json`) beserta contoh SDK di `sdk/` (TypeScript, Python, Dart/Flutter, Kotlin).

---

## Panduan Instalasi Lokal

### Prasyarat
- Node.js 22+
- npm 10+

### Langkah Menjalankan

```bash
npm install
cp .env.example .env
npm run dev
```

Buka `http://localhost:3000`. Endpoint tambahan:
- Spesifikasi OpenAPI 3.1: `http://localhost:3000/api/v1/openapi.json`
- Metrik Prometheus: `http://localhost:3000/metrics`
- Health check: `http://localhost:3000/health`

### Pengujian Unit & Integration Test (Coverage ≥ 80%)

```bash
npm run test
npm run test:coverage
npm run lint
npm run build
```

---

## Deployment Produksi (Docker Compose)

1. *(Opsional)* Siapkan dataset `indonesia.osm.pbf` dan konversi ke `indonesia.pmtiles`:
   ```bash
   chmod +x scripts/build-pmtiles.sh
   ./scripts/build-pmtiles.sh ./data
   ```
2. Jalankan seluruh stack microservice (API, PostGIS, Redis, NATS, Prometheus, Grafana):
   ```bash
   docker compose up -d --build
   ```
3. Akses layanan:
   - Aplikasi & API Gateway: `http://localhost:3000`
   - Prometheus UI: `http://localhost:9090`
   - Grafana Dashboard: `http://localhost:3001`

---

## Orkestrasi Kubernetes

Manifest lengkap tersedia di `k8s/andalasgeo.yaml` mencakup `Namespace`, `ConfigMap`, `Deployment` (dengan probe `/health` dan anotasi scrape Prometheus), `Service`, `HorizontalPodAutoscaler` (2–10 replika), dan `Ingress`.

```bash
kubectl apply -f k8s/andalasgeo.yaml
```

> Pastikan secret `andalasgeo-secrets` berisi `DATABASE_URL` sudah dibuat di namespace `andalasgeo` sebelum deployment.

---

## Daftar Endpoint API Utama

| Method | Endpoint | Deskripsi |
| --- | --- | --- |
| `POST` | `/api/v1/route` | Hitung rute tercepat antar waypoint |
| `POST` | `/api/v1/matrix` | Hitung matriks jarak & durasi N×M |
| `POST` | `/api/v1/optimize` | Optimasi urutan kunjungan multi-armada |
| `GET` | `/api/v1/autocomplete?q=` | Saran alamat & POI Jabodetabek |
| `GET` | `/api/v1/geocode?q=` | Forward geocoding ke koordinat WGS84 |
| `GET` | `/api/v1/reverse?lng=&lat=` | Reverse geocoding ke alamat terdekat |
| `GET` | `/api/v1/pois` | Filter POI berdasarkan kategori, kota, radius |
| `GET` | `/api/v1/layers` | Daftar custom GeoJSON layer |
| `POST` | `/api/v1/layers/import` | Impor GeoJSON FeatureCollection |
| `GET` | `/api/v1/layers/:id/export` | Unduh layer sebagai file `.geojson` |
| `GET` | `/api/v1/analytics` | Ringkasan analitik operasional |
| `GET` | `/api/v1/metrics/snapshot` | Metrik real-time CPU, memory, latency |
| `GET` | `/metrics` | Exposition format Prometheus |
| `POST` | `/api/v1/auth/login` | Login admin lokal email & password |
| `GET/POST` | `/api/v1/keys` | Kelola API key eksternal (`X-API-Key` + rate limit) |
| `GET/POST` | `/api/v1/uploads` | Upload streaming hingga 500 MB (`.geojson`, `.pmtiles`, `.osm.pbf`) |

---

## Autentikasi, API Key & Upload 500 MB

1. **Login & Setup Awal**: Isi `ADMIN_EMAIL` dan `ADMIN_PASSWORD` di `.env` produksi. Jika dikosongkan, halaman login otomatis menampilkan formulir **Setup Admin Pertama Kali** yang langsung terkunci setelah akun dibuat.
2. **Akses Klien Eksternal**: Buat API key di menu **API Keys**, lalu kirim header `X-API-Key: agk_live_...` (atau `Authorization: Bearer agk_live_...`). Setiap key memiliki *rate limit* per menit dengan header `X-RateLimit-Limit`, `X-RateLimit-Remaining`, dan `X-RateLimit-Reset`.
3. **Batas Upload 500 MB**: Server menerima streaming multipart hingga `MAX_UPLOAD_MB=500`. Di belakang reverse proxy Nginx, pastikan menambahkan konfigurasi:
   ```nginx
   client_max_body_size 512M;
   proxy_request_buffering off;
   ```

---

## SDK Multiplatform

- TypeScript / JavaScript: `sdk/typescript/index.ts`
- Python: `sdk/python/andalasgeo.py`
- Dart / Flutter: `sdk/dart/andalasgeo_sdk.dart`
- Kotlin / Android: `sdk/kotlin/AndalasGeoClient.kt`

---

## CI/CD (GitHub Actions)

Alur kerja otomatis berada di `.github/workflows/ci.yml`:
1. Type check TypeScript (`npm run lint`)
2. Unit & integration test dengan ambang coverage ≥ 80% (`npm run test:coverage`)
3. Build produksi Vite (`npm run build`)
4. Build & push image Docker ke GHCR pada push ke branch `main`
