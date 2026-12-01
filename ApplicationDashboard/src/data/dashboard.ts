export interface CarouselSlide {
  readonly id: string;
  readonly step: string;
  readonly tabLabel: string;
  readonly badge: string;
  readonly title: string;
  readonly summary: string;
  readonly points: readonly string[];
  readonly codeHint: string;
  readonly image: string;
  readonly imageAlt: string;
  readonly objectFit?: "cover" | "contain";
}

export interface ShowcaseApp {
  readonly id: string;
  readonly name: string;
  readonly url: string;
  readonly badge: string;
  readonly accent: "cyan" | "amber";
  readonly tagline: string;
  readonly description: string;
  readonly image: string;
  readonly imageAlt: string;
  readonly specs: readonly { readonly label: string; readonly value: string }[];
  readonly highlights: readonly string[];
  readonly ctaLabel: string;
}

export const VIDEO_DEMO = {
  youtubeId: "P30ILzDYK1E",
  watchUrl: "https://www.youtube.com/watch?v=P30ILzDYK1E",
  poster: "/images/yt-hero.jpg",
  title: "Kiroween 2026 — From Whiteboard to Game with SyncEngine",
} as const;

export const SYNCENGINE_SLIDES: readonly CarouselSlide[] = [
  {
    id: "template",
    step: "01",
    tabLabel: "Lean Core Template",
    badge: "Skeleton",
    title: "A Skeleton Small Enough to Read in an Afternoon",
    summary:
      "SyncEngine is a skeleton code template, not a framework. The whole foundation is one core with a handful of concepts: rooms, a log, actions, and roles. Everything an app needs is in the template; everything app-specific is deliberately left out for you to write.",
    points: [
      "An app is nothing but a pure AppDefinition: initialState, validate, and apply — no sockets, no storage, no framework magic.",
      "The core API is intentionally small so a new contributor can hold the entire architecture in their head.",
      "Same template, zero core edits, produced both a whiteboard and an FPS — the point of a skeleton is that it never needs to change.",
    ],
    codeHint: "AppDefinition<S, A> -> { initialState, validate, apply }",
    image: "/images/yt-syncengine.jpg",
    imageAlt: "SyncEngine — Build Without the Complexity slide from the Kiroween 2026 demo video",
    objectFit: "cover",
  },
  {
    id: "hash-log",
    step: "02",
    tabLabel: "Clear Event Log",
    badge: "Clarity",
    title: "One Simple Idea Carries the Whole Template",
    summary:
      "Instead of a web of features, SyncEngine is organized around a single readable mechanism: an append-only, hash-chained action log. State is just the log replayed. Once you understand that one sentence, you understand the template.",
    points: [
      "Deterministic by design: rules use ctx.time and ctx.rng, never wall clocks or Math.random.",
      "Integer-only math and canonical JSON keep every runtime replaying to identical state.",
      "Because the core is one clear pattern, adding a use case means writing rules — not learning a framework.",
    ],
    codeHint: "hash = SHA256(canon({ signedAction, prevHash, seq, time }))",
    image: "/images/yt-architecture.jpg",
    imageAlt: "Exploded 3D SyncEngine stack with Kiro mascot from the Kiroween 2026 video",
    objectFit: "cover",
  },
  {
    id: "time-travel",
    step: "03",
    tabLabel: "Flex Built-In",
    badge: "Reuse",
    title: "Flexibility You Get Free, Without Writing It Twice",
    summary:
      "Because every app is expressed as pure rules over the log, the skeleton hands time travel, audit, and conflict resolution to any use case that wants them — a whiteboard's history scrubber or a match replay, same core, different rules.",
    points: [
      "StateReconstructor.at(seq) loads the nearest snapshot and replays only the tail entries.",
      "BlameIndex records per-path diffs so any app can answer 'who changed this, and when?'.",
      "Restoring an earlier state is itself a logged action — the template's invariants survive every use case.",
    ],
    codeHint: "Server.stateAt(roomId, seq) + BlameIndex.changedSince(baseSeq)",
    image: "/images/yt-hero.jpg",
    imageAlt: "From Whiteboard to Game — All with SyncEngine overview visual",
    objectFit: "cover",
  },
  {
    id: "dual-lane",
    step: "04",
    tabLabel: "Two Traffic Lanes",
    badge: "Adaptable",
    title: "Durable Where It Must Be, Fast Where It Should Be",
    summary:
      "Use cases differ wildly in traffic, so the skeleton splits sync into two lanes apps can mix freely: a durable logged lane for anything that changes truth, and an unlogged ephemeral lane for presence and 20 Hz movement. A drawing tool leans on the first; an FPS leans on the second.",
    points: [
      "Middleware enforces schema shape, role permissions, rate limits, and idempotency before apply() — same checks for every app.",
      "EphemeralHub relays live cursors, drag previews, and FPS positions without polluting the log.",
      "Per-connection backpressure protects rooms from slow consumers without stalling other peers.",
    ],
    codeHint: "sendAction() -> Mailbox -> Log  |  sendEphemeral() -> Fast Broadcast",
    image: "/images/flow.svg",
    imageAlt: "SyncEngine sequence diagram comparing fast ephemeral broadcast and logged action flow",
    objectFit: "contain",
  },
  {
    id: "verification",
    step: "05",
    tabLabel: "Pluggable Seams",
    badge: "Ports & Adapters",
    title: "Lean by Default, Extensible by Design",
    summary:
      "The template ships with only what every use case needs; everything heavier is a seam. Transport, storage, and room leases are pluggable ports, and signing, prediction, or anchoring bolt on only when a use case calls for them.",
    points: [
      "VerifyPipeline lets any exported room log be audited offline — trust nothing, replay everything.",
      "Hexagonal ports keep the core free of transport and storage assumptions, so new deployment targets slot in.",
      "Optional modules add Ed25519 signing, seed commits, anchoring, and optimistic client prediction.",
    ],
    codeHint: "verifyLog(exportStream) -> { ok: true } | { failedAtSeq, step, reason }",
    image: "/images/yt-genx0-forms.jpg",
    imageAlt: "Genx0 multiplayer Eagle, Kong, and Snake transformation gameplay from the demo video",
    objectFit: "cover",
  },
  {
    id: "versatility",
    step: "06",
    tabLabel: "Two-App Proof",
    badge: "Versatility",
    title: "The Versatility Test: Two Distinct Apps, Zero Core Changes",
    summary:
      "A skeleton is only proven when unrelated use cases stand on it. Below, the same unmodified core powers a collaborative diagramming tool and a 16-player 3D battle royale — different domains, different traffic, same foundation. That is the category brief, demonstrated.",
    points: [
      "AeroBoard: ~700 lines of rules for collaborative geometry, history, and presence.",
      "Genx0: ~1,200 lines of rules for combat, physics-driven transformations, and matches.",
      "Neither app touched the core: versatility measured by what the template didn't need to become.",
    ],
    codeHint: "core untouched: whiteboard.rules + fps.rules -> same SyncEngine",
    image: "/images/yt-genx0-forms.jpg",
    imageAlt: "Genx0 multiplayer Eagle, Kong, and Snake transformation gameplay from the demo video",
    objectFit: "cover",
  },
];

export const APPLICATIONS: readonly ShowcaseApp[] = [
  {
    id: "aeroboard",
    name: "AeroBoard",
    url: "https://aeroboard.pages.dev/",
    badge: "Collaborative Whiteboard",
    accent: "cyan",
    tagline: "Diagram editor with time travel, per-shape blame & Air Mode hand tracking",
    description:
      "Built entirely on the unmodified skeleton: pure rules over the shared log drive real-time drawing, history scrubbing, and per-shape blame, with Air Mode hand tracking as a browser-only UI layer. Proof the template bends to a precision collaborative tool.",
    image: "/images/aeroboard.gif",
    imageAlt: "Animated demo of AeroBoard collaborative drawing and hand-gesture Air Mode",
    specs: [
      { label: "Domain Rules", value: "~700 lines" },
      { label: "UI & Tracking", value: "React · SVG · MediaPipe" },
      { label: "Access Roles", value: "Host · Editor · Viewer" },
    ],
    highlights: [
      "Live peer cursors, drag previews & shape claims that prevent simultaneous overwrite",
      "History scrubber with non-destructive restore and per-shape change history",
      "Air Mode (Alt+A) webcam gesture drawing running 100% locally in the browser",
      "Invite-link role enforcement validated server-side before every logged action",
    ],
    ctaLabel: "Launch AeroBoard",
  },
  {
    id: "genx0",
    name: "Genx0",
    url: "https://genx0.pages.dev/",
    badge: "Multiplayer 3D FPS",
    accent: "amber",
    tagline: "16-player battle royale where soldiers transform into Eagle, Snake & Kong",
    description:
      "Also built on the unmodified skeleton, in a completely different direction: combat, respawns, and transformations run as logged actions, while 20 Hz movement rides the ephemeral lane. Proof the same template absorbs a high-intensity real-time game.",
    image: "/images/yt-genx0-forms.jpg",
    imageAlt: "Genx0 Eagle, Kong, and Snake transformations from the Kiroween 2026 demo video",
    specs: [
      { label: "Domain Rules", value: "~1,200 lines" },
      { label: "Engine & Physics", value: "Three.js · Rapier" },
      { label: "Match Scale", value: "Up to 16 players" },
    ],
    highlights: [
      "Hits, damage, respawns, pickups & transformations recorded in the hash-chained log",
      "Deterministic integer math and seeded RNG allow client prediction to match the server",
      "20 Hz player movement and aim synced over SyncEngine's unlogged ephemeral channel",
      "Includes 6-character room codes, live leaderboard, and offline NPC practice mode",
    ],
    ctaLabel: "Play Genx0",
  },
];
