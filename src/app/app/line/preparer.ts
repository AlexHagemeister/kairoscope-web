import { prepare, unpack, widthsOf, type Item, type Measure, type Packed, type Prepared, type Room } from "@/core/layout";
import { parseTiming, type Moment } from "@/core/time";
import { intlZones } from "@/core/time/intl-zones";
import type { Job } from "./prepare.worker";

/** A worker that has not answered by now is not going to: a phone can stop one without a word. It gets one successor. */
const ANSWER_MS = 10_000;

interface Request {
  items: readonly Item[];
  now: Moment;
  room: Room;
  measure: Measure;
}

/**
 * Prepares a person's entries on another thread, one request at a time, and hands over the newest.
 * Where there is no other thread to be had it does it here, and the line waits.
 */
export function createPreparer(onPrepared: (prepared: Prepared) => void) {
  let worker: Worker | null = null;
  let broken = false;
  let busy: Request | null = null;
  let waiting: Request | null = null;
  /** Nobody wants what is being prepared any more. */
  let dropped = false;
  let silences = 0;
  let patience: ReturnType<typeof setTimeout> | undefined;

  function here({ items, now, room, measure }: Request) {
    busy = null;
    onPrepared(prepare(items, { zones: intlZones, now, room, measure }));
  }

  function start(request: Request) {
    busy = request;
    dropped = false;
    if (broken) return here(request);
    try {
      worker ??= open();
      const { items, now, room, measure } = request;
      worker.postMessage({ items, now, room, widths: widthsOf(items.map((item) => item.name), measure) } satisfies Job);
      patience = setTimeout(replace, ANSWER_MS);
    } catch {
      fail();
    }
  }

  function open() {
    const opened = new Worker(new URL("./prepare.worker.ts", import.meta.url), { type: "module" });
    opened.onmessage = ({ data }: MessageEvent<Packed>) => {
      clearTimeout(patience);
      silences = 0;
      const done = busy;
      const wanted = !dropped;
      busy = null;
      if (done && wanted) onPrepared(unpack(data, done.items, intlZones));
      next();
    };
    opened.onerror = fail;
    return opened;
  }

  function replace() {
    if (++silences > 1 || !busy) return fail();
    worker?.terminate();
    worker = null;
    const request = waiting ?? (dropped ? null : busy);
    waiting = busy = null;
    if (request) start(request);
  }

  function fail() {
    clearTimeout(patience);
    broken = true;
    worker?.terminate();
    worker = null;
    const request = waiting ?? (dropped ? null : busy);
    waiting = busy = null;
    if (request) here(request);
  }

  function next() {
    const request = waiting;
    waiting = null;
    if (request) start(request);
  }

  return {
    ask(request: Request) {
      // An app newer than this one can store a timing it cannot read. One must not cost the rest.
      const items = request.items.filter((item) => parseTiming(item.timing).ok);
      const readable = { ...request, items };
      if (busy) waiting = readable;
      else start(readable);
    },
    /** Forgets whatever was asked. */
    drop() {
      waiting = null;
      dropped = true;
    },
    stop() {
      clearTimeout(patience);
      worker?.terminate();
      worker = null;
      waiting = busy = null;
    },
  };
}
