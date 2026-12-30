import { Redis } from 'ioredis';

interface CacheEntry {
  value: string;
  expiresAt: number;
}

export interface CacheStats {
  hits: number;
  misses: number;
  hitRatePercent: number;
  keys: number;
  driver: 'memory-ttl' | 'redis';
}

export class CacheService {
  private memory = new Map<string, CacheEntry>();
  private redisClient: Redis | null = null;
  private driver: 'memory-ttl' | 'redis' = 'memory-ttl';
  private maxKeys = 500;
  private hits = 0;
  private misses = 0;

  constructor(redisUrl?: string) {
    if (redisUrl && redisUrl.trim().length > 0) {
      try {
        this.redisClient = new Redis(redisUrl, {
          lazyConnect: true,
          maxRetriesPerRequest: 1,
          enableOfflineQueue: false,
        });
        this.redisClient.on('error', () => {
          // Gracefully degrade to in-memory TTL cache if Redis is unreachable
          this.driver = 'memory-ttl';
        });
        this.redisClient.connect().then(() => {
          this.driver = 'redis';
        }).catch(() => {
          this.driver = 'memory-ttl';
        });
      } catch {
        this.driver = 'memory-ttl';
      }
    }
  }

  async get<T>(key: string): Promise<T | null> {
    if (this.driver === 'redis' && this.redisClient) {
      try {
        const raw = await this.redisClient.get(key);
        if (raw !== null) {
          this.hits += 1;
          return JSON.parse(raw) as T;
        }
        this.misses += 1;
        return null;
      } catch {
        this.driver = 'memory-ttl';
      }
    }

    const entry = this.memory.get(key);
    if (!entry) {
      this.misses += 1;
      return null;
    }
    if (Date.now() > entry.expiresAt) {
      this.memory.delete(key);
      this.misses += 1;
      return null;
    }
    // Refresh insertion order for lightweight LRU behavior
    this.memory.delete(key);
    this.memory.set(key, entry);
    this.hits += 1;
    return JSON.parse(entry.value) as T;
  }

  async set<T>(key: string, value: T, ttlSeconds = 300): Promise<void> {
    const serialized = JSON.stringify(value);
    if (this.driver === 'redis' && this.redisClient) {
      try {
        await this.redisClient.set(key, serialized, 'EX', Math.max(1, ttlSeconds));
        return;
      } catch {
        this.driver = 'memory-ttl';
      }
    }

    if (this.memory.size >= this.maxKeys && !this.memory.has(key)) {
      const oldestKey = this.memory.keys().next().value;
      if (oldestKey) {
        this.memory.delete(oldestKey);
      }
    }
    this.memory.set(key, {
      value: serialized,
      expiresAt: Date.now() + Math.max(1, ttlSeconds) * 1000,
    });
  }

  getStats(): CacheStats {
    const total = this.hits + this.misses;
    return {
      hits: this.hits,
      misses: this.misses,
      hitRatePercent: total === 0 ? 0 : Math.round((this.hits / total) * 1000) / 10,
      keys: this.memory.size,
      driver: this.driver,
    };
  }

  clear(): void {
    this.memory.clear();
    this.hits = 0;
    this.misses = 0;
  }

  async close(): Promise<void> {
    if (this.redisClient) {
      try {
        await this.redisClient.quit();
      } catch {
        this.redisClient.disconnect();
      }
      this.redisClient = null;
    }
  }
}

export const cacheService = new CacheService(process.env.REDIS_URL);
