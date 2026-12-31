import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { AccountSays, type AccountState } from "../account";
import { Deliberate, DOUBLE_TAP_MS, isRepeat } from "../add/deliberate";
import { player } from "../player";
import { HOW } from "./figures";
import styles from "./menu.module.css";
import { TEETH, WHEEL } from "./wheel";
import { HELP_TEXT } from "./words";

/** The page is gone this long after it was closed: its fade, and a little more. */
const GONE_MS = 1000;

interface Setting {
  name: string;
  isOn: boolean;
  onChange(): void;
}

/**
 * The one button on the finished screen, and the page it opens: how to use the line, the settings, and Alex's text.
 * The line goes on underneath. The page closes by the wheel, by a tap anywhere that is not a control, and by Escape.
 */
export function Menu({ open, hidden, onOpen, onClose, settings, account }: {
  open: boolean;
  /** Something else has the screen. */
  hidden: boolean;
  onOpen(): void;
  onClose(): void;
  settings: readonly Setting[];
  account: AccountState;
}) {
  const wheel = useRef<HTMLButtonElement>(null);
  const page = useRef<HTMLDivElement>(null);
  // Made anew each time, so that it begins at its top, nothing moves unseen, and signing out waits to be read.
  const [isHere, setHere] = useState(open);
  if (open && !isHere) setHere(true);

  useEffect(() => {
    if (open) return;
    const timer = setTimeout(() => setHere(false), GONE_MS);
    return () => clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const button = wheel.current;
    page.current?.scrollTo(0, 0);
    page.current?.focus({ preventScroll: true });
    // Before anything that is open under the page hears of it.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      onClose();
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      if (!button?.inert) return button?.focus({ preventScroll: true });
      // What was being written under the page goes on.
      document.querySelector<HTMLElement>("section[role=dialog]:not([inert]) textarea")?.focus({ preventScroll: true });
    };
  }, [open, onClose]);
  useKeptPlace(page, open);

  return (
    <>
      {/* The second tap of a double-tap that closed the page is not for the line, where it would add something. */}
      <div className={`${styles.shield} ${open ? styles.up : ""}`} />
      <div className={`${styles.ground} ${open ? styles.open : ""}`} inert={!open}>
        <div
          ref={page}
          role="dialog"
          aria-label="Kairoscope"
          tabIndex={-1}
          className={styles.page}
          onClick={({ target }) => (target as Element).closest("button, [data-row]") || onClose()}
        >
          {isHere && (
            <div className={styles.inner}>
              <section>
                <h2>How to use it</h2>
                <ul className={styles.how}>
                  {HOW.map(({ does, so, figure }) => <li key={does}>{figure}<span><b>{does}</b> {so}</span></li>)}
                </ul>
              </section>
              <section>
                <h2>Settings</h2>
                {settings.map(({ name, isOn, onChange }) => (
                  <Row key={name} name={name}>
                    <button type="button" role="switch" aria-checked={isOn} aria-label={name} onClick={() => { player.touch(); onChange(); }}>
                      {isOn ? "on" : "off"}
                    </button>
                  </Row>
                ))}
                {(account.where === "in" || account.where === "out") && (
                  <Row name="Account" more={account.email}>
                    <Deliberate aria-disabled={account.busy} onClick={account.press}>{account.where === "in" ? "sign out" : "sign in"}</Deliberate>
                  </Row>
                )}
                <p role="status" className={styles.says}><AccountSays {...account} /></p>
              </section>
              <section className={styles.text}>{HELP_TEXT}</section>
            </div>
          )}
        </div>
      </div>
      <button
        ref={wheel}
        type="button"
        data-wheel
        className={`${styles.wheel} ${open ? styles.turned : ""} ${hidden ? styles.away : ""}`}
        style={{ "--tooth": `${360 / TEETH}deg` } as React.CSSProperties}
        aria-label="how to use it, and settings"
        aria-expanded={open}
        inert={hidden}
        onClick={({ nativeEvent }) => {
          if (isRepeat(nativeEvent, DOUBLE_TAP_MS)) return;
          player.touch();
          if (open) onClose();
          else onOpen();
        }}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">{WHEEL}</svg>
      </button>
    </>
  );
}

/** A tap in it is meant for its control, and does not close the page. A switch has all of it. */
const Row = ({ name, more, children }: { name: string; more?: string | null; children: ReactNode }) => (
  <div data-row className={styles.row}>
    <span>{name}{more && <small>{more}</small>}</span>
    {children}
  </div>
);

/** Turning the phone breaks everything into other lines. What was at the top of the page stays there. */
function useKeptPlace(page: React.RefObject<HTMLDivElement | null>, on: boolean) {
  useLayoutEffect(() => {
    const element = page.current;
    if (!on || !element) return;
    let width = element.clientWidth;
    let kept: { block: Element; share: number } | null = null;
    const look = () => {
      // A turn can scroll it too, before it is put right.
      if (element.clientWidth !== width) return;
      const top = element.getBoundingClientRect().top;
      const block = element.scrollTop < 1 ? undefined : [...element.querySelectorAll("li, h2, p, [data-row]")].find((one) => one.getBoundingClientRect().bottom > top);
      const box = block?.getBoundingClientRect();
      kept = block && box ? { block, share: (top - box.top) / box.height } : null;
    };
    const sizes = new ResizeObserver(() => {
      if (element.clientWidth === width) return;
      width = element.clientWidth;
      if (!kept) return;
      const box = kept.block.getBoundingClientRect();
      element.scrollTop += box.top + kept.share * box.height - element.getBoundingClientRect().top;
    });
    sizes.observe(element);
    element.addEventListener("scroll", look);
    return () => {
      sizes.disconnect();
      element.removeEventListener("scroll", look);
    };
  }, [page, on]);
}
