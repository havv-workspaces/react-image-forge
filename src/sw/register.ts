/** Minimal view of `navigator.serviceWorker` (keeps the logic testable without a browser). */
export interface WorkerContainer extends EventTarget {
  readonly controller: unknown;
}

/**
 * Calls `onUpdate` once when a new worker takes over a page whose build may be stale: the page was controlled
 * when it opened, or (a hard reload bypasses the worker) a worker was already registered. The first takeover on
 * a first visit is silent. Returns a stop function.
 */
export function watchForUpdate(
  container: WorkerContainer,
  onUpdate: () => void,
  hadRegistration: Promise<boolean> = Promise.resolve(false),
): () => void {
  const hadController = container.controller != null;
  let announced = false;
  const onChange = () => {
    if (announced) return;
    void (hadController ? Promise.resolve(true) : hadRegistration.catch(() => false)).then((stale) => {
      if (!stale || announced) return;
      announced = true;
      onUpdate();
    });
  };
  container.addEventListener("controllerchange", onChange);
  return () => container.removeEventListener("controllerchange", onChange);
}

/** Registers `/sw.js` in production builds only; failures (private mode, blocked storage) are ignored. */
export function registerServiceWorker(onUpdate: () => void): () => void {
  if (!import.meta.env.PROD || typeof navigator === "undefined" || !("serviceWorker" in navigator)) return () => {};
  const had = navigator.serviceWorker.getRegistration().then((r) => !!r?.active);
  const stop = watchForUpdate(navigator.serviceWorker, onUpdate, had);
  const register = () => {
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {});
  };
  if (document.readyState === "complete") register();
  else window.addEventListener("load", register, { once: true });
  return stop;
}
