"use client";

import React from "react";
import { PullToRefresh } from "./PullToRefresh";

interface MobileShellProps {
  children: React.ReactNode;
  className?: string;
  onRefresh?: () => Promise<void> | void;
  refreshDisabled?: boolean;
}

export function MobileShell({
  children,
  className = "",
  onRefresh,
  refreshDisabled = false,
}: MobileShellProps) {
  const inner = (
    <div
      className={`w-full max-w-md min-h-dvh bg-light-surface flex flex-col relative shadow-xs ${className}`}
    >
      {children}
    </div>
  );

  return (
    <div className="min-h-dvh bg-light-surface-container-low/60 flex justify-center">
      {onRefresh ? (
        <PullToRefresh
          onRefresh={onRefresh}
          disabled={refreshDisabled}
          className="w-full max-w-md min-h-dvh flex flex-col"
        >
          {inner}
        </PullToRefresh>
      ) : (
        inner
      )}
    </div>
  );
}
