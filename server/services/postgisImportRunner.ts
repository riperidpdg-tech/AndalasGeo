import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { IndexStatusSnapshot } from '../../src/shared/types.js';
import { osmPbfIndex } from './osmPbfIndex.js';

export type PostgisImportEngine = 'osm2pgsql' | 'imposm';

function commandExists(cmd: string): boolean {
  const res = spawnSync('which', [cmd], { stdio: 'ignore', timeout: 2000 });
  return res.status === 0;
}

class PostgisImportRunner {
  private running = false;
  private engine: PostgisImportEngine | null = null;
  private startedAt: string | null = null;
  private finishedAt: string | null = null;
  private exitCode: number | null = null;
  private lastOutput = '';

  getScriptPath(): string {
    return path.resolve(process.cwd(), 'scripts', 'import-osm-postgis.sh');
  }

  isEnabled(): boolean {
    return process.env.ENABLE_OSM_POSTGIS_IMPORT === 'true';
  }

  getStatus(): IndexStatusSnapshot['optionalPostgisImport'] {
    return {
      enabled: this.isEnabled(),
      scriptPath: 'scripts/import-osm-postgis.sh',
      osm2pgsqlAvailable: commandExists('osm2pgsql'),
      imposmAvailable: commandExists('imposm'),
      running: this.running,
      engine: this.engine,
      startedAt: this.startedAt,
      finishedAt: this.finishedAt,
      exitCode: this.exitCode,
      lastOutput: this.lastOutput,
    };
  }

  start(engine: PostgisImportEngine): { started: boolean; message: string; status: IndexStatusSnapshot['optionalPostgisImport'] } {
    if (!this.isEnabled()) {
      return {
        started: false,
        message: 'Pemicu otomatis osm2pgsql/imposm dinonaktifkan. Set env ENABLE_OSM_POSTGIS_IMPORT=true untuk mengaktifkannya.',
        status: this.getStatus(),
      };
    }
    if (this.running) {
      return {
        started: false,
        message: 'Proses impor OSM ke PostGIS sedang berjalan.',
        status: this.getStatus(),
      };
    }

    const scriptPath = this.getScriptPath();
    if (!fs.existsSync(scriptPath)) {
      return {
        started: false,
        message: 'Skrip scripts/import-osm-postgis.sh tidak ditemukan di server.',
        status: this.getStatus(),
      };
    }

    const pbfPath = osmPbfIndex.resolveOsmPbfPath();
    if (!pbfPath) {
      return {
        started: false,
        message: 'File indonesia.osm.pbf belum ditemukan di server.',
        status: this.getStatus(),
      };
    }

    if (!commandExists(engine)) {
      return {
        started: false,
        message: `Binary ${engine} tidak terpasang di container ini.`,
        status: this.getStatus(),
      };
    }

    const safeEngine: PostgisImportEngine = engine === 'imposm' ? 'imposm' : 'osm2pgsql';
    this.running = true;
    this.engine = safeEngine;
    this.startedAt = new Date().toISOString();
    this.finishedAt = null;
    this.exitCode = null;
    this.lastOutput = `Menjalankan ${safeEngine} pada ${pbfPath}...\n`;

    const appendOutput = (chunk: Buffer) => {
      this.lastOutput = (this.lastOutput + chunk.toString('utf-8')).slice(-4000);
    };

    const child = spawn('bash', [scriptPath, safeEngine, pbfPath], {
      env: {
        ...process.env,
        OSM_PBF_PATH: pbfPath,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    child.stdout.on('data', appendOutput);
    child.stderr.on('data', appendOutput);

    child.on('error', (err) => {
      this.running = false;
      this.finishedAt = new Date().toISOString();
      this.exitCode = -1;
      this.lastOutput = (this.lastOutput + `\nError: ${err.message}`).slice(-4000);
    });

    child.on('close', (code) => {
      this.running = false;
      this.finishedAt = new Date().toISOString();
      this.exitCode = code ?? -1;
    });

    return {
      started: true,
      message: `Impor opsional OSM PBF ke PostGIS menggunakan ${safeEngine} dimulai.`,
      status: this.getStatus(),
    };
  }
}

export const postgisImportRunner = new PostgisImportRunner();
