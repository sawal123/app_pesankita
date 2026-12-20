"use client";

import React, { useEffect, useRef, useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";

export interface PullToRefreshProps {
  onRefresh: () => Promise<void> | void;
  disabled?: boolean;
  children: React.ReactNode;
  className?: string;
}

const TRIGGER_THRESHOLD = 68;
const MAX_PULL = 112;
const DAMPING = 0.48;
const MIN_REFRESH_MS = 380;

function isBlockedTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(
    target.closest(
      ".leaflet-container, [data-no-pull-refresh], [role='dialog'], input, textarea, select"
    )
  );
}

function hasScrolledAncestor(
  target: EventTarget | null,
  boundary: HTMLElement
): boolean {
  let el = target instanceof HTMLElement ? target : null;
  while (el && el !== boundary) {
    if (el.scrollTop > 0) {
      const style = window.getComputedStyle(el);
      if (
        (style.overflowY === "auto" || style.overflowY === "scroll") &&
        el.scrollHeight > el.clientHeight
      ) {
        return true;
      }
    }
    el = el.parentElement;
  }
  return false;
}

export function PullToRefresh({
  onRefresh,
  disabled = false,
  children,
  className = "",
}: PullToRefreshProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const onRefreshRef = useRef(onRefresh);
  onRefreshRef.current = onRefresh;

  const disabledRef = useRef(disabled);
  disabledRef.current = disabled;

  const isRefreshingRef = useRef(false);
  const pullDistanceRef = useRef(0);

  const [pullDistance, setPullDistance] = useState(0);
  const [isPulling, setIsPulling] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    let tracking = false;
    let startX = 0;
    let startY = 0;
    let directionLocked: "vertical" | "horizontal" | null = null;

    const resetPull = () => {
      tracking = false;
      directionLocked = null;
      pullDistanceRef.current = 0;
      setIsPulling(false);
      setPullDistance(0);
    };

    const handleTouchStart = (e: TouchEvent) => {
      if (disabledRef.current || isRefreshingRef.current) return;
      if (e.touches.length !== 1) return;
      if (window.scrollY > 0) return;
      if (isBlockedTarget(e.target)) return;
      if (hasScrolledAncestor(e.target, el)) return;

      const touch = e.touches[0];
      startX = touch.clientX;
      startY = touch.clientY;
      tracking = true;
      directionLocked = null;
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (!tracking || disabledRef.current || isRefreshingRef.current) return;
      if (e.touches.length !== 1) {
        resetPull();
        return;
      }

      const touch = e.touches[0];
      const dx = touch.clientX - startX;
      const dy = touch.clientY - startY;

      if (!directionLocked) {
        if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
        if (Math.abs(dx) > Math.abs(dy) || dy <= 0) {
          tracking = false;
          return;
        }
        directionLocked = "vertical";
      }

      if (directionLocked === "vertical") {
        if (dy <= 0 || window.scrollY > 0) {
          if (pullDistanceRef.current > 0) {
            pullDistanceRef.current = 0;
            setPullDistance(0);
            setIsPulling(false);
          }
          return;
        }

        if (e.cancelable) {
          e.preventDefault();
        }

        const damped = Math.min(MAX_PULL, dy * DAMPING);
        pullDistanceRef.current = damped;
        setIsPulling(true);
        setPullDistance(damped);
      }
    };

    const handleTouchEnd = async () => {
      if (!tracking) return;
      const currentPull = pullDistanceRef.current;
      tracking = false;
      directionLocked = null;
      setIsPulling(false);

      if (currentPull >= TRIGGER_THRESHOLD && !isRefreshingRef.current) {
        isRefreshingRef.current = true;
        setIsRefreshing(true);
        pullDistanceRef.current = TRIGGER_THRESHOLD;
        setPullDistance(TRIGGER_THRESHOLD);

        const startedAt = Date.now();
        try {
          await onRefreshRef.current();
        } catch (err) {
          console.error("Gagal menyegarkan halaman:", err);
        } finally {
          const elapsed = Date.now() - startedAt;
          if (elapsed < MIN_REFRESH_MS) {
            await new Promise((resolve) =>
              setTimeout(resolve, MIN_REFRESH_MS - elapsed)
            );
          }
          isRefreshingRef.current = false;
          pullDistanceRef.current = 0;
          setIsRefreshing(false);
          setPullDistance(0);
        }
      } else {
        pullDistanceRef.current = 0;
        setPullDistance(0);
      }
    };

    el.addEventListener("touchstart", handleTouchStart, { passive: true });
    el.addEventListener("touchmove", handleTouchMove, { passive: false });
    el.addEventListener("touchend", handleTouchEnd, { passive: true });
    el.addEventListener("touchcancel", resetPull, { passive: true });

    return () => {
      el.removeEventListener("touchstart", handleTouchStart);
      el.removeEventListener("touchmove", handleTouchMove);
      el.removeEventListener("touchend", handleTouchEnd);
      el.removeEventListener("touchcancel", resetPull);
    };
  }, []);

  const progress = Math.min(1, pullDistance / TRIGGER_THRESHOLD);
  const isReady = pullDistance >= TRIGGER_THRESHOLD;
  const visible = isRefreshing || pullDistance > 6;
  const translateY = isRefreshing
    ? 16
    : visible
      ? Math.max(-28, pullDistance - 44)
      : -56;

  return (
    <div
      ref={containerRef}
      className={`overscroll-y-contain ${className}`}
    >
      {/* Floating Pull-to-Refresh Indicator */}
      <div
        aria-live="polite"
        aria-hidden={!visible}
        className={`fixed top-0 left-1/2 z-50 pointer-events-none ${
          isPulling ? "" : "transition-all duration-200 ease-out"
        }`}
        style={{
          transform: `translate(-50%, ${translateY}px)`,
          opacity: isRefreshing ? 1 : visible ? Math.min(1, progress * 1.25) : 0,
        }}
      >
        <div
          className={`inline-flex items-center gap-2 rounded-full px-3.5 py-2 border shadow-md backdrop-blur-xs ${
            isRefreshing || isReady
              ? "bg-ink text-on-ink border-ink"
              : "bg-light-surface text-light-on-surface border-light-outline-variant"
          }`}
        >
          {isRefreshing ? (
            <Loader2 className="w-4 h-4 animate-spin text-brand-gold shrink-0" />
          ) : (
            <RefreshCw
              className={`w-4 h-4 shrink-0 transition-colors ${
                isReady ? "text-brand-gold" : "text-light-on-surface-variant"
              }`}
              style={{
                transform: `rotate(${Math.round(progress * 180)}deg)`,
              }}
            />
          )}
          <span className="font-label text-label-sm whitespace-nowrap">
            {isRefreshing
              ? "Memperbarui..."
              : isReady
                ? "Lepas untuk segarkan"
                : "Tarik untuk segarkan"}
          </span>
        </div>
      </div>

      {children}
    </div>
  );
}
