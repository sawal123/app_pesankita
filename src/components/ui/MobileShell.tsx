import React from "react";

interface MobileShellProps {
  children: React.ReactNode;
  className?: string;
}

export function MobileShell({ children, className = "" }: MobileShellProps) {
  return (
    <div className="min-h-dvh bg-light-surface-container-low/60 flex justify-center">
      <div
        className={`w-full max-w-md min-h-dvh bg-light-surface flex flex-col relative shadow-xs ${className}`}
      >
        {children}
      </div>
    </div>
  );
}
