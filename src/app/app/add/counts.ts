export const countOf = (photos: number) => (photos === 1 ? "1 photo" : `${photos} photos`);

/** What files could not be taken for, by the code of why. Anything that is no photo counts as one that could not be read. */
export function kindsOf(errors: readonly string[]): { videos: number; large: number; unread: number } {
  const of = (code: string) => errors.filter((error) => error === code).length;
  const [videos, large] = [of("video"), of("photo_too_large")];
  return { videos, large, unread: errors.length - videos - large };
}
/** Said in the corner, where nothing else says what it is about. */
export function cannotWords(errors: readonly string[]): string {
  const { videos, large, unread } = kindsOf(errors);
  return [
    videos > 0 && `${videos === 1 ? "1 video" : `${videos} videos`} left out`,
    large > 0 && `${countOf(large)} too large`,
    unread > 0 && `${countOf(unread)} could not be read`,
  ].filter(Boolean).join(", ");
}
