---
name: feature-slice
description: Break an approved feature design into small, coherent, ordered slices that can each be understood, built and tested on their own. Use when the user invokes /feature-slice, or says they want to split a feature or plan into slices, steps, milestones or phases for implementation. Make sure to use this after a design is chosen and before implementing anything.
---

# Feature Slice (turn the chosen design into learnable steps)

Take the chosen design and cut it into slices the user can understand one at a
time. **Do not write or edit implementation code in this skill.**

## Setup
- Read the design doc (`docs/plans/<feature-name>-design.md` if it exists). If no
  design exists, ask the user to run `/feature-design` first or to paste the
  design/plan they want sliced.
- Skim the relevant code (read-only) so the slices match real files and patterns.

## Slicing principles
- **Small enough to understand in one sitting**: one layer or one behaviour, with
  a diff the user can realistically read and explain.
- **Coherent**: each slice has a single clear purpose; nothing unrelated is bundled in.
- **Independently verifiable**: each slice ends with something testable or
  observable (a unit test, a script, a curl call, a visible UI state), so the
  user can see it works before moving on.
- **Ordered by dependency**: later slices build on earlier ones. Put the riskiest or
  most conceptually central slice early when possible, so surprises show up sooner.
- **Prefer thin vertical slices** (a tiny end-to-end behaviour) over purely
  horizontal layers when it keeps each step meaningful; use layers (data model,
  core logic, API, UI) when that is clearer. Say which approach you chose and why.
- Avoid huge slices. If one is too big, split it. Avoid trivial slices; merge them.

## Output
1. **Overview**: the slice list with a one-line summary each, and a small
   dependency diagram (ASCII or mermaid) showing the order.
2. **Per slice**, use this template:
   - **Slice N: name**
   - **Goal**: one sentence
   - **Scope**: what is added or changed, and what is explicitly NOT included
   - **Depends on**: earlier slices or existing code
   - **Files/functions likely involved**
   - **Core part**: the key concept or logic worth the user's focus
   - **Done when**: the concrete test or observable behaviour
   - **Size**: small / medium (if large, split it)
3. **Open risks** that could force the slices to change.
4. **Invite pushback**: ask whether any slice is too big, too small or in the
   wrong order. Iterate until they agree.
5. **Save** to `docs/plans/<feature-name>-slices.md` and tell the user the next
   step is `/slice-predict` for slice 1.

## Rules
- Stay faithful to the chosen design; if slicing reveals a problem with it, say so
  and suggest revisiting `/feature-design` rather than silently changing it.
- No implementation code. Do not begin slice 1 until the user says so.
