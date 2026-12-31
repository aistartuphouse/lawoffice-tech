"use client";

import React from "react";
import { ArrowLeft, ChevronRight } from "lucide-react";
import type { AttorneyRoute } from "@/lib/attorney/practice";
import { RouteLink } from "./RouteLink";

interface AttorneyBreadcrumbsProps {
  current: string;
  onNavigate: (route: AttorneyRoute) => void;
}

export function AttorneyBreadcrumbs({
  current,
  onNavigate,
}: AttorneyBreadcrumbsProps) {
  const cases: AttorneyRoute = { view: "cases" };
  const clients: AttorneyRoute = { view: "clients" };
  return (
    <div className="at-crumbs">
      <nav aria-label="Breadcrumb">
        <ol>
          <li className="at-crumb-root">
            <RouteLink route={cases} onNavigate={onNavigate}>
              My Cases
            </RouteLink>
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </li>
          <li>
            <RouteLink route={clients} onNavigate={onNavigate}>
              My Clients
            </RouteLink>
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </li>
          <li aria-current="page">{current}</li>
        </ol>
      </nav>
      <RouteLink route={clients} onNavigate={onNavigate} className="at-link">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Back to My Clients
      </RouteLink>
    </div>
  );
}
