import { useEffect, type RefObject } from "react";

/** Less than this, and the line gives up some of its room. Less again, and all of it. */
const LOW_PX = 520;
const SHORT_PX = 300;
/** A keyboard takes more than this. A browser's bars take less. */
const KEYBOARD_PX = 120;

/**
 * A phone lays its keyboard over the page without making the page smaller, and may push the page up
 * under it. This tells the styles what is left to be seen, for as long as something is being typed.
 */
export function useSeenScreen(screen: RefObject<HTMLElement | null>, on: boolean) {
  useEffect(() => {
    const element = screen.current;
    const seen = window.visualViewport;
    if (!on || !element) return;
    function fit() {
      const { height, offsetTop } = seen ?? { height: element!.clientHeight, offsetTop: 0 };
      element!.style.setProperty("--seen-top", `${offsetTop}px`);
      element!.style.setProperty("--seen-height", `${height}px`);
      element!.toggleAttribute("data-low", height < LOW_PX);
      element!.toggleAttribute("data-short", height < SHORT_PX);
      element!.toggleAttribute("data-typing", element!.clientHeight - height > KEYBOARD_PX);
      // What is being typed in may have ended up under the fold.
      const field = document.activeElement;
      if (field?.matches("input, textarea") && element!.contains(field)) field.scrollIntoView({ block: "nearest" });
    }
    fit();
    seen?.addEventListener("resize", fit);
    seen?.addEventListener("scroll", fit);
    return () => {
      seen?.removeEventListener("resize", fit);
      seen?.removeEventListener("scroll", fit);
      for (const name of ["data-low", "data-short", "data-typing"]) element.removeAttribute(name);
      element.style.removeProperty("--seen-top");
      element.style.removeProperty("--seen-height");
    };
  }, [screen, on]);
}
