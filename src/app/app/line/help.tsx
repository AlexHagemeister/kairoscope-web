import { useEffect, useRef } from "react";
import styles from "./line.module.css";
import { HELP_TEXT, HELP_TITLE } from "./words";

/** The text behind the "?". The line keeps running beneath it. Tap anywhere, or Escape, to return. */
export function Help({ open, onClose }: { open: boolean; onClose(): void }) {
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const from = document.activeElement;
    panel.current?.scrollTo(0, 0);
    panel.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      if (from instanceof HTMLElement) from.focus({ preventScroll: true });
    };
  }, [open, onClose]);

  return (
    <div
      ref={panel}
      role="dialog"
      aria-modal="true"
      aria-label={HELP_TITLE}
      tabIndex={-1}
      inert={!open}
      className={`${styles.help} ${open ? styles.open : ""}`}
      onClick={onClose}
    >
      <div className={styles.helpInner}>
        <div className={styles.helpText}>{HELP_TEXT}</div>
      </div>
    </div>
  );
}
