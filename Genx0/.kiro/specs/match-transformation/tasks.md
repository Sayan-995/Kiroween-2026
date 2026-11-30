# Implementation Plan: Transformation in the Match

Conventions: branch `feature/match-transformation`; `npx pnpm`; no change to SyncEngine packages or `assets/`; rules use integers and `ctx.time` only; commit after each task group once its checks pass.

## Tasks

- [x] 1. Rules (Match_App version 3)
  - [x] 1.1 `maxFormMs`, `formCooldownMs`, `animalForms` in rules, config and fingerprint; `form`, `formSince`, `formReadyAt` in the player; `formAt`; `transform` action; hit refused while transformed; death and respawn set the soldier
  - _Requirements: 1.1 to 1.10_
- [x] 2. Port, wire and Net_Client
  - [x] 2.1 View and rules view fields, `requestTransform`, `PoseSample.form` and `motion`, `MOTION_NAMES`, wire version 2
  - _Requirements: 3.1_
- [x] 3. Smoke checks
  - [x] 3.1 The checks of requirement 4.3
  - _Requirements: 4.3_
- [x] 4. Client
  - [x] 4.1 `GameMode` members and the loop changes in `game.ts`; offline mode keeps `local` and `formAttacks: true`
  - [x] 4.2 Match_Mode: local player feed, T by request, follow the shared form, pose fields, key hint, Form_Timer
  - [x] 4.3 Remote_Actor: form, motion and height from the pose
  - _Requirements: 2.1 to 2.7, 3.2 to 3.4, 4.1_
- [x] 5. README and browser check
  - [x] 5.1 README section; browser check of requirement 4.4; final build, lint and smoke
  - _Requirements: 4.2, 4.4_
