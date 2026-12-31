-- AndalasGeo Production PostGIS Schema
-- Run against PostgreSQL 16+ with PostGIS 3.4+ enabled

CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE IF NOT EXISTS pois (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  address TEXT NOT NULL,
  district TEXT NOT NULL,
  city TEXT NOT NULL,
  category TEXT NOT NULL CHECK (
    category IN ('gudang', 'pelabuhan', 'bandara', 'ritel', 'spbu', 'rumah_sakit', 'stasiun', 'kantor')
  ),
  postal_code TEXT,
  source TEXT NOT NULL DEFAULT 'seed' CHECK (source IN ('seed', 'import', 'osm-postgis')),
  layer_id TEXT,
  geom geometry(Point, 4326) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pois_geom_gist ON pois USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_pois_name_trgm ON pois USING GIN (name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_pois_category ON pois (category);
CREATE INDEX IF NOT EXISTS idx_pois_city ON pois (city);
CREATE INDEX IF NOT EXISTS idx_pois_source ON pois (source);
CREATE INDEX IF NOT EXISTS idx_pois_layer_id ON pois (layer_id);

CREATE TABLE IF NOT EXISTS custom_layers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  color CHAR(7) NOT NULL DEFAULT '#0F766E',
  geometry_type TEXT NOT NULL,
  feature_count INTEGER NOT NULL DEFAULT 0,
  visible BOOLEAN NOT NULL DEFAULT TRUE,
  source TEXT NOT NULL DEFAULT 'import',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS custom_layer_features (
  id BIGSERIAL PRIMARY KEY,
  layer_id TEXT NOT NULL REFERENCES custom_layers(id) ON DELETE CASCADE,
  properties JSONB NOT NULL DEFAULT '{}'::jsonb,
  geom geometry(Geometry, 4326) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_layer_features_geom_gist ON custom_layer_features USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_layer_features_layer_id ON custom_layer_features (layer_id);

-- Metadata & indexing status for uploaded large files (.geojson, .pmtiles, .osm.pbf)
CREATE TABLE IF NOT EXISTS uploaded_datasets (
  filename TEXT PRIMARY KEY,
  type TEXT NOT NULL CHECK (type IN ('geojson', 'pmtiles', 'osm-pbf')),
  size_bytes BIGINT NOT NULL DEFAULT 0,
  storage_path TEXT NOT NULL,
  indexed_status TEXT NOT NULL DEFAULT 'stored',
  imported_layer_id TEXT REFERENCES custom_layers(id) ON DELETE SET NULL,
  imported_feature_count INTEGER,
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Authentication & API Key Management
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'admin' CHECK (role IN ('admin')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_login_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS api_keys (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  key_prefix TEXT NOT NULL,
  key_hash TEXT NOT NULL UNIQUE,
  rate_limit_per_minute INTEGER NOT NULL DEFAULT 60 CHECK (rate_limit_per_minute BETWEEN 5 AND 6000),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
  request_count BIGINT NOT NULL DEFAULT 0,
  last_used_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_api_keys_status ON api_keys (status);

-- Example parameterized PostGIS radius search query:
-- SELECT id, name, address, district, city, category, postal_code, source,
--        ST_X(geom) AS lng, ST_Y(geom) AS lat,
--        ST_Distance(geom::geography, ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography) AS distance_meters
-- FROM pois
-- WHERE ST_DWithin(geom::geography, ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography, $3)
-- ORDER BY distance_meters ASC
-- LIMIT $4;
