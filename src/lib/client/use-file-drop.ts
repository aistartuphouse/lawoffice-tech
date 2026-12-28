"use client";

import { useRef, useState } from "react";
import { readDropped } from "./dropped-files";
import type { ClientUploadItem } from "./upload-files";

const hasFiles = (e: React.DragEvent) => Array.from(e.dataTransfer.types).includes("Files");

/** Lets an area take dropped files and folders. `over` is true while files are above it. */
export function useFileDrop(onFiles: (items: ClientUploadItem[]) => void, disabled = false) {
  const [over, setOver] = useState(false);
  /** Entering a child fires before leaving its parent, so entries are counted. */
  const depth = useRef(0);
  if (disabled) return { over: false, handlers: {} };
  return {
    over,
    handlers: {
      onDragEnter(e: React.DragEvent) {
        if (!hasFiles(e)) return;
        e.preventDefault();
        depth.current++;
        setOver(true);
      },
      onDragOver(e: React.DragEvent) {
        if (!hasFiles(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
      },
      onDragLeave(e: React.DragEvent) {
        if (!hasFiles(e)) return;
        depth.current = Math.max(0, depth.current - 1);
        if (depth.current === 0) setOver(false);
      },
      onDrop(e: React.DragEvent) {
        if (!hasFiles(e)) return;
        e.preventDefault();
        depth.current = 0;
        setOver(false);
        readDropped(e.dataTransfer).then(onFiles, (err) =>
          console.error("[upload] could not read what was dropped:", err)
        );
      },
    },
  };
}
