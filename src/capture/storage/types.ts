import type { Look } from "../export/look";

/** Files (OPFS in the browser). Paths are relative and made of plain segments: see `safePath`. */
export interface BlobStore {
  write(path: string, data: Blob | Uint8Array): Promise<void>;
  read(path: string): Promise<Blob | undefined>;
  /** Removes a folder and everything in it; a folder that is not there is fine. */
  removeTree(path: string): Promise<void>;
  /** Names of the folders directly inside `path`. */
  listDirs(path: string): Promise<string[]>;
}

/** What is kept about a saved project (IndexedDB in the browser). The model and the photo are files. */
export interface ProjectRecord {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  /** `deleting`: hidden already, files still being removed. */
  state: "ready" | "deleting";
  vertices: number;
  faces: number;
  /** Size of the files, for the list. */
  bytes: number;
  hasPhoto: boolean;
  photoType?: string;
  look: Look;
}

export interface ProjectMetaStore {
  get(id: string): Promise<ProjectRecord | undefined>;
  put(rec: ProjectRecord): Promise<void>;
  delete(id: string): Promise<void>;
  list(): Promise<ProjectRecord[]>;
}
