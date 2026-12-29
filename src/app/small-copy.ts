// Makes the small copy of a photo that the line shows. The phone does it: it
// already has the photo and can read HEIC, which our server cannot, and the
// server would have to download every full-size file to try.

import { SMALL_QUALITY, SMALL_TYPE, smallSize } from "@/core/photo";

export interface Shrunk {
  small: Blob;
  /** The full-size photo's own size, the right way up. */
  width: number;
  height: number;
}

/** Null when this browser cannot read the photo. The file itself is not changed. */
export async function shrink(file: Blob): Promise<Shrunk | null> {
  const url = URL.createObjectURL(file);
  const canvas = document.createElement("canvas");
  // An image element and not createImageBitmap, so the browser may decode a
  // huge photo at a lower size. It also turns it the right way up.
  const image = new Image();
  try {
    await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = reject;
      image.src = url;
    });
    const { naturalWidth: width, naturalHeight: height } = image;
    if (!width || !height) return null;
    Object.assign(canvas, smallSize({ width, height }));
    const context = canvas.getContext("2d");
    if (!context) return null;
    // JPEG has no clear parts, and would turn them black.
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.imageSmoothingQuality = "high";
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    // Drawn anew, so nothing the file says of itself, such as where it was taken, is in the copy.
    const small = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, SMALL_TYPE, SMALL_QUALITY));
    return small?.type === SMALL_TYPE ? { small, width, height } : null;
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
    // Lets go of the full-size picture now, and not when the page is next cleaned up.
    image.src = "";
    // Safari holds on to a canvas's memory until it is made small.
    canvas.width = canvas.height = 0;
  }
}
