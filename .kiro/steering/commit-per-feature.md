# Commit per feature

- When a feature (or one task group of a spec, such as "rules" or "lobby screen") is finished and its checks pass (build, lint, and the relevant smoke or test), commit it before starting the next one, so progress is easy to track.
- One commit per finished piece, on the current feature branch. Use a Conventional Commit message that names the spec and the piece, for example `feat(lobby): match rules for create, join and start time`.
- Stage only the files of that piece by name. Never stage `.env`, `.tmp/`, `.worktrees/`, generated assets (`public/assets/`) or build output.
- Do not push unless the project owner asks.
