"use client";

import React from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { pageButtons, TABLE_PAGE_SIZE } from "@/lib/attorney/practice";

interface TablePaginationProps {
  page: number;
  pageCount: number;
  total: number;
  /** What the rows are, e.g. ["client", "clients"]. */
  noun: [one: string, many: string];
  onPageChange: (page: number) => void;
}

export function TablePagination({
  page,
  pageCount,
  total,
  noun,
  onPageChange,
}: TablePaginationProps) {
  const first = (page - 1) * TABLE_PAGE_SIZE + 1;
  const last = Math.min(total, page * TABLE_PAGE_SIZE);
  return (
    <div className="at-pages">
      <p role="status">
        {total === 0
          ? `0 ${noun[1]}`
          : `${first}–${last} of ${total} ${noun[total === 1 ? 0 : 1]}`}
      </p>
      <nav aria-label={`Pages of ${noun[1]}`}>
        <button
          type="button"
          aria-label="Previous page"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
        >
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
        </button>
        {pageButtons(page, pageCount).map((n, i) =>
          n === null ? (
            <span key={`gap-${i}`} aria-hidden="true">
              …
            </span>
          ) : (
            <button
              key={n}
              type="button"
              aria-label={`Page ${n}`}
              aria-current={n === page ? "page" : undefined}
              onClick={() => onPageChange(n)}
            >
              {n}
            </button>
          )
        )}
        <button
          type="button"
          aria-label="Next page"
          disabled={page >= pageCount}
          onClick={() => onPageChange(page + 1)}
        >
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </button>
      </nav>
    </div>
  );
}
