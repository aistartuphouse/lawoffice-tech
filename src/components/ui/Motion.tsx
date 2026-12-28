"use client";

import { useEffect } from "react";
import { EASE_OUT, prefersLessMotion } from "@/lib/client/motion";

/** Blocks and list rows that rise into place the first time they are seen. */
const RISES = [
  ".cw-section",
  ".cp-case-card:not(.cp-skeleton)",
  ".at-table tbody > tr",
  ".lot-tbl tbody > tr",
  ".ad-log > li",
  ".ev-list > li",
  ".ev-log > li",
  ".fi-list > li",
  ".ms-threads > li",
  ".ms-alerts li",
  ".set-page > form",
  ".set-page > section",
  ".lg-main > article",
  ".hr-plans > label",
].join();
/** The Case Strength ring draws itself. */
const DRAWS = ".cw-strength circle:not(.track)";

const STEP_MS = 40;
const MAX_STEPS = 9;

/**
 * Watches the page for new blocks and plays their entrance when they come into
 * view. Nothing is hidden by styles: without this script, or when the person
 * prefers less motion, everything is simply there.
 */
export function Motion() {
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined" || typeof Element.prototype.animate !== "function") return;
    const waiting = new WeakMap<Element, Animation>();

    const seen = new IntersectionObserver((entries) => {
      let step = 0;
      for (const { target, isIntersecting } of entries) {
        if (!isIntersecting) continue;
        seen.unobserve(target);
        const entrance = waiting.get(target);
        waiting.delete(target);
        if (!entrance) continue;
        if (prefersLessMotion()) {
          entrance.finish();
          continue;
        }
        entrance.effect?.updateTiming({ delay: Math.min(step++, MAX_STEPS) * STEP_MS });
        entrance.play();
      }
    });

    /** Holds an element at the start of its entrance until it is on screen. */
    const hold = (el: Element) => {
      if (waiting.has(el) || el.closest("[data-leaving]")) return;
      const draws = el.matches(DRAWS);
      const entrance = el.animate(
        draws
          ? [{ strokeDasharray: "0 264" }, { strokeDasharray: getComputedStyle(el).strokeDasharray }]
          : [{ opacity: 0, transform: "translateY(16px)" }, { opacity: 1, transform: "none" }],
        { id: "rise", duration: draws ? 1100 : 480, easing: EASE_OUT, fill: "backwards" }
      );
      entrance.pause();
      waiting.set(el, entrance);
      seen.observe(el);
    };

    const find = (root: Element) => {
      const all = `${RISES}, ${DRAWS}`;
      return [...(root.matches(all) ? [root] : []), ...root.querySelectorAll(all)];
    };

    // What is already on screen stays put. What is further down waits for its turn.
    if (!prefersLessMotion()) {
      for (const el of find(document.body)) {
        if (el.getBoundingClientRect().top > window.innerHeight) hold(el);
      }
    }

    const added = new MutationObserver((changes) => {
      if (document.hidden) return;
      const fresh = changes.flatMap((c) => [...c.addedNodes]).filter((n) => n instanceof Element && n.isConnected);
      if (fresh.length === 0 || prefersLessMotion()) return;
      for (const node of fresh) find(node as Element).forEach(hold);
    });
    added.observe(document.body, { childList: true, subtree: true });

    // Paper shows everything, including what nobody has scrolled to yet.
    const showAll = () =>
      document
        .getAnimations()
        .filter((a) => a.id === "rise")
        .forEach((a) => a.finish());
    window.addEventListener("beforeprint", showAll);

    return () => {
      seen.disconnect();
      added.disconnect();
      showAll();
      window.removeEventListener("beforeprint", showAll);
    };
  }, []);
  return null;
}
