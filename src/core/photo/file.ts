/**
 * What a photo file says of itself: its kind, and when it was taken. It reads only the few parts
 * of the file it needs, so a large one never has to be in memory.
 *
 * Only EXIF's DateTimeOriginal counts as when a photo was taken. The other dates in a file say when
 * it was scanned, edited, or saved. Most cameras write local time and no zone, and it stays that way.
 * A photo taken from the page itself has no date, and `justTaken` is for that.
 */
import { fromUnixMs, givenAt, MAX_OFFSET_MIN, parseGivenDate, type GivenDate, type Zone } from "../time";
import type { PhotoType } from "./index";

/** The file's bytes from `start` up to `end`, or fewer when the file ends first. */
export type ReadBytes = (start: number, end: number) => Promise<Uint8Array>;

export interface PhotoFileInfo {
  /** Null when it is no photo Kairoscope keeps. Read from the bytes: a file's name and label can be wrong. */
  type: PhotoType | null;
  taken?: GivenDate;
  /** The photo in pixels, the right way up. Absent when finding out would take opening it. */
  size?: Size;
  /** What it is instead, when it is no photo. */
  isVideo?: true;
}
interface Size {
  width: number;
  height: number;
}

export async function readPhotoFile(read: ReadBytes): Promise<PhotoFileInfo> {
  const head = await read(0, 512);
  const type = typeOf(head);
  if (!type) return isVideo(head) ? { type, isVideo: true } : { type };
  const exif = await undamaged(async () => FIND_EXIF[type]?.(read));
  const taken = exif && await undamaged(async () => takenIn(exif));
  const size = await undamaged(async () => FIND_SIZE[type]?.(read, exif ?? null));
  return { type, ...(taken && { taken }), ...(size && size.width > 0 && size.height > 0 && { size }) };
}
/**
 * When a photo was taken that comes straight from the camera, or undefined when it does not. On an iPhone
 * "Take Photo" on a page gives one new JPEG without a date, always called "image.jpg" (WebKit's WKFileUploadPanel),
 * and its file is made once the person says to use it. So it is younger than the tap that opened the picker, at `opened`.
 * A picture from elsewhere with that very name is one too if the phone makes a new copy of it. Nothing tells them apart.
 */
export function justTaken(picked: readonly { name: string; lastModified: number }[], opened: number, zone: Zone): GivenDate | undefined {
  const [{ name, lastModified }, ...others] = picked;
  // A file's time can be cut to the second.
  return others.length === 0 && name === "image.jpg" && lastModified >= opened - 1000 ? givenAt(fromUnixMs(lastModified), "minute", zone) : undefined;
}
/** A damaged file can still be a photo. It just does not say everything. */
async function undamaged<T>(look: () => Promise<T>): Promise<T | undefined> {
  try {
    return await look();
  } catch (error) {
    if (error instanceof RangeError) return;
    throw error;
  }
}

/** EXIF is never near this big. Stops a damaged length from reading the whole file. */
const MOST = 4_000_000;
/** More parts than any real file has before its EXIF. */
const MOST_PARTS = 2000;

const text = (bytes: Uint8Array, start = 0, end = bytes.length) =>
  String.fromCharCode(...bytes.subarray(start, end));
const viewOf = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

// --- which kind ---

function typeOf(head: Uint8Array): PhotoType | null {
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return "image/jpeg";
  if (text(head, 0, 8) === "\x89PNG\r\n\x1a\n") return "image/png";
  if (/^GIF8[79]a/.test(text(head, 0, 6))) return "image/gif";
  if (text(head, 0, 4) === "RIFF" && text(head, 8, 12) === "WEBP") return "image/webp";
  if (text(head, 4, 8) !== "ftyp") return null;
  // The main brand, a version, then the other brands the file goes by.
  const end = Math.min(viewOf(head).getUint32(0), head.length);
  const brands = [text(head, 8, 12), ...(text(head, 16, end).match(/.{4}/gs) ?? [])];
  if (brands.some((brand) => /^avi[fs]$/.test(brand))) return "image/avif";
  if (brands.some((brand) => /^he(ic|ix|im|is|vc|vx)$/.test(brand))) return "image/heic";
  return brands.some((brand) => /^m[is]f1$/.test(brand)) ? "image/heif" : null;
}

/** The kinds that a phone or a camera makes: MP4 and QuickTime, which name themselves like HEIC does, and WebM. */
const isVideo = (head: Uint8Array) =>
  text(head, 4, 8) === "ftyp" || ["moov", "mdat", "wide", "free"].includes(text(head, 4, 8)) || text(head, 0, 4) === "\x1a\x45\xdf\xa3";

// --- where the EXIF is, which is a small TIFF file inside the photo ---

const FIND_EXIF: Partial<Record<PhotoType, (read: ReadBytes) => Promise<Uint8Array | null>>> = {
  "image/jpeg": inJpeg,
  "image/png": (read) => inChunks(read, 8, "eXIf", false),
  "image/webp": (read) => inChunks(read, 12, "EXIF", true),
  "image/heic": inHeif,
  "image/heif": inHeif,
  "image/avif": inHeif,
};

const EXIF_MARK = "Exif\0\0";
const unmarked = (bytes: Uint8Array) => (text(bytes, 0, 6) === EXIF_MARK ? bytes.subarray(6) : bytes);

/** The first part of a JPEG that `found` makes something of. */
async function partOfJpeg<T>(read: ReadBytes, found: (marker: number, head: Uint8Array, at: number, length: number) => Promise<T> | null): Promise<T | null> {
  let at = 2;
  for (let count = 0; count < MOST_PARTS; count++) {
    const head = await read(at, at + 10);
    // Any number of FF bytes may come before a marker.
    if (head[0] === 0xff && head[1] === 0xff) {
      at += 1;
      continue;
    }
    // The picture itself starts at DA, and nothing after it is ours.
    if (head.length < 10 || head[0] !== 0xff || head[1] === 0xda) return null;
    const length = viewOf(head).getUint16(2);
    const part = found(head[1], head, at, length);
    if (part) return part;
    at += 2 + length;
  }
  return null;
}
function inJpeg(read: ReadBytes): Promise<Uint8Array | null> {
  return partOfJpeg(read, (marker, head, at, length) =>
    marker === 0xe1 && text(head, 4, 10) === EXIF_MARK ? read(at + 10, at + 2 + length) : null);
}

/** PNG and WebP are both a row of named chunks. */
async function inChunks(read: ReadBytes, start: number, name: string, isWebp: boolean): Promise<Uint8Array | null> {
  let at = start;
  for (let count = 0; count < MOST_PARTS; count++) {
    const head = await read(at, at + 8);
    if (head.length < 8) return null;
    const length = viewOf(head).getUint32(isWebp ? 4 : 0, isWebp);
    if (text(head, isWebp ? 0 : 4, isWebp ? 4 : 8) === name) {
      return length > MOST ? null : unmarked(await read(at + 8, at + 8 + length));
    }
    // PNG adds a checksum, and WebP pads to an even length.
    at += 8 + length + (isWebp ? length % 2 : 4);
  }
  return null;
}

interface Box {
  name: string;
  /** Where its content is, in the bytes it was found in. */
  start: number;
  end: number;
}

/** The box that starts at `at`. `limit` is where the thing around it ends. */
function boxAt(bytes: Uint8Array, at: number, limit: number, offset = 0): Box {
  const view = viewOf(bytes);
  let size = view.getUint32(at - offset);
  let start = at + 8;
  if (size === 1) {
    size = Number(view.getBigUint64(at - offset + 8));
    start = at + 16;
  }
  if (size !== 0 && size < start - at) throw new RangeError("a box smaller than its own head");
  return { name: text(bytes, at - offset + 4, at - offset + 8), start, end: size === 0 ? limit : at + size };
}

function boxesIn(bytes: Uint8Array, start: number, end: number): Box[] {
  const boxes: Box[] = [];
  for (let at = start; at + 8 <= end; at = boxes.at(-1)!.end) boxes.push(boxAt(bytes, at, end));
  return boxes;
}

/** HEIC, HEIF, and AVIF keep a list of items, and the EXIF is one of them. */
async function inHeif(read: ReadBytes): Promise<Uint8Array | null> {
  const meta = await metaOf(read);
  const parts = meta && new Map(boxesIn(meta, 4, meta.length).map((part) => [part.name, part]));
  const [names, places] = [parts?.get("iinf"), parts?.get("iloc")];
  const id = names && exifItem(meta!, names);
  const place = id !== undefined && places ? itemPlace(meta!, places, id) : undefined;
  if (!place || place.length > MOST) return null;
  const inside = parts!.get("idat");
  if (place.inIdat && !inside) return null;
  const item = place.inIdat
    ? meta!.subarray(inside!.start + place.offset, inside!.start + place.offset + place.length)
    : await read(place.offset, place.offset + place.length);
  // It begins with how far on the TIFF part is.
  return item.subarray(4 + viewOf(item).getUint32(0));
}

/** The box that says what is in the file and where. */
async function metaOf(read: ReadBytes): Promise<Uint8Array | null> {
  let at = 0;
  for (let count = 0; count < MOST_PARTS; count++) {
    const head = await read(at, at + 16);
    if (head.length < 16) return null;
    const box = boxAt(head, at, Infinity, at);
    if (box.name !== "meta") {
      at = box.end;
      if (at === Infinity) return null;
      continue;
    }
    return box.end - box.start > MOST ? null : read(box.start, box.end);
  }
  return null;
}

function exifItem(meta: Uint8Array, { start, end }: Box): number | undefined {
  const view = viewOf(meta);
  for (const item of boxesIn(meta, start + (view.getUint8(start) === 0 ? 6 : 8), end)) {
    // Older versions have no kind of item.
    const version = view.getUint8(item.start);
    if (item.name !== "infe" || version < 2) continue;
    const wide = version > 2;
    const kind = item.start + (wide ? 10 : 8);
    if (text(meta, kind, kind + 4) === "Exif") return wide ? view.getUint32(item.start + 4) : view.getUint16(item.start + 4);
  }
}

function itemPlace(meta: Uint8Array, { start }: Box, wanted: number) {
  const view = viewOf(meta);
  let at = start;
  const next = (size: number) => {
    at += size;
    if (size === 0) return 0;
    if (size === 1) return view.getUint8(at - 1);
    if (size === 2) return view.getUint16(at - 2);
    if (size === 4) return view.getUint32(at - 4);
    if (size === 8) return Number(view.getBigUint64(at - 8));
    throw new RangeError("an impossible size");
  };
  const version = next(1);
  at += 3;
  const sizes = next(2);
  const [offsetSize, lengthSize, baseSize] = [sizes >> 12, (sizes >> 8) & 15, (sizes >> 4) & 15];
  const indexSize = version > 0 ? sizes & 15 : 0;
  const count = next(version < 2 ? 2 : 4);
  for (let item = 0; item < count; item++) {
    const id = next(version < 2 ? 2 : 4);
    const method = version > 0 ? next(2) & 15 : 0;
    at += 2;
    const base = next(baseSize);
    const extents = next(2);
    for (let extent = 0; extent < extents; extent++) {
      next(indexSize);
      const offset = base + next(offsetSize);
      const length = next(lengthSize);
      // EXIF in several pieces, or kept inside another item, is allowed and nobody does it.
      if (id === wanted) return extents === 1 && method < 2 ? { offset, length, inIdat: method === 1 } : undefined;
    }
  }
}

// --- how large the photo is, so that its picture has its shape before anything opens it ---

const FIND_SIZE: Partial<Record<PhotoType, (read: ReadBytes, exif: Uint8Array | null) => Promise<Size | null>>> = {
  "image/jpeg": async (read, exif) => {
    // C0 to CF begin the picture itself, but for three that hold tables.
    const size = await partOfJpeg(read, (marker, _, at) =>
      marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker) ? read(at + 5, at + 9) : null);
    if (!size) return null;
    const [height, width] = [viewOf(size).getUint16(0), viewOf(size).getUint16(2)];
    return exif && isOnItsSide(exif) ? { width: height, height: width } : { width, height };
  },
  "image/png": async (read) => {
    const size = viewOf(await read(16, 24));
    return { width: size.getUint32(0), height: size.getUint32(4) };
  },
  "image/heic": sizeInHeif,
  "image/heif": sizeInHeif,
};

/** The largest of the pictures in the file, since the others are its tiles and its thumbnail, turned the way the file says. */
async function sizeInHeif(read: ReadBytes): Promise<Size | null> {
  const meta = await metaOf(read);
  const about = meta && boxesIn(meta, 4, meta.length).find(({ name }) => name === "iprp");
  const list = about && boxesIn(meta, about.start, about.end).find(({ name }) => name === "ipco");
  if (!list) return null;
  const [view, properties] = [viewOf(meta), boxesIn(meta, list.start, list.end)];
  const sizes = properties.filter(({ name }) => name === "ispe").map(({ start }): Size => ({ width: view.getUint32(start + 4), height: view.getUint32(start + 8) }));
  const largest = sizes.toSorted((a, b) => b.width * b.height - a.width * a.height)[0];
  if (!largest) return null;
  const isTurned = properties.some(({ name, start }) => name === "irot" && view.getUint8(start) % 2 === 1);
  return isTurned ? { width: largest.height, height: largest.width } : largest;
}

const ORIENTATION = 0x0112;
/** Orientations 5 to 8 are a quarter turn. HEIC says the same in a box of its own, and there this one is ignored. */
function isOnItsSide(tiff: Uint8Array): boolean {
  const tags = tagsOf(tiff);
  const at = tags?.first.get(ORIENTATION);
  return at !== undefined && tags!.view.getUint16(at + 8, tags!.little) >= 5;
}

// --- what the EXIF says ---

const EXIF_PART = 0x8769;
const TAKEN = 0x9003;
const TAKEN_OFFSET = 0x9011;
const TAKEN_FRACTION = 0x9291;

/** The tags of the first list, by where each one's entry is, and a way to read the others. */
function tagsOf(tiff: Uint8Array) {
  const view = viewOf(tiff);
  const order = text(tiff, 0, 2);
  if (order !== "II" && order !== "MM") return;
  const little = order === "II";
  /** One list of tags: where each one's entry is. */
  const tagsAt = (start: number) => {
    const count = view.getUint16(start, little);
    const entries = Array.from({ length: count }, (_, index) => start + 2 + index * 12);
    return new Map(entries.map((at) => [view.getUint16(at, little), at]));
  };
  return { view, little, tagsAt, first: tagsAt(view.getUint32(4, little)) };
}

function takenIn(tiff: Uint8Array): GivenDate | undefined {
  const all = tagsOf(tiff);
  const part = all?.first.get(EXIF_PART);
  if (!all || part === undefined) return;
  const { view, little, tagsAt } = all;
  const tags = tagsAt(view.getUint32(part + 8, little));
  const said = (tag: number) => {
    const at = tags.get(tag);
    if (at === undefined || view.getUint16(at + 2, little) !== 2) return;
    const length = view.getUint32(at + 4, little);
    if (length > 64) return;
    // Four bytes or fewer sit in the entry itself.
    const start = length <= 4 ? at + 8 : view.getUint32(at + 8, little);
    return text(tiff, start, start + length).replace(/\0.*$/s, "");
  };
  return takenAt(said(TAKEN), said(TAKEN_FRACTION), said(TAKEN_OFFSET));
}

/**
 * EXIF's words for when, as a date: "2009:06:14 15:32:10", with a fraction of a second and an offset
 * from UTC when the file has them. A part the camera left blank, or a month or day of 00, is left out, along with everything
 * finer. Undefined when it says nothing, or nothing possible.
 */
export function takenAt(when?: string, fraction?: string, offset?: string): GivenDate | undefined {
  const parts = /^(\d{4})(?::(\d\d|  )(?::(\d\d|  )(?: (\d\d|  )(?::(\d\d|  )(?::(\d\d|  ))?)?)?)?)?\s*$/.exec(when ?? "");
  if (!parts) return;
  // Not a year: it is what a camera whose clock was never set writes.
  if (Number(parts[1]) === 0) return;
  const from: GivenDate["from"] = { year: Number(parts[1]) };
  const finer = ["month", "day", "hour", "minute", "second"] as const;
  for (const [index, field] of finer.entries()) {
    const part = parts[index + 2];
    if (!part?.trim() || (index < 2 && Number(part) === 0)) break;
    from[field] = Number(part);
  }
  const digits = /^\d+/.exec(fraction ?? "")?.[0];
  if (from.second !== undefined && digits) from.ms = Number(digits.padEnd(3, "0").slice(0, 3));
  const zone = /^([+-])(\d\d):(\d\d)$/.exec(offset?.trim() ?? "");
  const east = zone && (zone[1] === "-" ? -1 : 1) * (Number(zone[2]) * 60 + Number(zone[3])) + 0;
  // A nonsense offset does not cost the photo its date.
  if (from.hour !== undefined && east !== null && Math.abs(east) <= MAX_OFFSET_MIN) from.offsetMin = east;
  const date = parseGivenDate({ v: 1, from, about: false });
  return date.ok ? date.value : undefined;
}
