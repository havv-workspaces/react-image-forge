import { useEffect, useState } from "react";
import { openIdbBackend, RecipeStore } from "./store";

/**
 * The recipe store of the page: in memory until IndexedDB has opened (a moment), then backed by it. `onDegraded`
 * fires once if saving to IndexedDB is not possible and the store continues in memory.
 */
export function useRecipeStore(onDegraded: () => void): RecipeStore {
  // one store for the life of the page: the database is attached to it when it has opened, so an editor that is
  // already open keeps working (replacing the store would reset it and drop what it had not saved)
  const [store] = useState(() => new RecipeStore(null));
  useEffect(() => {
    let alive = true;
    store.onDegraded(onDegraded);
    void openIdbBackend().then(async (backend) => {
      if (!alive) return;
      if (backend) await store.attach(backend);
      else onDegraded();
    });
    return () => {
      alive = false;
    };
    // the callback is read once at open time on purpose
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store]);
  return store;
}
