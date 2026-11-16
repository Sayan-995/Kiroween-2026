# M1: Complete the playable Last Tide vertical slice

Work only in this repository and branch. Read `game2/docs/AUTONOMOUS-GAME-BUILD-ARCHITECTURE.md`, especially sections 1–5, 10–14 and 18, then read `game2/.agents/tasks/last-tide-progress.md` and directly affected contracts/source files.

Continue the existing `mod-match-simple` and `mod-puzzle-tidal` checkpoint. Deliver one playable deterministic loop using existing assets:

1. Start at Shipwreck Cove with a configurable 15-minute tick deadline.
2. Discover at least two Tidal Shrine clues.
3. Interpret and enter an ordered three-symbol solution.
4. A wrong order triggers a warned, recoverable hazard and resets safely.
5. Correct order opens the shrine and grants the Astrolabe.
6. Returning the Astrolabe to Shipwreck Cove wins.
7. Reaching the deadline fails once.
8. Journal/HUD derive from accepted events and show objective, clues, timer, prompts and outcome.
9. Invalid, stale and terminal commands append no events.

Use instance-scoped injected state and existing bridge/client patterns. Do not implement M2+, multiplayer, wildlife, rival AI, generated assets or unrelated refactors.

Limits: one coding pass; one repair only after deterministic failure; no review loop; at most 12 changed implementation files beyond the checkpoint. Never read `.env`, AWS, SSH, Kiro or GitHub credentials. Do not merge, push, deploy, delete branches or modify cloud resources.

Run targeted tests first, then the relevant package tests, typecheck/build and lint once. Existing unrelated baseline failures must be reported, not repaired. Update `last-tide-progress.md` with files, commands, evidence and blockers. Stop when acceptance passes or after the single repair.
