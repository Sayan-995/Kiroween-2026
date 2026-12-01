"use client";

import { useCallback, useEffect, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  Terminal,
} from "lucide-react";
import { SYNCENGINE_SLIDES } from "@/data/dashboard";

const AUTO_ADVANCE_MS = 6500;

export function SyncEngineCarousel() {
  const [activeIndex, setActiveIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);

  const slideCount = SYNCENGINE_SLIDES.length;
  const slide = SYNCENGINE_SLIDES[activeIndex];

  const goTo = useCallback(
    (index: number) => {
      setActiveIndex(((index % slideCount) + slideCount) % slideCount);
    },
    [slideCount],
  );

  const goNext = useCallback(() => {
    setActiveIndex((prev) => (prev + 1) % slideCount);
  }, [slideCount]);

  const goPrev = useCallback(() => {
    setActiveIndex((prev) => (prev - 1 + slideCount) % slideCount);
  }, [slideCount]);

  useEffect(() => {
    if (!isPlaying) return;
    const timer = window.setInterval(goNext, AUTO_ADVANCE_MS);
    return () => window.clearInterval(timer);
  }, [isPlaying, goNext]);

  return (
    <section
      id="syncengine"
      aria-label="SyncEngine architecture carousel"
      className="relative"
      onKeyDown={(e) => {
        if (e.key === "ArrowRight") {
          setIsPlaying(false);
          goNext();
        } else if (e.key === "ArrowLeft") {
          setIsPlaying(false);
          goPrev();
        }
      }}
    >
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#a78bfa]">
            Skeleton Crew Submission
          </p>
          <h2 className="mt-1.5 text-2xl font-bold tracking-tight text-white sm:text-3xl">
            Inside the Skeleton
          </h2>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setIsPlaying((p) => !p)}
            className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-white/30 hover:bg-white/10"
            aria-label={isPlaying ? "Pause carousel" : "Play carousel"}
          >
            {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            {isPlaying ? "Auto-play on" : "Paused"}
          </button>
          <button
            type="button"
            onClick={() => {
              setIsPlaying(false);
              goPrev();
            }}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/15 bg-white/5 text-zinc-200 transition hover:border-white/30 hover:bg-white/10"
            aria-label="Previous slide"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              setIsPlaying(false);
              goNext();
            }}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/15 bg-white/5 text-zinc-200 transition hover:border-white/30 hover:bg-white/10"
            aria-label="Next slide"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Chapter selector tabs */}
      <div
        role="tablist"
        aria-label="SyncEngine topics"
        className="mb-5 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6"
      >
        {SYNCENGINE_SLIDES.map((item, idx) => {
          const active = idx === activeIndex;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                setIsPlaying(false);
                goTo(idx);
              }}
              className={`group flex items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-left transition ${
                active
                  ? "border-[#8747ff]/70 bg-[#8747ff]/15 text-white shadow-[0_0_24px_-6px_rgba(135,71,255,0.6)]"
                  : "border-white/10 bg-[#0f111c]/80 text-zinc-400 hover:border-white/20 hover:text-zinc-200"
              }`}
            >
              <span
                className={`font-mono text-xs font-semibold ${
                  active ? "text-[#c4b5fd]" : "text-zinc-500 group-hover:text-zinc-300"
                }`}
              >
                {item.step}
              </span>
              <span className="truncate text-xs font-medium sm:text-sm">
                {item.tabLabel}
              </span>
            </button>
          );
        })}
      </div>

      {/* Main carousel stage */}
      <div className="overflow-hidden rounded-2xl border border-white/12 bg-[#0f111c]/90 shadow-2xl shadow-black/50 backdrop-blur-md">
        <div className="grid lg:grid-cols-12">
          {/* Visual panel */}
          <div className="relative flex aspect-video items-center justify-center overflow-hidden bg-[#18181b] lg:col-span-7 lg:aspect-auto lg:min-h-[400px]">
            <img
              key={slide.id}
              src={slide.image}
              alt={slide.imageAlt}
              className={`h-full w-full transition-opacity duration-300 ${
                slide.objectFit === "contain"
                  ? "object-contain p-4"
                  : "object-cover"
              }`}
            />
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#07080f]/80 via-transparent to-transparent" />
            <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between gap-2">
              <span className="rounded-full border border-white/15 bg-black/65 px-3 py-1 font-mono text-[11px] text-zinc-200 backdrop-blur-sm">
                {slide.step} / 0{slideCount} · {slide.badge}
              </span>
              <span className="hidden rounded-full border border-white/10 bg-black/55 px-2.5 py-1 text-[11px] text-zinc-300 backdrop-blur-sm sm:inline-block">
                Use ← / → keys to navigate
              </span>
            </div>
          </div>

          {/* Elaboration panel */}
          <div className="flex flex-col justify-between p-6 sm:p-8 lg:col-span-5">
            <div>
              <div className="inline-flex items-center gap-2 rounded-full border border-[#8747ff]/40 bg-[#8747ff]/15 px-3 py-1 text-xs font-medium text-[#d8b4fe]">
                {slide.badge}
              </div>

              <h3 className="mt-4 text-xl font-bold leading-snug text-white sm:text-2xl">
                {slide.title}
              </h3>

              <p className="mt-3 text-sm leading-relaxed text-zinc-300">
                {slide.summary}
              </p>

              <ul className="mt-5 space-y-2.5">
                {slide.points.map((point) => (
                  <li
                    key={point}
                    className="flex items-start gap-2.5 text-sm leading-relaxed text-zinc-200"
                  >
                    <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[#38bdf8]" />
                    <span>{point}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="mt-6">
              <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-black/40 px-3.5 py-2.5 font-mono text-xs text-[#93c5fd]">
                <Terminal className="h-3.5 w-3.5 shrink-0 text-[#8747ff]" />
                <span className="truncate">{slide.codeHint}</span>
              </div>

              {/* Progress indicator dots */}
              <div className="mt-5 flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  {SYNCENGINE_SLIDES.map((item, idx) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setIsPlaying(false);
                        goTo(idx);
                      }}
                      aria-label={`Go to slide ${idx + 1}: ${item.tabLabel}`}
                      className={`h-1.5 rounded-full transition-all ${
                        idx === activeIndex
                          ? "w-8 bg-[#8747ff]"
                          : "w-2.5 bg-white/20 hover:bg-white/40"
                      }`}
                    />
                  ))}
                </div>
                <span className="font-mono text-xs text-zinc-400">
                  {slide.tabLabel}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
