import React from "react";
import { EmptyArt } from "./Brand";

/** A search or filter that found nothing, with the way back to everything. */
export function NoResults({
  children,
  clearLabel = "Clear search",
  onClear,
}: {
  /** What was looked for, in a sentence. */
  children?: React.ReactNode;
  clearLabel?: string;
  onClear: () => void;
}) {
  return (
    <div className="at-state" role="status">
      <EmptyArt name="search" />
      <h2>We couldn&apos;t find anything matching that search.</h2>
      {children && <p>{children}</p>}
      <button type="button" onClick={onClear} className="lot-btn lot-btn-ghost at-btn">
        {clearLabel}
      </button>
    </div>
  );
}
