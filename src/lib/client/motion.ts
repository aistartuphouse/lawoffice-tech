/** The one easing used for things that arrive: quick off the mark, soft landing. */
export const EASE_OUT = "cubic-bezier(0.16, 1, 0.3, 1)";
const EASE_IN = "cubic-bezier(0.4, 0, 0.9, 0.6)";

/** True when the device or the person's account asks for less animation. */
export function prefersLessMotion(): boolean {
  return (
    window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
    document.querySelector(".lot-reduced-motion") !== null
  );
}

/**
 * Slides the line under a row of tabs from the one that was open to the one that is.
 * `line` is a ::after on each tab, shown on the open one.
 */
export function slideTabLine(from: DOMRect, to: HTMLElement) {
  const box = to.getBoundingClientRect();
  if (!from.width || !box.width || prefersLessMotion()) return;
  to.animate(
    [
      { transform: `translateX(${from.left - box.left}px) scaleX(${from.width / box.width})`, transformOrigin: "0 0" },
      { transform: "none", transformOrigin: "0 0" },
    ],
    { duration: 240, easing: EASE_OUT, pseudoElement: "::after" }
  );
}

export type LeaveStyle = "dialog" | "side" | "corner" | "menu" | "fade";

const LEAVING: Record<LeaveStyle, { to: Keyframe; ms: number; origin?: string }> = {
  dialog: { to: { opacity: 0, transform: "translateY(8px) scale(0.97)" }, ms: 180 },
  side: { to: { opacity: 1, transform: "translateX(100%)" }, ms: 240 },
  corner: {
    to: { opacity: 0, transform: "translateY(24px) scale(0.86)" },
    ms: 200,
    origin: "calc(100% - 60px) 100%",
  },
  fade: { to: { opacity: 0, transform: "none" }, ms: 180 },
  menu: { to: { opacity: 0, transform: "translateY(-6px) scale(0.98)" }, ms: 120, origin: "top right" },
};

/** Copies what a clone loses: typed text, ticked boxes and scroll positions. */
function copyState(from: Element, to: Element) {
  if (from.scrollTop) to.scrollTop = from.scrollTop;
  if (from instanceof HTMLInputElement && to instanceof HTMLInputElement) {
    if (from.type !== "file") to.value = from.value;
    to.checked = from.checked;
  } else if (
    (from instanceof HTMLTextAreaElement && to instanceof HTMLTextAreaElement) ||
    (from instanceof HTMLSelectElement && to instanceof HTMLSelectElement)
  ) {
    to.value = from.value;
  }
}

/**
 * Eases something out after React has removed it. Call it just before the element
 * goes: a picture of it stays for a moment and fades, so closing itself is never
 * delayed. The picture can't be focused, clicked or read by a screen reader.
 */
export function leaveGently(el: HTMLElement, style: LeaveStyle) {
  if (prefersLessMotion() || typeof el.animate !== "function") return;
  const { left, top, width, height } = el.getBoundingClientRect();
  if (!width || !height) return;
  const parent = el.parentElement;
  const look = getComputedStyle(el);
  const kept = { padding: look.padding, border: look.border, display: look.display };
  const copy = el.cloneNode(true) as HTMLElement;
  const originals = [el, ...el.querySelectorAll("*")];
  const copies = [copy, ...copy.querySelectorAll("*")];
  const scrolled = originals.map((node) => node.scrollTop);
  for (const node of copies) {
    for (const name of ["id", "name", "autofocus", "data-testid", "aria-live"]) node.removeAttribute(name);
  }

  queueMicrotask(() => {
    // Still there: nothing closed. React's development mode runs cleanups twice.
    // Its surroundings gone too: something else has taken the whole place.
    if (el.isConnected || !parent?.isConnected) return;
    copy.removeAttribute("open");
    copy.setAttribute("data-leaving", "");
    copy.setAttribute("aria-hidden", "true");
    copy.inert = true;
    Object.assign(copy.style, kept, {
      position: "fixed",
      inset: "auto",
      left: `${left}px`,
      top: `${top}px`,
      width: `${width}px`,
      height: `${height}px`,
      maxWidth: "none",
      maxHeight: "none",
      minWidth: "0",
      margin: "0",
      boxSizing: "border-box",
    });
    copy.setAttribute("popover", "manual");
    parent.append(copy);
    copy.showPopover?.();
    copies.forEach((node, i) => {
      copyState(originals[i], node);
      if (scrolled[i]) node.scrollTop = scrolled[i];
    });
    const { to, ms, origin } = LEAVING[style];
    if (origin) copy.style.transformOrigin = origin;
    const done = () => copy.remove();
    copy.animate([{ opacity: 1, transform: "none" }, to], { duration: ms, easing: EASE_IN, fill: "forwards" }).finished.then(
      done,
      done
    );
  });
}
