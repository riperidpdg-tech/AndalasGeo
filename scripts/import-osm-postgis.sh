#!/usr/bin/env bash
set -euo pipefail

# Skrip opsional import penuh indonesia.osm.pbf -> PostgreSQL / PostGIS
# Mendukung engine: osm2pgsql (default) atau imposm
# Catatan: AndalasGeo sudah bisa melakukan geocode/reverse/POI langsung dari
# indonesia.osm.pbf menggunakan indeks ringan tanpa wajib menjalankan skrip ini.

ENGINE="${1:-osm2pgsql}"
PBF_FILE="${OSM_PBF_PATH:-/data/indonesia.osm.pbf}"
DB_URL="${DATABASE_URL:-}"

if [ -z "${DB_URL}" ]; then
  echo "ERROR: Variabel environment DATABASE_URL belum diatur."
  exit 1
fi

if [ ! -f "${PBF_FILE}" ]; then
  echo "ERROR: File dataset ${PBF_FILE} tidak ditemukan."
  exit 1
fi

case "${ENGINE}" in
  osm2pgsql)
    if ! command -v osm2pgsql >/dev/null 2>&1; then
      echo "ERROR: biner 'osm2pgsql' belum terpasang pada container/host."
      exit 127
    fi
    echo "Memulai import ${PBF_FILE} ke PostGIS menggunakan osm2pgsql..."
    osm2pgsql \
      --create \
      --slim \
      --hstore \
      --latlong \
      --cache "${OSM2PGSQL_CACHE_MB:-2048}" \
      --number-processes "${OSM2PGSQL_PROCS:-2}" \
      --database "${DB_URL}" \
      "${PBF_FILE}"
    echo "Selesai! Tabel OSM (planet_osm_point/line/polygon) siap di PostGIS."
    ;;
  imposm)
    if ! command -v imposm >/dev/null 2>&1; then
      echo "ERROR: biner 'imposm' belum terpasang pada container/host."
      exit 127
    fi
    MAPPING_FILE="${IMPOSM_MAPPING:-./scripts/imposm-mapping.json}"
    if [ ! -f "${MAPPING_FILE}" ]; then
      echo "ERROR: File mapping imposm tidak ditemukan di ${MAPPING_FILE}."
      exit 1
    fi
    echo "Memulai import ${PBF_FILE} ke PostGIS menggunakan imposm..."
    imposm import \
      -connection "${DB_URL}" \
      -mapping "${MAPPING_FILE}" \
      -read "${PBF_FILE}" \
      -write \
      -deployproduction
    echo "Selesai! Data OSM berhasil diimpor dengan imposm."
    ;;
  *)
    echo "Penggunaan: $0 [osm2pgsql|imposm]"
    exit 2
    ;;
esac
