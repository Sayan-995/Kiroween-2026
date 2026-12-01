import { ArrowUpRight, CheckCircle2, Gamepad2, PenTool } from "lucide-react";
import { APPLICATIONS } from "@/data/dashboard";

const ACCENT_STYLES = {
  cyan: {
    pill: "border-sky-400/40 bg-sky-400/15 text-sky-300",
    glow: "hover:border-sky-400/50 hover:shadow-[0_0_40px_-12px_rgba(56,189,248,0.45)]",
    button:
      "bg-sky-400 text-slate-950 hover:bg-sky-300 focus-visible:outline-sky-300",
    bullet: "text-sky-400",
  },
  amber: {
    pill: "border-amber-400/40 bg-amber-400/15 text-amber-300",
    glow: "hover:border-amber-400/50 hover:shadow-[0_0_40px_-12px_rgba(250,204,21,0.4)]",
    button:
      "bg-amber-400 text-slate-950 hover:bg-amber-300 focus-visible:outline-amber-300",
    bullet: "text-amber-400",
  },
} as const;

export function AppShowcase() {
  return (
    <section id="applications" aria-label="Live applications built on SyncEngine">
      <div className="mb-6 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#38bdf8]">
            Two Distinct Apps · One Unchanged Core
          </p>
          <h2 className="mt-1.5 text-2xl font-bold tracking-tight text-white sm:text-3xl">
            The Versatility Proof
          </h2>
        </div>
        <p className="max-w-md text-sm text-zinc-400">
          A diagramming tool and a first-person shooter: two use cases with
          nothing in common except the skeleton they stand on. No core edits
          were made for either — only rules and UI.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {APPLICATIONS.map((app) => {
          const styles = ACCENT_STYLES[app.accent];
          const Icon = app.id === "aeroboard" ? PenTool : Gamepad2;
          return (
            <article
              key={app.id}
              className={`flex flex-col overflow-hidden rounded-2xl border border-white/12 bg-[#0f111c]/90 transition duration-300 ${styles.glow}`}
            >
              {/* Visual preview */}
              <div className="relative aspect-video overflow-hidden border-b border-white/10 bg-black">
                <img
                  src={app.image}
                  alt={app.imageAlt}
                  className="h-full w-full object-cover"
                />
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0f111c] via-transparent to-black/25" />
                <div className="absolute left-4 top-4 flex items-center gap-2">
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold backdrop-blur-md ${styles.pill}`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {app.badge}
                  </span>
                </div>
                <div className="absolute bottom-3 right-4 rounded-full border border-white/15 bg-black/70 px-2.5 py-1 font-mono text-[11px] text-zinc-300 backdrop-blur-sm">
                  {new URL(app.url).host}
                </div>
              </div>

              {/* Card body */}
              <div className="flex flex-1 flex-col justify-between p-6 sm:p-7">
                <div>
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <h3 className="text-2xl font-bold tracking-tight text-white">
                        {app.name}
                      </h3>
                      <p className="mt-1 text-sm font-medium text-zinc-300">
                        {app.tagline}
                      </p>
                    </div>
                  </div>

                  <p className="mt-4 text-sm leading-relaxed text-zinc-400">
                    {app.description}
                  </p>

                  {/* Compact spec grid */}
                  <dl className="mt-5 grid grid-cols-3 gap-2.5">
                    {app.specs.map((spec) => (
                      <div
                        key={spec.label}
                        className="rounded-xl border border-white/8 bg-white/[0.03] px-3 py-2.5"
                      >
                        <dt className="text-[11px] font-medium text-zinc-400">
                          {spec.label}
                        </dt>
                        <dd className="mt-0.5 truncate text-xs font-semibold text-zinc-100">
                          {spec.value}
                        </dd>
                      </div>
                    ))}
                  </dl>

                  {/* Feature highlights */}
                  <ul className="mt-5 space-y-2">
                    {app.highlights.map((item) => (
                      <li
                        key={item}
                        className="flex items-start gap-2.5 text-sm text-zinc-300"
                      >
                        <CheckCircle2
                          className={`mt-0.5 h-4 w-4 shrink-0 ${styles.bullet}`}
                        />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                {/* Launch CTA */}
                <div className="mt-7 flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-5">
                  <a
                    href={app.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 ${styles.button}`}
                  >
                    {app.ctaLabel}
                    <ArrowUpRight className="h-4 w-4" />
                  </a>
                  <a
                    href={app.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-mono text-xs text-zinc-400 underline-offset-4 hover:text-zinc-200 hover:underline"
                  >
                    {app.url}
                  </a>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
