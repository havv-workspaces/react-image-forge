// Runs at most one render per key. While one runs only the newest request is kept, and a result that has been
// overtaken is dropped: what is shown always belongs to the last choice.
interface Slot<Req> {
  next?: { req: Req };
}

export class LatestRunner<Req, Res> {
  private readonly slots = new Map<string, Slot<Req>>();

  constructor(
    private readonly run: (req: Req) => Promise<Res>,
    private readonly done: (key: string, req: Req, res: Res) => void,
  ) {}

  request(key: string, req: Req): void {
    const slot = this.slots.get(key);
    if (slot) {
      slot.next = { req };
      return;
    }
    const fresh: Slot<Req> = {};
    this.slots.set(key, fresh);
    this.start(key, fresh, req);
  }

  /** Nothing more is reported for this key, not even by a run that is under way. */
  forget(key: string): void {
    this.slots.delete(key);
  }

  private start(key: string, slot: Slot<Req>, req: Req): void {
    const settle = (result?: { res: Res }) => {
      if (this.slots.get(key) !== slot) return;
      const next = slot.next;
      delete slot.next;
      if (next) return this.start(key, slot, next.req);
      this.slots.delete(key);
      if (result) this.done(key, req, result.res);
    };
    this.run(req).then(
      (res) => settle({ res }),
      () => settle(),
    );
  }
}
