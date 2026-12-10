import { describe, expect, it, vi } from "vitest";
import { watchForUpdate } from "./register";

const flush = async () => {
  for (let i = 0; i < 4; i++) await Promise.resolve();
};

function fakeContainer(controller: unknown) {
  const et = new EventTarget();
  return Object.assign(et, { controller }) as unknown as Parameters<typeof watchForUpdate>[0];
}

describe("watchForUpdate", () => {
  it("does not announce the first takeover of a page that had no controller (first visit)", () => {
    const c = fakeContainer(null);
    const cb = vi.fn();
    watchForUpdate(c, cb);
    c.dispatchEvent(new Event("controllerchange"));
    expect(cb).not.toHaveBeenCalled();
  });
  it("announces when a controlled page gets a new worker", async () => {
    const c = fakeContainer({});
    const cb = vi.fn();
    watchForUpdate(c, cb);
    c.dispatchEvent(new Event("controllerchange"));
    await flush();
    expect(cb).toHaveBeenCalledOnce();
  });
  it("announces once even if the event fires again", async () => {
    const c = fakeContainer({});
    const cb = vi.fn();
    watchForUpdate(c, cb);
    c.dispatchEvent(new Event("controllerchange"));
    c.dispatchEvent(new Event("controllerchange"));
    await flush();
    expect(cb).toHaveBeenCalledOnce();
  });
  it("announces for a page that started uncontrolled (hard reload) when a worker was already registered", async () => {
    const c = fakeContainer(null);
    const cb = vi.fn();
    watchForUpdate(c, cb, Promise.resolve(true));
    c.dispatchEvent(new Event("controllerchange"));
    await Promise.resolve();
    await Promise.resolve();
    expect(cb).toHaveBeenCalledOnce();
  });
  it("stays silent on a first visit: no controller and no registration", async () => {
    const c = fakeContainer(null);
    const cb = vi.fn();
    watchForUpdate(c, cb, Promise.resolve(false));
    c.dispatchEvent(new Event("controllerchange"));
    await Promise.resolve();
    await Promise.resolve();
    expect(cb).not.toHaveBeenCalled();
  });
  it("stop() detaches the listener", () => {
    const c = fakeContainer({});
    const cb = vi.fn();
    watchForUpdate(c, cb)();
    c.dispatchEvent(new Event("controllerchange"));
    expect(cb).not.toHaveBeenCalled();
  });
});
