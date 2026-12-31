// Small things this device remembers. Storage can be off or full, and then it just forgets.

type Key = "intro-seen" | "sound-off" | "history-off" | "history-seen" | "traveled" | "slid" | "tapped-dot" | "tapped-line" | "one-at-a-time";
const name = (key: Key) => `kairoscope.${key}`;

export function recall(key: Key): boolean {
  try {
    return localStorage.getItem(name(key)) !== null;
  } catch {
    return false;
  }
}

export function remember(key: Key, yes: boolean) {
  try {
    if (yes) localStorage.setItem(name(key), "1");
    else localStorage.removeItem(name(key));
  } catch {
    // Forgotten.
  }
}
