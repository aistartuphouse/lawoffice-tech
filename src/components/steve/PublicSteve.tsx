"use client";

import React from "react";
import { usePathname } from "next/navigation";
import { SteveWidget } from "./SteveWidget";

/** Steve for visitors. Inside the portal, the portal brings its own. */
export function PublicSteve() {
  const pathname = usePathname();
  return pathname.startsWith("/portal") ? null : <SteveWidget />;
}
