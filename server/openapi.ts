export const OPENAPI_SPEC = {
  openapi: '3.1.0',
  info: {
    title: 'AndalasGeo API',
    version: '1.0.0',
    description:
      'REST API untuk mesin routing, matrix jarak/durasi, optimasi rute multi-armada (VRP/TSP), forward/reverse geocoding, address autocomplete, POI search PostGIS, manajemen custom GeoJSON layer, dan monitoring Prometheus pada jaringan Jabodetabek/Indonesia.',
    contact: {
      name: 'Tim Platform AndalasGeo',
    },
  },
  servers: [
    { url: '/api/v1', description: 'Server Aktif (Mode Demo / Produksi)' },
  ],
  components: {
    securitySchemes: {
      BearerAuth: {
        type: 'http',
        scheme: 'bearer',
        description: 'Token sesi login admin dashboard (ags_...)',
      },
      ApiKeyAuth: {
        type: 'apiKey',
        in: 'header',
        name: 'X-API-Key',
        description: 'API key klien eksternal (agk_live_...) dengan rate limit per menit',
      },
    },
  },
  security: [{ BearerAuth: [] }, { ApiKeyAuth: [] }],
  tags: [
    { name: 'Autentikasi', description: 'Setup awal, login, sesi admin, dan logout' },
    { name: 'API Keys', description: 'Manajemen API key klien eksternal dan rate limit' },
    { name: 'Upload Dataset', description: 'Streaming upload file produksi hingga 500 MB (GeoJSON, PMTiles, OSM PBF)' },
    { name: 'Routing', description: 'Kalkulasi rute tercepat A* dengan profil kendaraan' },
    { name: 'Matrix & Optimasi', description: 'Matriks N×M jarak/waktu dan solver VRP 2-opt' },
    { name: 'Geocode & POI', description: 'Forward/reverse geocode, autocomplete, dan radius POI' },
    { name: 'Layer GeoJSON', description: 'Import, toggle, ekspor, dan hapus custom layer' },
    { name: 'Observability', description: 'Analitik, monitoring real-time, event bus, Prometheus' },
  ],
  paths: {
    '/auth/status': {
      get: {
        tags: ['Autentikasi'],
        summary: 'Status autentikasi dan kebutuhan setup admin awal',
        security: [],
        responses: { '200': { description: 'Status setup dan sesi aktif' } },
      },
    },
    '/auth/setup': {
      post: {
        tags: ['Autentikasi'],
        summary: 'Buat akun admin pertama kali (terkunci setelah digunakan)',
        security: [],
        responses: {
          '201': { description: 'Akun admin berhasil dibuat dan sesi aktif dikembalikan' },
          '409': { description: 'Akun admin sudah dikonfigurasi' },
        },
      },
    },
    '/auth/login': {
      post: {
        tags: ['Autentikasi'],
        summary: 'Login email dan password untuk memperoleh token sesi Bearer',
        security: [],
        responses: {
          '200': { description: 'Login berhasil' },
          '401': { description: 'Kredensial tidak valid' },
        },
      },
    },
    '/keys': {
      get: {
        tags: ['API Keys'],
        summary: 'Daftar seluruh API key eksternal (hanya admin sesi)',
        security: [{ BearerAuth: [] }],
        responses: { '200': { description: 'Array metadata API key tanpa secret penuh' } },
      },
      post: {
        tags: ['API Keys'],
        summary: 'Buat API key baru (secret penuh hanya dikembalikan satu kali)',
        security: [{ BearerAuth: [] }],
        responses: { '201': { description: 'API key berhasil dibuat' } },
      },
    },
    '/uploads': {
      get: {
        tags: ['Upload Dataset'],
        summary: 'Daftar file dataset produksi di server',
        security: [{ BearerAuth: [] }],
        responses: { '200': { description: 'Daftar dataset dan batas ukuran upload MB' } },
      },
      post: {
        tags: ['Upload Dataset'],
        summary: 'Streaming upload GeoJSON, PMTiles, atau OSM PBF hingga MAX_UPLOAD_MB (default 500 MB)',
        security: [{ BearerAuth: [] }],
        responses: {
          '201': { description: 'File berhasil divalidasi dan disimpan secara atomik' },
          '400': { description: 'Ekstensi atau header file tidak valid' },
          '413': { description: 'Ukuran file melebihi batas MAX_UPLOAD_MB' },
        },
      },
    },
    '/route': {
      post: {
        tags: ['Routing'],
        summary: 'Hitung rute tercepat antar waypoint',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              example: {
                waypoints: [
                  { lng: 106.8272, lat: -6.1754 },
                  { lng: 106.9535, lat: -6.1825 },
                ],
                profile: 'car',
                avoidTolls: false,
              },
            },
          },
        },
        responses: {
          '200': { description: 'Rute berhasil dihitung beserta geometri LineString dan instruksi belokan' },
          '400': { description: 'Payload koordinat atau profil tidak valid' },
        },
      },
    },
    '/matrix': {
      post: {
        tags: ['Matrix & Optimasi'],
        summary: 'Hitung matriks jarak (meter) dan durasi (detik) N×M',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              example: {
                labels: ['Tanjung Priok', 'Monas', 'SCBD', 'DC Cakung'],
                locations: [
                  { lng: 106.8832, lat: -6.1045 },
                  { lng: 106.8272, lat: -6.1754 },
                  { lng: 106.8091, lat: -6.2255 },
                  { lng: 106.9535, lat: -6.1825 },
                ],
                profile: 'truck',
              },
            },
          },
        },
        responses: { '200': { description: 'Matriks jarak dan durasi berhasil dihitung' } },
      },
    },
    '/optimize': {
      post: {
        tags: ['Matrix & Optimasi'],
        summary: 'Optimasi urutan pengiriman multi-armada (Angular Sweep + NN + 2-opt)',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              example: {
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
            },
          },
        },
        responses: { '200': { description: 'Rute optimal per armada dan persentase penghematan jarak' } },
      },
    },
    '/autocomplete': {
      get: {
        tags: ['Geocode & POI'],
        summary: 'Autocomplete alamat & POI Jabodetabek',
        parameters: [
          { name: 'q', in: 'query', required: true, schema: { type: 'string' }, example: 'sudirman' },
          { name: 'limit', in: 'query', required: false, schema: { type: 'integer' }, example: 6 },
        ],
        responses: { '200': { description: 'Daftar saran alamat terurut berdasarkan relevansi' } },
      },
    },
    '/geocode': {
      get: {
        tags: ['Geocode & POI'],
        summary: 'Forward geocode teks alamat menjadi koordinat WGS84',
        parameters: [
          { name: 'q', in: 'query', required: true, schema: { type: 'string' }, example: 'Tanjung Priok' },
        ],
        responses: {
          '200': { description: 'Koordinat dan metadata lokasi ditemukan' },
          '404': { description: 'Alamat tidak ditemukan' },
        },
      },
    },
    '/reverse': {
      get: {
        tags: ['Geocode & POI'],
        summary: 'Reverse geocode koordinat lat/lng menggunakan indeks indonesia.osm.pbf, PostGIS import, dan fallback demo',
        parameters: [
          { name: 'lng', in: 'query', required: true, schema: { type: 'number' }, example: 105.95022 },
          { name: 'lat', in: 'query', required: true, schema: { type: 'number' }, example: -6.31734 },
        ],
        responses: { '200': { description: 'Informasi alamat, sumber data (osm-pbf | postgis-import | seed | coord), dan jarak' } },
      },
    },
    '/index/status': {
      get: {
        tags: ['Geocode & POI'],
        summary: 'Status indeks indonesia.osm.pbf, koneksi PostGIS, dan skrip opsional osm2pgsql/imposm',
        security: [{ BearerAuth: [] }],
        responses: { '200': { description: 'Snapshot status indeks' } },
      },
    },
    '/index/osm-pbf/rebuild': {
      post: {
        tags: ['Geocode & POI'],
        summary: 'Bangun ulang indeks spasial ringan dari file indonesia.osm.pbf di latar belakang',
        security: [{ BearerAuth: [] }],
        responses: {
          '202': { description: 'Rebuild indeks dimulai' },
          '404': { description: 'File indonesia.osm.pbf tidak ditemukan' },
        },
      },
    },
    '/index/postgis-import': {
      post: {
        tags: ['Geocode & POI'],
        summary: 'Pemicu opsional skrip import penuh osm2pgsql/imposm (perlu ENABLE_OSM_POSTGIS_IMPORT=true)',
        security: [{ BearerAuth: [] }],
        responses: {
          '202': { description: 'Proses import dimulai' },
          '409': { description: 'Pemicu dinonaktifkan atau binary tidak tersedia' },
        },
      },
    },
    '/pois': {
      get: {
        tags: ['Geocode & POI'],
        summary: 'Pencarian POI gabungan dari indonesia.osm.pbf, PostGIS imported layers, dan seed',
        parameters: [
          { name: 'q', in: 'query', required: false, schema: { type: 'string' }, example: 'spbu' },
          { name: 'category', in: 'query', required: false, schema: { type: 'string' }, example: 'spbu' },
          { name: 'city', in: 'query', required: false, schema: { type: 'string' }, example: 'Pandeglang' },
          { name: 'lng', in: 'query', required: false, schema: { type: 'number' } },
          { name: 'lat', in: 'query', required: false, schema: { type: 'number' } },
          { name: 'radius', in: 'query', required: false, schema: { type: 'number' }, example: 10000 },
        ],
        responses: { '200': { description: 'Daftar POI lengkap dengan field source' } },
      },
    },
    '/layers': {
      get: {
        tags: ['Layer GeoJSON'],
        summary: 'Daftar seluruh custom GeoJSON layer',
        responses: { '200': { description: 'Array custom layer' } },
      },
    },
    '/layers/import': {
      post: {
        tags: ['Layer GeoJSON'],
        summary: 'Import custom layer dalam format GeoJSON FeatureCollection',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              example: {
                name: 'Titik Pelanggan Baru',
                description: 'Impor batch harian',
                color: '#0369A1',
                data: {
                  type: 'FeatureCollection',
                  features: [
                    {
                      type: 'Feature',
                      properties: { name: 'Toko A' },
                      geometry: { type: 'Point', coordinates: [106.845, -6.208] },
                    },
                  ],
                },
              },
            },
          },
        },
        responses: { '201': { description: 'Layer berhasil disimpan dan divalidasi' } },
      },
    },
    '/analytics': {
      get: {
        tags: ['Observability'],
        summary: 'Ringkasan analitik penggunaan routing, optimasi, dan distribusi POI',
        responses: { '200': { description: 'Snapshot analitik JSON' } },
      },
    },
    '/metrics/snapshot': {
      get: {
        tags: ['Observability'],
        summary: 'Snapshot metrik real-time CPU, memori, latensi, dan cache',
        responses: { '200': { description: 'Snapshot monitoring JSON' } },
      },
    },
    '/events': {
      get: {
        tags: ['Observability'],
        summary: 'Log event-driven terbaru dari seluruh microservice',
        responses: { '200': { description: 'Array event terbaru' } },
      },
    },
    '/config/basemap': {
      get: {
        tags: ['Observability'],
        summary: 'Konfigurasi aktif sumber basemap PMTiles dan dataset indonesia.osm.pbf',
        responses: { '200': { description: 'Objek konfigurasi basemap' } },
      },
    },
  },
};
