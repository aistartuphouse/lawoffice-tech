"use client";

import { useCallback, useEffect, useLayoutEffect, useRef } from "react";

const PAGE = "[data-preview-page]";
/** The space above a page that stays in view when it is brought to the top. */
const LEAD = 16;

interface PageScrollInput {
  /** The scrolling element. Every page inside it carries data-preview-page. */
  stage: HTMLElement | null;
  docId: string | undefined;
  page: number;
  /** Changes each time someone asks for a page, even the one already showing. */
  request: string;
  /** Changes whenever pages change size, so the reader keeps their place. */
  layout: string;
  onPageChange: (page: number) => void;
}

const numberOf = (el: HTMLElement) => Number(el.dataset.previewPage);

/**
 * Ties one long scroll of pages to a page number: scrolling updates the number,
 * and a new number scrolls to its page.
 */
export function usePageScroll({ stage, docId, page, request, layout, onPageChange }: PageScrollInput) {
  /** The page last reported or scrolled to. A different `page` came from outside. */
  const seen = useRef(page);
  const asked = useRef("");
  const pending = useRef<number | null>(null);
  const lastLayout = useRef(layout);
  /** Where we last put the scroll ourselves, so that isn't read as the person scrolling. */
  const own = useRef<number | null>(null);
  /** The page at the top of the view, and how far into it. */
  const place = useRef({ page: 1, part: 0 });
  const report = useRef(onPageChange);
  report.current = onPageChange;

  const remember = useCallback(() => {
    if (!stage) return;
    const top = stage.scrollTop + LEAD;
    const els = [...stage.querySelectorAll<HTMLElement>(PAGE)];
    const at = els.findLast((el) => el.offsetTop <= top) ?? els[0];
    if (at) place.current = { page: numberOf(at), part: (top - at.offsetTop) / Math.max(at.offsetHeight, 1) };
  }, [stage]);

  const setTop = useCallback(
    (top: number) => {
      if (!stage) return;
      stage.scrollTop = top;
      own.current = stage.scrollTop;
      remember();
    },
    [stage, remember]
  );

  /** Brings a point of a page to the top of the view. False when the page isn't there yet. */
  const showPage = useCallback(
    (n: number, part = 0) => {
      const el = stage?.querySelector<HTMLElement>(`[data-preview-page="${n}"]`);
      if (!el) return false;
      setTop(el.offsetTop + part * el.offsetHeight - LEAD);
      return true;
    },
    [stage, setTop]
  );

  /**
   * Brings a passage a third of the way down the view. `part` is its place on the page.
   * Passages are found a moment after their page opens. Anyone who has scrolled since stays put.
   */
  const showPassage = useCallback(
    (n: number, part: number) => {
      if (!stage || own.current === null || Math.abs(stage.scrollTop - own.current) >= 2) return;
      const el = stage?.querySelector<HTMLElement>(`[data-preview-page="${n}"]`);
      if (el) setTop(el.offsetTop + part * el.offsetHeight - stage.clientHeight / 3);
    },
    [stage, setTop]
  );

  useLayoutEffect(() => {
    if (!stage) return;
    const key = `${docId}|${request}`;
    const resized = lastLayout.current !== layout;
    lastLayout.current = layout;
    if (asked.current !== key || seen.current !== page) {
      asked.current = key;
      seen.current = page;
      pending.current = page;
    }
    if (pending.current !== null) {
      if (showPage(pending.current)) pending.current = null;
    } else if (resized) {
      showPage(place.current.page, place.current.part);
    }
  }, [stage, docId, request, page, layout, showPage]);

  useEffect(() => {
    if (!stage) return;
    let frame = 0;
    const read = () => {
      frame = 0;
      const els = [...stage.querySelectorAll<HTMLElement>(PAGE)];
      if (els.length === 0 || pending.current !== null) return;
      remember();
      if (own.current !== null && Math.abs(stage.scrollTop - own.current) < 2) return;
      own.current = null;
      const atEnd = stage.scrollTop + stage.clientHeight >= stage.scrollHeight - 2;
      const line = stage.scrollTop + stage.clientHeight / 3;
      const el = atEnd ? els[els.length - 1] : els.findLast((e) => e.offsetTop <= line) ?? els[0];
      if (numberOf(el) === seen.current) return;
      seen.current = numberOf(el);
      report.current(seen.current);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(read);
    };
    stage.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      stage.removeEventListener("scroll", onScroll);
    };
  }, [stage, remember]);

  return showPassage;
}
