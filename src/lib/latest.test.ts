import { describe, expect, it } from "vitest";
import { LatestRunner } from "./latest";

const tick = () => new Promise<void>((r) => setTimeout(r, 0));

function setup() {
  const gates: { resolve(): void; reject(): void }[] = [];
  const ran: number[] = [];
  const done: [string, number, number][] = [];
  const runner = new LatestRunner<number, number>(
    (n) => {
      ran.push(n);
      return new Promise((resolve, reject) => gates.push({ resolve: () => resolve(n), reject: () => reject(new Error("x")) }));
    },
    (key, req, res) => done.push([key, req, res]),
  );
  return { runner, gates, ran, done };
}

describe("LatestRunner", () => {
  it("reports only the last choice", async () => {
    const t = setup();
    t.runner.request("a", 1);
    t.runner.request("a", 2);
    t.runner.request("a", 3);
    t.gates[0]!.resolve();
    await tick();
    t.gates[1]!.resolve();
    await tick();
    expect(t.ran).toEqual([1, 3]);
    expect(t.done).toEqual([["a", 3, 3]]);
  });
  it("reports nothing for a forgotten key, even when it is asked again during the old run", async () => {
    const t = setup();
    t.runner.request("a", 1);
    t.runner.forget("a");
    t.runner.request("a", 2);
    t.gates[0]!.resolve();
    await tick();
    expect(t.done).toEqual([]);
    t.gates[1]!.resolve();
    await tick();
    expect(t.done).toEqual([["a", 2, 2]]);
  });
  it("goes on after a run that throws", async () => {
    const t = setup();
    t.runner.request("a", 1);
    t.gates[0]!.reject();
    await tick();
    t.runner.request("a", 2);
    expect(t.ran).toEqual([1, 2]);
  });
});
