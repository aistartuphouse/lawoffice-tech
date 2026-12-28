"use client";

import React from "react";
import { attorneyHref, type AttorneyRoute } from "@/lib/attorney/practice";

type AnchorProps = React.AnchorHTMLAttributes<HTMLAnchorElement>;

interface PortalLinkProps extends AnchorProps {
  href: string;
  onFollow: () => void;
}

/**
 * A real link to another portal screen. Plain clicks switch screens in place;
 * opening in a new tab or copying the address works as usual.
 */
export function PortalLink({
  onFollow,
  onClick,
  children,
  ...rest
}: PortalLinkProps) {
  return (
    <a
      {...rest}
      onClick={(e) => {
        onClick?.(e);
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
        e.preventDefault();
        onFollow();
      }}
    >
      {children}
    </a>
  );
}

interface RouteLinkProps extends Omit<AnchorProps, "href"> {
  route: AttorneyRoute;
  onNavigate: (route: AttorneyRoute) => void;
}

/** A link to another attorney screen. */
export function RouteLink({ route, onNavigate, ...rest }: RouteLinkProps) {
  return (
    <PortalLink
      {...rest}
      href={attorneyHref(route)}
      onFollow={() => onNavigate(route)}
    />
  );
}

/** Lets a click anywhere in a row follow its link, without hijacking controls. */
export function rowClick(open: () => void) {
  return (e: React.MouseEvent<HTMLElement>) => {
    if ((e.target as HTMLElement).closest("a, button, [role='menu']")) return;
    if (window.getSelection()?.toString()) return;
    open();
  };
}
