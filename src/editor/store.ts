import { isIdentity, sanitize, type Recipe } from "./recipe";

/** The few operations the store needs from a key-value database (IndexedDB in the browser, a Map in tests). */
export interface Backend {
  get(key: string): Promise<unknown>;
  put(key: string, value: unknown): Promise<void>;
  /** Removes the key (storing the identity deletes). */
  clear(): Promise<void>;
  count(): Promise<number>;
  delete?(key: string): Promise<void>;
}

/**
 * Edit recipes saved on this device, keyed by the SHA-256 of the source file. Only recipes are kept, never pixels,
 * and nothing leaves the device. When IndexedDB is missing or fails (private mode, strict Firefox, quota) the store
 * keeps the recipes in memory for the session, reports that once through `onDegraded`, and never throws.
 */
export class RecipeStore {
  private backend: Backend | null;
  private readonly memory = new Map<string, Recipe>();
  private degradedCb: (() => void) | null = null;

  constructor(backend: Backend | null) {
    this.backend = backend;
  }

  /**
   * Gives the store its database once it has opened. Recipes saved before that moved to the database; a null
   * backend (IndexedDB unavailable) changes nothing, and a working backend is never replaced. The store object stays
   * the same, so editors that hold it are not reset.
   */
  async attach(backend: Backend | null): Promise<void> {
    if (!backend || this.backend) return;
    this.backend = backend;
    for (const [hash, recipe] of [...this.memory]) {
      try {
        await backend.put(hash, recipe);
        this.memory.delete(hash);
      } catch {
        this.degrade();
        return;
      }
    }
  }

  get persistent(): boolean {
    return this.backend !== null;
  }

  onDegraded(cb: () => void): void {
    this.degradedCb = cb;
  }

  private degrade(): void {
    if (!this.backend) return;
    this.backend = null;
    this.degradedCb?.();
  }

  async load(hash: string): Promise<Recipe | null> {
    let raw: unknown;
    if (this.backend) {
      try {
        raw = await this.backend.get(hash);
      } catch {
        this.degrade();
      }
    }
    if (!this.backend) raw = this.memory.get(hash);
    if (raw === undefined || raw === null || typeof raw !== "object") return null;
    const r = sanitize(raw);
    return isIdentity(r) ? null : r;
  }

  async save(hash: string, recipe: Recipe): Promise<void> {
    const r = sanitize(recipe);
    const identity = isIdentity(r);
    if (this.backend) {
      try {
        if (identity) await this.remove(hash);
        else await this.backend.put(hash, r);
        return;
      } catch {
        this.degrade();
      }
    }
    if (identity) this.memory.delete(hash);
    else this.memory.set(hash, r);
  }

  private async remove(hash: string): Promise<void> {
    if (this.backend?.delete) await this.backend.delete(hash);
    else await this.backend?.put(hash, null);
  }

  async isEmpty(): Promise<boolean> {
    if (this.backend) {
      try {
        return (await this.backend.count()) === 0;
      } catch {
        this.degrade();
      }
    }
    return this.memory.size === 0;
  }

  async clearAll(): Promise<void> {
    this.memory.clear();
    if (!this.backend) return;
    try {
      await this.backend.clear();
    } catch {
      this.degrade();
    }
  }
}

const DB = "image-forge-edits";
const STORE = "recipes";

const wrap = <T>(req: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("idb"));
  });

/** IndexedDB backend; null when it cannot be opened (no API, blocked, private mode). */
export async function openIdbBackend(): Promise<Backend | null> {
  const open = async (): Promise<IDBDatabase> =>
    new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => {
        const db = req.result;
        // another tab upgrading the database, or the browser closing the connection: forget it, open again on use
        db.onversionchange = () => {
          db.close();
          conn = null;
        };
        db.onclose = () => {
          conn = null;
        };
        resolve(db);
      };
      req.onerror = () => reject(req.error ?? new Error("idb"));
      req.onblocked = () => reject(new Error("idb blocked"));
    });
  let conn: IDBDatabase | null = null;
  try {
    if (typeof indexedDB === "undefined") return null;
    conn = await open();
  } catch {
    return null;
  }
  const store = async (mode: IDBTransactionMode): Promise<IDBObjectStore> => {
    conn ??= await open();
    return conn.transaction(STORE, mode).objectStore(STORE);
  };
  return {
    get: async (k) => wrap((await store("readonly")).get(k)),
    put: async (k, v) => void (await wrap((await store("readwrite")).put(v, k))),
    delete: async (k) => void (await wrap((await store("readwrite")).delete(k))),
    clear: async () => void (await wrap((await store("readwrite")).clear())),
    count: async () => wrap((await store("readonly")).count()),
  };
}
