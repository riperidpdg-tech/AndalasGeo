const DB_NAME = 'andalasgeo-pmtiles';
const STORE_NAME = 'handles';
const HANDLE_KEY = 'local-pmtiles-handle';

export interface SavedPmtilesHandle {
  handle: FileSystemFileHandle;
  name: string;
}

interface WindowWithPicker extends Window {
  showOpenFilePicker?: (options?: {
    multiple?: boolean;
    types?: Array<{
      description?: string;
      accept: Record<string, string[]>;
    }>;
  }) => Promise<FileSystemFileHandle[]>;
}

interface HandleWithPermission extends FileSystemFileHandle {
  queryPermission?: (desc?: { mode?: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?: (desc?: { mode?: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB tidak tersedia'));
  });
}

export function supportsFileSystemPicker(): boolean {
  return typeof window !== 'undefined' && typeof (window as WindowWithPicker).showOpenFilePicker === 'function';
}

export async function pickAndSavePmtilesHandle(): Promise<{ file: File; saved: boolean } | null> {
  const picker = (window as WindowWithPicker).showOpenFilePicker;
  if (!picker) return null;

  const [handle] = await picker({
    multiple: false,
    types: [
      {
        description: 'Arsip PMTiles',
        accept: { 'application/octet-stream': ['.pmtiles'] },
      },
    ],
  });
  if (!handle) return null;

  const file = await handle.getFile();
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put({ handle, name: file.name }, HANDLE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    return { file, saved: true };
  } catch {
    return { file, saved: false };
  }
}

export async function getSavedPmtilesHandle(): Promise<SavedPmtilesHandle | null> {
  if (typeof indexedDB === 'undefined') return null;
  try {
    const db = await openDb();
    return await new Promise<SavedPmtilesHandle | null>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(HANDLE_KEY);
      req.onsuccess = () => {
        const val = req.result as SavedPmtilesHandle | undefined;
        resolve(val && val.handle && val.name ? val : null);
      };
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function clearSavedPmtilesHandle(): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  try {
    const db = await openDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(HANDLE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore storage cleanup errors
  }
}

export async function readHandleIfPermitted(
  saved: SavedPmtilesHandle,
  requestIfNeeded: boolean
): Promise<File | null> {
  const h = saved.handle as HandleWithPermission;
  try {
    if (typeof h.queryPermission === 'function') {
      let state = await h.queryPermission({ mode: 'read' });
      if (state !== 'granted' && requestIfNeeded && typeof h.requestPermission === 'function') {
        state = await h.requestPermission({ mode: 'read' });
      }
      if (state !== 'granted') return null;
    }
    return await h.getFile();
  } catch {
    return null;
  }
}
