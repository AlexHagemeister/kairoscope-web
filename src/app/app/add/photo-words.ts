import { isLinked, type Photo } from "@/core/photo";

type Some = readonly Pick<Photo, "fullKept">[];

/** What erasing a thing with these photos means. `isBare`: they are all there is of it. A linked photo itself stays on the phone. */
export function erasesWords(photos: Some, isBare: boolean): string {
  const linked = photos.filter(isLinked).length;
  if (linked > 0 && linked < photos.length) return "This erases it all for good. Only the photos on your phone stay.";
  if (linked > 0 && !isBare) return "This erases it for good. Its photos stay on your phone.";
  if (linked > 1) return "This takes them off the line for good. The photos themselves stay on your phone.";
  if (linked === 1) return "This takes it off the line for good. The photo itself stays on your phone.";
  if (!isBare) return photos.length > 0 ? "This erases it and its photos for good. Nobody can open them any more." : "This erases it for good. Nobody can open it any more.";
  return photos.length > 1 ? "This erases the photos for good. Nobody can open them any more." : "This erases the photo for good. Nobody can open it any more.";
}

/**
 * Whether to say that an opened photo could not be loaded: its full-size file, or the small copy when that
 * is all there is. `isSmallLost` is what the last try said.
 */
export const isNotLoaded = (photo: Pick<Photo, "fullKept">, isSmallLost: boolean, isFullLost: boolean) =>
  isLinked(photo) ? isSmallLost : isFullLost;
