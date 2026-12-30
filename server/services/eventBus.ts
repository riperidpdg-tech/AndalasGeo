import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import { EventRecord } from '../../src/shared/types.js';

const MAX_EVENTS = 150;

export class AndalasEventBus extends EventEmitter {
  private events: EventRecord[] = [];

  publish(input: Omit<EventRecord, 'id' | 'timestamp'>): EventRecord {
    const record: EventRecord = {
      id: `evt_${crypto.randomBytes(4).toString('hex')}`,
      timestamp: new Date().toISOString(),
      ...input,
    };
    this.events.unshift(record);
    if (this.events.length > MAX_EVENTS) {
      this.events.length = MAX_EVENTS;
    }
    this.emit(record.type, record);
    this.emit('*', record);
    return record;
  }

  getRecent(limit = 40): EventRecord[] {
    return this.events.slice(0, Math.max(1, Math.min(limit, MAX_EVENTS)));
  }

  getCount(): number {
    return this.events.length;
  }

  clear(): void {
    this.events = [];
  }
}

export const eventBus = new AndalasEventBus();
