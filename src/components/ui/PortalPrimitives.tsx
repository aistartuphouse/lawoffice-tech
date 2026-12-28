"use client";

import React from "react";

export function BrandMark({ className = "h-6 w-6" }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
    >
      <path d="M16 3v22" stroke="var(--ja-blue)" strokeWidth="2" />
      <path d="M6 8h20" stroke="var(--ja-blue)" strokeWidth="2" />
      <path
        d="M6 8l-3.5 8a4.5 4.5 0 0 0 9 0L8 8"
        stroke="var(--ja-cyan)"
        strokeWidth="1.6"
        fill="none"
      />
      <path
        d="M26 8l-3.5 8a4.5 4.5 0 0 0 9 0L28 8"
        stroke="var(--ja-cyan)"
        strokeWidth="1.6"
        fill="none"
      />
      <path d="M11 28h10" stroke="var(--ja-gold)" strokeWidth="2" />
    </svg>
  );
}

export function BrandLockup({
  size = "md",
}: {
  size?: "sm" | "md" | "lg";
}) {
  const iconCls =
    size === "lg" ? "h-8 w-8" : size === "sm" ? "h-5 w-5" : "h-6 w-6";
  const wordCls =
    size === "lg"
      ? "text-[24px]"
      : size === "sm"
      ? "text-[16px]"
      : "text-[18px]";
  return (
    <span className="lot-brand">
      <BrandMark className={iconCls} />
      <span className={`lot-brand-word ${wordCls}`}>
        LawOffice<span>.tech</span>
      </span>
    </span>
  );
}

export interface SidebarNavItem {
  id: string;
  label: string;
  count?: number | string;
  section?: string;
  icon?: React.ReactNode;
  active?: boolean;
  onClick: () => void;
}
