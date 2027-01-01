/** What Swift gives the line (Kairoscope/Line/Core.swift). */
declare global {
  const native: {
    /** Ms, on the clock that touches and frames are on. */
    clock(): number;
    /** In px, for a font as the canvas names it. */
    measure(text: string, font: string): number;
    /** Of a photo's small copy, in px. [0, 0] while there is none. */
    sizeOf(photoId: string): [number, number];
    /** Something happened that Swift acts on. */
    tell(what: string, about: string): void;
    /** A mark went by: on which ring, how strongly, and in how many seconds. */
    click(ring: number, loud: number, late: number): void;
    log(text: string): void;
  };
}
export {};
