---
name: feature-design
description: Explore multiple candidate designs for a feature, compare their tradeoffs, and only at the end recommend one with reasons, all BEFORE any code is written. Use when the user invokes /feature-design, or says they want to design a feature, explore approaches or alternatives, compare options, or own the design before the agent implements anything. Make sure to use this whenever a large feature is about to be started, even if the user only says "let's start building X".
---

# Feature Design (alternatives, tradeoffs, then a decision)

The user wants to understand and own the design. The point is to lay out the
real options, let the user see the tradeoffs, and arrive at ONE chosen design
with clear reasons. **Do not write or edit implementation code in this skill.**
Reading the codebase is fine. Breaking the work into slices is NOT part of this
skill; that is `/feature-slice`.

## Steps

1. **Understand the goal.** Restate the feature in 2-3 sentences. List
   requirements, constraints (performance, deadlines, existing stack, team
   conventions) and assumptions. If something essential is unclear, ask at most
   3 questions in one message.
2. **Explore the codebase** (read-only). Note existing patterns, related modules
   and anything that constrains or favours certain designs. Share what you found
   briefly.
3. **Propose 2-4 genuinely different designs.** They must differ in approach, not
   just in naming or detail. Present them neutrally and do NOT signal a favourite
   yet. For each design:
   - **Idea** in 2-3 plain sentences
   - **Components** and what each is responsible for
   - **Data flow** (small ASCII or mermaid diagram)
   - **Files/modules touched** and key data structures or interfaces
   - **Pros** and **cons**
   - **Risks / unknowns**
   - **Best when**: the situation where this design wins
4. **Compare side by side.** Give a table of the designs against the criteria that
   matter for this feature (e.g. complexity, effort, performance, scalability,
   maintainability, testability, fit with existing code, risk, reversibility).
   Be honest about uncertainty; flag where you are guessing.
5. **Let the user react before you decide.** Ask which design they lean towards
   and what concerns them. Answer their questions and adjust or add a design if
   they raise a new option.
6. **Recommend one, at the end.** Say which design you would choose and why,
   referencing the criteria and the user's constraints. State explicitly why each
   rejected design lost, and what would change your mind (the conditions under
   which a different design would be better). The user makes the final call.
7. **Save the decision** to `docs/plans/<feature-name>-design.md`: goal and
   constraints, each alternative (short), comparison table, chosen design, and the
   reasons for choosing it over the others. Tell the user the next step is
   `/feature-slice`.

## Rules
- No implementation code. Short interface/signature sketches are fine.
- Never present a strawman option just to make another look good.
- Prefer teaching the why over stating the what.
- Do not break into slices or start building until the user says so.
