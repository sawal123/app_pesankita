"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { HeroSlide } from "@/types/database";

const ROTATE_MS = 5000;
const DRAG_THRESHOLD_PX = 50;

export function HeroSlider({ slides }: { slides: HeroSlide[] }) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [dragOffset, setDragOffset] = useState(0);
  const dragStartX = useRef<number | null>(null);
  const dragMoved = useRef(false);

  const count = slides.length;
  const activeIndex = count === 0 ? 0 : Math.min(index, count - 1);

  useEffect(() => {
    if (count <= 1 || paused) return;
    const id = window.setInterval(() => {
      setIndex((current) => (current + 1) % count);
    }, ROTATE_MS);
    return () => window.clearInterval(id);
  }, [count, paused]);

  if (count === 0) return null;

  const goTo = (next: number) => {
    setIndex(((next % count) + count) % count);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    dragStartX.current = e.clientX;
    dragMoved.current = false;
    setDragging(true);
    setPaused(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragStartX.current === null) return;
    const delta = e.clientX - dragStartX.current;
    if (Math.abs(delta) > 6) dragMoved.current = true;
    setDragOffset(delta);
  };

  const handlePointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragStartX.current === null) return;
    const delta = e.clientX - dragStartX.current;
    dragStartX.current = null;
    setDragging(false);
    setDragOffset(0);
    setPaused(false);

    if (delta <= -DRAG_THRESHOLD_PX) goTo(activeIndex + 1);
    else if (delta >= DRAG_THRESHOLD_PX) goTo(activeIndex - 1);

    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  return (
    <div className="relative rounded-xl overflow-hidden bg-ink select-none">
      <div
        className={`flex ${
          dragging ? "" : "transition-transform duration-500 ease-out"
        }`}
        style={{
          transform: `translateX(calc(-${activeIndex * 100}% + ${dragOffset}px))`,
          touchAction: "pan-y",
        }}
        role="group"
        aria-roledescription="carousel"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
      >
        {slides.map((slide) => {
          const image = (
            <img
              src={slide.image_url}
              alt={slide.name}
              className="w-full h-40 object-cover pointer-events-none"
              loading="lazy"
              draggable={false}
            />
          );

          return (
            <div key={slide.id} className="w-full shrink-0">
              {slide.link_url ? (
                <Link
                  href={slide.link_url}
                  aria-label={slide.name}
                  draggable={false}
                  onClick={(e) => {
                    if (dragMoved.current) e.preventDefault();
                  }}
                >
                  {image}
                </Link>
              ) : (
                image
              )}
            </div>
          );
        })}
      </div>

      {count > 1 ? (
        <>
          <div className="absolute bottom-2 left-1/2 -translate-x-1/2 flex items-center gap-1.5">
            {slides.map((slide, i) => (
              <button
                key={slide.id}
                type="button"
                aria-label={`Slide ${i + 1}: ${slide.name}`}
                aria-current={i === activeIndex}
                onClick={() => goTo(i)}
                className={`h-1.5 rounded-full transition-all cursor-pointer ${
                  i === activeIndex ? "w-5 bg-brand-gold" : "w-1.5 bg-white/60"
                }`}
              />
            ))}
          </div>
          <span className="absolute top-2 right-2 rounded-full bg-ink/60 text-on-ink px-2 py-0.5 font-body text-[10px] tabular-nums pointer-events-none">
            {activeIndex + 1}/{count}
          </span>
        </>
      ) : null}
    </div>
  );
}
