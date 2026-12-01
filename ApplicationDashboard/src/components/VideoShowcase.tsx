"use client";

import { useState } from "react";
import { ExternalLink, Play } from "lucide-react";
import { VIDEO_DEMO } from "@/data/dashboard";

export function VideoShowcase() {
  const [playing, setPlaying] = useState(false);

  return (
    <section id="demo-video" aria-label="Kiroween 2026 demo video">
      <div className="mb-6 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#a78bfa]">
            Video Walkthrough
          </p>
          <h2 className="mt-1.5 text-2xl font-bold tracking-tight text-white sm:text-3xl">
            Watch SyncEngine in Action
          </h2>
        </div>

        <a
          href={VIDEO_DEMO.watchUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-zinc-300 transition hover:text-white"
        >
          Open on YouTube
          <ExternalLink className="h-4 w-4" />
        </a>
      </div>

      <div className="overflow-hidden rounded-2xl border border-white/12 bg-[#0f111c] shadow-2xl shadow-black/50">
        <div className="relative aspect-video w-full bg-black">
          {playing ? (
            <iframe
              className="h-full w-full"
              src={`https://www.youtube-nocookie.com/embed/${VIDEO_DEMO.youtubeId}?autoplay=1&rel=0`}
              title={VIDEO_DEMO.title}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
              allowFullScreen
            />
          ) : (
            <button
              type="button"
              onClick={() => setPlaying(true)}
              className="group relative block h-full w-full text-left"
              aria-label={`Play ${VIDEO_DEMO.title}`}
            >
              <img
                src={VIDEO_DEMO.poster}
                alt={VIDEO_DEMO.title}
                className="h-full w-full object-cover transition duration-500 group-hover:scale-[1.02]"
              />
              <div className="absolute inset-0 bg-black/30 transition group-hover:bg-black/20" />
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3">
                <span className="flex h-16 w-16 items-center justify-center rounded-full border border-white/30 bg-[#8747ff] text-white shadow-[0_0_40px_rgba(135,71,255,0.8)] transition duration-200 group-hover:scale-110">
                  <Play className="ml-1 h-7 w-7 fill-current" />
                </span>
                <span className="rounded-full border border-white/15 bg-black/75 px-4 py-1.5 text-xs font-semibold text-white backdrop-blur-md">
                  Play Kiroween 2026 Demo (4:56)
                </span>
              </div>
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
