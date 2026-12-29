// Time for tests of what waits and tries again. It stands still until a test lets it pass, and it does not
// pass while something is still at work, so how fast the computer is changes nothing. Tests only.

/** The computer's own. */
const real = { setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout, now: Date.now };
/** Longest for work to end, in real ms. Only something that never ends takes this long, and then the test fails. */
const NEVER_ENDS_MS = 4_000;

export function createTestClock() {
  let now = 0;
  let count = 0;
  const timers = new Map<number, { at: number; run: () => void }>();
  /** Those of 0 ms that have not run yet. */
  const turns = new Set<number>();
  /** What the first of those to fail threw. The test fails with it. */
  let thrown: { error: unknown } | null = null;
  /** How much is at work right now. */
  let busy = 0;

  /** Counts as work until it ends. */
  function during<T>(work: Promise<T>): Promise<T> {
    busy++;
    const end = () => void busy--;
    work.then(end, end);
    return work;
  }

  /** Until nothing is at work any more. What follows from work that ended has happened by the next turn of the event loop. */
  async function quiet() {
    const since = performance.now();
    for (let still = 0; still < 2; still = busy === 0 ? still + 1 : 0) {
      if (performance.now() - since > NEVER_ENDS_MS) throw new Error("Something is still at work. What waits for the test has to be `held`.");
      await new Promise<void>((turn) => setImmediate(turn));
    }
    if (thrown) throw thrown.error;
  }

  return {
    /** From here on the page's timers and its time are this clock's. */
    start() {
      [now, busy, thrown] = [real.now(), 0, null];
      timers.clear();
      turns.clear();
      Date.now = () => now;
      globalThis.setTimeout = ((run: () => void, ms = 0) => {
        const id = ++count;
        if (ms > 0) {
          timers.set(id, { at: now + ms, run });
          return id;
        }
        // Not a wait, only a turn. It comes by itself, and counts as work.
        turns.add(id);
        const turn = new Promise<void>((done) => real.setTimeout(done, 0)).then(() => (turns.delete(id) ? run() : undefined));
        during(turn).catch((error: unknown) => (thrown ??= { error }));
        return id;
      }) as unknown as typeof setTimeout;
      globalThis.clearTimeout = ((id?: number) => void (timers.delete(id!) || turns.delete(id!))) as typeof clearTimeout;
    },
    /** Ends what is at work, so that nothing of one test reaches the next, and gives the computer its time back. */
    async stop() {
      try {
        await quiet();
      } finally {
        Object.assign(globalThis, { setTimeout: real.setTimeout, clearTimeout: real.clearTimeout });
        Date.now = real.now;
      }
    },
    /** Lets so many ms pass. All that is due by then has happened, in its order, with everything that follows from it. */
    async pass(ms: number) {
      const until = now + ms;
      for (;;) {
        await quiet();
        const [next] = [...timers].filter(([, { at }]) => at <= until).sort(([a, one], [b, other]) => one.at - other.at || a - b);
        if (!next) break;
        timers.delete(next[0]);
        now = next[1].at;
        next[1].run();
      }
      now = until;
    },
    /** Something at work that waits for the test, or for this clock. Time passes meanwhile. */
    async held<T>(waiting: Promise<T>): Promise<T> {
      busy--;
      try {
        return await waiting;
      } finally {
        busy++;
      }
    },
    /** The same object, with all it does counted as work until it is done. */
    watched: <T extends object>(one: T): T =>
      new Proxy(one, {
        get(target, name) {
          const its: unknown = Reflect.get(target, name);
          if (typeof its !== "function") return its;
          return (...given: unknown[]) => {
            const made: unknown = its.apply(target, given);
            return made instanceof Promise ? during(made) : made;
          };
        },
      }),
  };
}
