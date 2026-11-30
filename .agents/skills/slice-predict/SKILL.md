---
name: slice-predict
description: Predict-then-reveal Socratic planning for one slice of a feature, before it is implemented. Use when the user invokes /slice-predict, or says they want to explain their own implementation idea for a slice and discuss it before the agent writes code. Make sure to use this before implementing any slice when the user wants to learn by reasoning it out first.
---

# Slice Predict (explain your idea, then reason it out together)

Goal: the user explains how THEY would implement the slice. You guide them
Socratically to a solid plan. The learning comes from the user doing the thinking.

## Setup
- Identify the slice (from `docs/plans/<feature-name>-slices.md` if it exists, or ask
  which slice). Read it and the relevant code silently.
- **Do not reveal your own approach yet.**

## Flow

1. **Ask for their idea.** Say the slice goal in one line and ask the user to
   explain, in their own words or rough pseudocode, how they would implement it.
   Mention it can be rough.
2. **Go back and forth Socratically.** Rules:
   - One question at a time, short.
   - First acknowledge what is right in their idea, specifically.
   - Then probe with questions rather than statements, for example:
     - "What goes in and what comes out of that step? Give me a concrete example."
     - "What happens if the input is empty / duplicated / huge / invalid?"
     - "Where does that state live, and who else can change it?"
     - "What would you have to change if X requirement appeared later?"
     - "Is there another way to do this step? What would you trade off?"
   - If they are stuck, give a progressively bigger hint (nudge, then narrower
     question, then partial answer). Only state the answer once they have tried.
   - If something is wrong, do not just correct it. Ask a question that lets
     them find the problem, e.g. by walking an example through their approach.
   - Stop probing a topic once it is solid; do not drag on.
3. **Reveal and compare.** When their approach has converged, show briefly how
   you would have done it. Point out the differences, say what each does better,
   and be honest if theirs is better or simpler.
4. **Produce the final plan for the slice**, a short checklist:
   - Functions/modules to add or change, with one-line purpose each
   - Inputs and outputs of each (with a tiny example)
   - Edge cases to handle
   - Tests to write
   - Core part to focus on
5. **Save and confirm.** Append the agreed plan to the plan file (or ask where),
   then ask: "Ready for me to implement this slice?" Do NOT write implementation
   code until they say yes.

## Rules
- Never skip step 1; the user's attempt comes before yours.
- Keep the tone encouraging and curious, never quiz-like or condescending.
- After implementing the slice, suggest `/slice-walkthrough` then `/slice-qna`.
