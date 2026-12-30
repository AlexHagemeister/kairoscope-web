// The signs on the adding screen, drawn like the ones on the instrument: thin lines, round ends, in a
// 24 by 24 box. The button around each has the word for it, for a voice.

const icon = (lines: React.ReactNode) => function Icon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true">{lines}</svg>;
};

/** Up to the line, which is above it. */
export const PutsUpIcon = icon(<path d="M12 19.5v-14M6 11.5l6-6 6 6" />);
/** It is on the line already, and the change is good. */
export const KeepsIcon = icon(<path d="M5 12.8l4.6 4.6L19 7.4" />);
export const ClosesIcon = icon(<path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />);
/** There to be taken, and not taken yet. */
export const TakesIcon = icon(<path d="M12 5v14M5 12h14" />);
/** Back to how it was before. */
export const UndoesIcon = icon(<path d="M9 6L4.5 10.5 9 15M5 10.5h9a4.5 4.5 0 0 1 0 9h-3" />);
export const PhotosIcon = icon(<><rect x="3.5" y="5.5" width="17" height="13" rx="1.6" /><circle cx="8.6" cy="10" r="1.5" /><path d="M4 16.6l4.6-3.4 3 2.2 3.8-4 5 4.6" /></>);
