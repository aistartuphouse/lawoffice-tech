"use client";

import React, { useLayoutEffect, useRef } from "react";
import { leaveGently, type LeaveStyle } from "@/lib/client/motion";

/** Put inside anything that opens and closes, as its first child, so it eases out when it goes. */
export function Leaves({ like }: { like: LeaveStyle }) {
  const mark = useRef<HTMLSpanElement>(null);
  // Layout effects are cleaned up before the element leaves the page.
  useLayoutEffect(() => {
    const el = mark.current?.parentElement;
    return () => {
      if (el) leaveGently(el, like);
    };
  }, [like]);
  return <span ref={mark} hidden />;
}
