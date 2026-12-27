// A model is downloaded and a half download is removed under one lock, across tabs. So stopping a job can always
// clean up: it waits for any download under way (a finished model is kept) and removes only what was left behind.
import { purgeIncompleteModels } from "@workspaces/shared/ml";

const MODEL_LOCK = "image-forge:model-download";

export const withModelLock = <T>(locks: LockManager | undefined, work: () => Promise<T>): Promise<T> => (locks ? (locks.request(MODEL_LOCK, work) as Promise<T>) : work());

export const purgeHalfModels = (
  locks: LockManager | undefined = typeof navigator === "undefined" ? undefined : navigator.locks,
  storage: CacheStorage | undefined = typeof caches === "undefined" ? undefined : caches,
): Promise<void> => withModelLock(locks, () => purgeIncompleteModels(storage));
