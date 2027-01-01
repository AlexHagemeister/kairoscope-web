// A canvas that draws nothing. It writes down what it is asked to draw, as numbers, and Swift draws it
// (Kairoscope/Line/Painter.swift reads exactly what is written here). So the web's own drawing code
// runs unchanged, and every value of DESIGN.md comes along with it.

/** The first number of everything written. The same in Painter.swift. */
export const OP = {
  save: 1, restore: 2, concat: 3, set: 4, fill: 5, stroke: 6, clip: 7, text: 8, image: 9, photo: 10, define: 11,
} as const;
const PAINT = { solid: 0, linear: 1, radial: 2, conic: 3 } as const;
const SEG = { move: 0, line: 1, arc: 2, rect: 3, round: 4 } as const;

type Rgba = readonly [number, number, number, number];
const colors = new Map<string, Rgba>();
function colorOf(css: string): Rgba {
  const known = colors.get(css);
  if (known) return known;
  let color: Rgba;
  if (css[0] === "#") {
    const all = parseInt(css.slice(1), 16);
    color = [(all >> 16) / 255, ((all >> 8) & 255) / 255, (all & 255) / 255, 1];
  } else {
    const [r, g, b, a = 1] = css.slice(css.indexOf("(") + 1, -1).split(",").map(Number);
    color = [r / 255, g / 255, b / 255, a];
  }
  if (colors.size > 4000) colors.clear();
  colors.set(css, color);
  return color;
}

/** Words and fonts go over once, and by number after that. */
export const strings: string[] = [];
const numbers = new Map<string, number>();
function numberOf(text: string): number {
  let at = numbers.get(text);
  if (at === undefined) numbers.set(text, (at = strings.push(text) - 1));
  return at;
}

class Gradient {
  readonly stops: number[] = [];
  constructor(readonly kind: number, readonly from: readonly number[]) {}
  addColorStop(at: number, css: string) {
    this.stops.push(at, ...colorOf(css));
  }
}

const STATE = ["globalAlpha", "fillStyle", "strokeStyle", "lineWidth", "lineCap", "font", "textAlign", "globalCompositeOperation"] as const;
type State = Pick<Recorder, (typeof STATE)[number]>;
const widths = new Map<string, number>();

/** As much of a canvas's 2D context as the line and the disc use. */
export class Recorder {
  out = new Float64Array(4096);
  length = 0;
  /** Something was drawn since Swift last took it. */
  isNew = false;
  /** Swift took what was written since it was last cleared. */
  taken = false;
  /** Images that are sent in what is written here. */
  private sends: Recorder[] = [];

  globalAlpha = 1;
  fillStyle: string | Gradient = "#000000";
  strokeStyle: string | Gradient = "#000000";
  lineWidth = 1;
  lineCap = "butt";
  font = "300 10px Jost";
  textAlign = "left";
  textBaseline = "alphabetic";
  globalCompositeOperation = "source-over";
  imageSmoothingEnabled = true;
  imageSmoothingQuality = "low";

  private readonly saved: State[] = [];
  private path: number[] = [];

  constructor(readonly canvas: Drawing) {}

  private put(...values: number[]) {
    if (this.length + values.length > this.out.length) {
      const more = new Float64Array(2 * (this.length + values.length));
      more.set(this.out);
      this.out = more;
    }
    for (const value of values) this.out[this.length++] = value;
    this.isNew = true;
  }
  /** What other recordings wrote, as it is. */
  private putAll(other: Recorder) {
    if (this.length + other.length > this.out.length) {
      const more = new Float64Array(2 * (this.length + other.length));
      more.set(this.out);
      this.out = more;
    }
    this.out.set(other.out.subarray(0, other.length), this.length);
    this.length += other.length;
  }
  private paint(style: string | Gradient) {
    if (typeof style === "string") {
      const [r, g, b, a] = colorOf(style);
      this.put(PAINT.solid, r, g, b, a * this.globalAlpha);
    } else this.put(style.kind, this.globalAlpha, ...style.from, style.stops.length / 5, ...style.stops);
  }
  private usePath(op: number) {
    this.put(op, this.path.length);
    this.put(...this.path);
  }

  save() {
    this.saved.push(Object.fromEntries(STATE.map((key) => [key, this[key]])) as unknown as State);
    this.put(OP.save);
  }
  restore() {
    Object.assign(this, this.saved.pop());
    this.put(OP.restore);
  }
  translate(x: number, y: number) {
    this.put(OP.concat, 1, 0, 0, 1, x, y);
  }
  scale(x: number, y: number) {
    this.put(OP.concat, x, 0, 0, y, 0, 0);
  }
  rotate(angle: number) {
    const [c, s] = [Math.cos(angle), Math.sin(angle)];
    this.put(OP.concat, c, s, -s, c, 0, 0);
  }
  setTransform(a: number, b: number, c: number, d: number, e: number, f: number) {
    this.put(OP.set, a, b, c, d, e, f);
  }

  beginPath() {
    this.path = [];
  }
  moveTo(x: number, y: number) {
    this.path.push(SEG.move, x, y);
  }
  lineTo(x: number, y: number) {
    this.path.push(SEG.line, x, y);
  }
  arc(x: number, y: number, radius: number, from: number, to: number, isBack = false) {
    this.path.push(SEG.arc, x, y, Math.max(0, radius), from, to, isBack ? 1 : 0);
  }
  rect(x: number, y: number, width: number, height: number) {
    this.path.push(SEG.rect, x, y, width, height);
  }
  roundRect(x: number, y: number, width: number, height: number, radius: number) {
    this.path.push(SEG.round, x, y, width, height, radius);
  }
  fill() {
    this.usePath(OP.fill);
    this.paint(this.fillStyle);
  }
  stroke() {
    this.usePath(OP.stroke);
    this.put(this.lineWidth, this.lineCap === "round" ? 1 : 0);
    this.paint(this.strokeStyle);
  }
  clip() {
    this.usePath(OP.clip);
  }
  fillRect(x: number, y: number, width: number, height: number) {
    // The line fades as a whole only where the phone asks for less motion, and Swift fades its layer then.
    if (this.globalCompositeOperation === "destination-out") {
      this.canvas.strength = 1 - this.globalAlpha;
      return;
    }
    this.put(OP.fill, 5, SEG.rect, x, y, width, height);
    this.paint(this.fillStyle);
  }
  /** Everything here clears all of it before it draws, so what was written before that can go. */
  clearRect() {
    // Swift had no time for it, so the images in it did not get there.
    if (!this.taken) for (const image of this.sends) image.isNew = true;
    this.taken = false;
    this.sends = [];
    this.length = 0;
    this.canvas.strength = 1;
    this.isNew = true;
  }

  fillText(text: string, x: number, y: number) {
    if (this.globalAlpha < 0.002) return;
    const [r, g, b, a] = colorOf(this.fillStyle as string);
    this.put(OP.text, numberOf(text), numberOf(this.font), this.textAlign === "center" ? 1 : 0, x, y, r, g, b, a * this.globalAlpha);
  }
  measureText(text: string) {
    const key = `${this.font} ${text}`;
    let width = widths.get(key);
    if (width === undefined) {
      if (widths.size > 4000) widths.clear();
      widths.set(key, (width = native.measure(text, this.font)));
    }
    return { width };
  }

  createLinearGradient(...from: [number, number, number, number]) {
    return new Gradient(PAINT.linear, from);
  }
  createRadialGradient(...from: [number, number, number, number, number, number]) {
    return new Gradient(PAINT.radial, from);
  }
  createConicGradient(...from: [number, number, number]) {
    return new Gradient(PAINT.conic, from);
  }

  drawImage(image: Drawing | Picture, ...at: number[]) {
    const whole = [0, 0, image.width, image.height];
    const box = at.length === 8 ? at : at.length === 4 ? [...whole, ...at] : [...whole, ...at, image.width, image.height];
    if (image instanceof Picture) {
      this.put(OP.photo, numberOf(image.id), ...box, this.globalAlpha);
      return;
    }
    const drawn = image.recorder;
    if (drawn.isNew) {
      this.put(OP.define, image.id, image.width, image.height, drawn.length);
      this.putAll(drawn);
      drawn.isNew = false;
      this.sends.push(drawn);
    }
    this.put(OP.image, image.id, ...box, this.globalAlpha);
  }
}

let made = 0;
/** What `document.createElement("canvas")` gives. */
export class Drawing {
  static readonly all = new Map<number, WeakRef<Drawing>>();
  readonly id = ++made;
  width = 300;
  height = 150;
  clientWidth = 0;
  clientHeight = 0;
  strength = 1;
  readonly recorder = new Recorder(this);
  private readonly heard = new Map<string, ((event: unknown) => void)[]>();

  constructor() {
    Drawing.all.set(this.id, new WeakRef(this));
  }
  getContext() {
    return this.recorder;
  }
  setPointerCapture() {}
  addEventListener(type: string, hear: (event: unknown) => void) {
    this.heard.set(type, [...(this.heard.get(type) ?? []), hear]);
  }
  dispatch(type: string, event: object) {
    for (const hear of this.heard.get(type) ?? []) hear.call(this, event);
  }
}
/** Swift let these go, since nothing has shown them for a while. They are sent again when they are. */
export function letGo(ids: readonly number[]) {
  for (const id of ids) {
    const drawing = Drawing.all.get(id)?.deref();
    if (drawing) drawing.recorder.isNew = true;
    else Drawing.all.delete(id);
  }
}

/** A photo's small copy. Swift holds it, and here is only how large it is. */
export class Picture {
  constructor(readonly id: string, readonly width: number, readonly height: number) {}
}
