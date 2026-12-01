import { ArrowUpRight, Layers, PlayCircle, Sparkles } from "lucide-react";
import { AppShowcase } from "@/components/AppShowcase";
import { SyncEngineCarousel } from "@/components/SyncEngineCarousel";
import { VideoShowcase } from "@/components/VideoShowcase";
import { VIDEO_DEMO } from "@/data/dashboard";

export default function HomePage() {
  return (
    <div className="relative min-h-screen bg-[#07080f] text-zinc-100">
      {/* Ambient radial lighting */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 overflow-hidden"
      >
        <div className="bg-grid-pattern absolute inset-0 opacity-60" />
        <div className="absolute -top-48 left-1/2 h-[420px] w-[760px] -translate-x-1/2 rounded-full bg-[#8747ff]/20 blur-[140px]" />
        <div className="absolute top-[38%] -left-40 h-[320px] w-[420px] rounded-full bg-sky-500/10 blur-[120px]" />
        <div className="absolute top-[52%] -right-40 h-[320px] w-[420px] rounded-full bg-amber-400/10 blur-[120px]" />
      </div>

      {/* Top navigation bar */}
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#07080f]/80 backdrop-blur-xl">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3.5 sm:px-6">
          <a href="#" className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#8747ff] text-white shadow-[0_0_20px_rgba(135,71,255,0.6)]">
              <Layers className="h-4 w-4" />
            </span>
            <span className="text-sm font-bold tracking-tight text-white sm:text-base">
              SyncEngine
            </span>
            <span className="hidden rounded-full border border-white/15 bg-white/5 px-2 py-0.5 text-[11px] font-medium text-zinc-300 sm:inline-block">
              Application Dashboard
            </span>
          </a>

          <nav className="flex items-center gap-2 sm:gap-4">
            <a
              href="#syncengine"
              className="hidden text-xs font-medium text-zinc-300 transition hover:text-white sm:inline-block sm:text-sm"
            >
              Architecture
            </a>
            <a
              href="#applications"
              className="hidden text-xs font-medium text-zinc-300 transition hover:text-white sm:inline-block sm:text-sm"
            >
              Apps
            </a>
            <a
              href="#demo-video"
              className="hidden text-xs font-medium text-zinc-300 transition hover:text-white sm:inline-block sm:text-sm"
            >
              Demo Video
            </a>
            <a
              href="https://aeroboard.pages.dev/"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-lg border border-sky-400/35 bg-sky-400/15 px-3 py-1.5 text-xs font-semibold text-sky-200 transition hover:bg-sky-400/25"
            >
              AeroBoard
              <ArrowUpRight className="h-3.5 w-3.5" />
            </a>
            <a
              href="https://genx0.pages.dev/"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-lg border border-amber-400/35 bg-amber-400/15 px-3 py-1.5 text-xs font-semibold text-amber-200 transition hover:bg-amber-400/25"
            >
              Genx0
              <ArrowUpRight className="h-3.5 w-3.5" />
            </a>
          </nav>
        </div>
      </header>

      <main className="relative z-10 mx-auto max-w-6xl space-y-20 px-4 py-12 sm:px-6 sm:py-16">
        {/* Hero */}
        <section className="grid items-center gap-10 lg:grid-cols-12">
          <div className="lg:col-span-6">
            <div className="inline-flex items-center gap-2 rounded-full border border-[#8747ff]/40 bg-[#8747ff]/15 px-3.5 py-1 text-xs font-semibold text-[#d8b4fe]">
              <Sparkles className="h-3.5 w-3.5" />
              Kiroween 2026 · Skeleton Crew
            </div>

            <h1 className="mt-5 text-4xl font-extrabold tracking-tight text-white sm:text-5xl">
              One lean skeleton.{" "}
              <span className="bg-gradient-to-r from-[#a78bfa] via-[#38bdf8] to-[#facc15] bg-clip-text text-transparent">
                Two wildly different apps.
              </span>
            </h1>

            <p className="mt-4 text-base leading-relaxed text-zinc-300 sm:text-lg">
              SyncEngine is a skeleton code template — small enough to read in
              an afternoon, flexible enough to stand up a collaborative
              whiteboard and a 16-player battle royale without touching the
              core. Write your rules; the foundation handles sync, rooms, and
              history for any use case.
            </p>

            <div className="mt-7 flex flex-wrap gap-3">
              <a
                href="https://aeroboard.pages.dev/"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-xl bg-sky-400 px-5 py-3 text-sm font-semibold text-slate-950 transition hover:bg-sky-300"
              >
                Open AeroBoard
                <ArrowUpRight className="h-4 w-4" />
              </a>
              <a
                href="https://genx0.pages.dev/"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-xl bg-amber-400 px-5 py-3 text-sm font-semibold text-slate-950 transition hover:bg-amber-300"
              >
                Play Genx0
                <ArrowUpRight className="h-4 w-4" />
              </a>
              <a
                href="#demo-video"
                className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-5 py-3 text-sm font-semibold text-white transition hover:border-white/30 hover:bg-white/10"
              >
                <PlayCircle className="h-4 w-4 text-[#a78bfa]" />
                Watch Demo
              </a>
            </div>
          </div>

          <div className="lg:col-span-6">
            <a
              href={VIDEO_DEMO.watchUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="group relative block overflow-hidden rounded-2xl border border-white/15 bg-[#0f111c] shadow-[0_25px_60px_-15px_rgba(135,71,255,0.35)]"
            >
              <img
                src="/images/yt-hero.jpg"
                alt="From Whiteboard to Game... All with SyncEngine"
                className="aspect-video w-full object-cover transition duration-500 group-hover:scale-[1.02]"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent opacity-80" />
              <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between text-xs text-zinc-200">
                <span className="rounded-full border border-white/15 bg-black/70 px-3 py-1 font-medium backdrop-blur-sm">
                  SyncEngine · AeroBoard + Genx0
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-[#8747ff]/90 px-3 py-1 font-semibold text-white">
                  YouTube Demo
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </span>
              </div>
            </a>
          </div>
        </section>

        {/* SyncEngine Carousel */}
        <SyncEngineCarousel />

        {/* Two Live Applications */}
        <AppShowcase />
        {/* Video Walkthrough */}
        <VideoShowcase />
      </main>

      <footer className="relative z-10 border-t border-white/10 bg-[#07080f]/80 py-8">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-4 text-xs text-zinc-400 sm:flex-row sm:px-6">
          <p>
            SyncEngine Application Dashboard · Built for Kiroween 2026 (Skeleton
            Crew)
          </p>
          <div className="flex items-center gap-5">
            <a
              href="https://aeroboard.pages.dev/"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-sky-300"
            >
              aeroboard.pages.dev
            </a>
            <a
              href="https://genx0.pages.dev/"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-amber-300"
            >
              genx0.pages.dev
            </a>
            <a
              href={VIDEO_DEMO.watchUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-[#c4b5fd]"
            >
              YouTube Video
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
